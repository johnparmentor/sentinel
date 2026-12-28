# SPDX-License-Identifier: Apache-2.0
"""Private Linux worker and read-only archive access."""
from collections import deque
from contextlib import closing
import json
import os
from pathlib import Path
import re
import selectors
import subprocess
import sys
import time

from health import Health, PLL_WARNING
from power import parse
import monitor_store as store

DB = Path("/var/lib/sentinel-monitor/history.sqlite3")
LIVE = Path("/run/sentinel-monitor/live.json")
COMMAND = ["/usr/bin/stdbuf", "-oL", "-eL", "/usr/bin/rtl_power",
           "-f", "98000000:100000000:8000", "-i", "1", "-"]


def lines(proc):
    # Keep line order, bound partial reads and expire a silent device.
    with selectors.DefaultSelector() as selector:
        selector.register(proc.stdout, selectors.EVENT_READ)
        buf = b""
        deadline = time.monotonic() + 15
        while True:
            if not selector.select(max(0, deadline - time.monotonic())):
                raise TimeoutError("receiver stalled")
            part = os.read(proc.stdout.fileno(), 8192)
            if not part:
                raise RuntimeError("receiver exited")
            buf += part
            while b"\n" in buf:
                raw, buf = buf.split(b"\n", 1)
                if len(raw) > 8192:
                    raise ValueError("oversized line")
                if re.match(rb"^\s*\d", raw) and not re.match(rb"^\s*\d+: ", raw):
                    deadline = time.monotonic() + 10
                yield raw.decode("ascii", "replace")
            if len(buf) > 8192 or time.monotonic() > deadline:
                raise RuntimeError("invalid or stalled stream")


def collect(db, stream):
    health = Health()
    recent = deque(maxlen=120)
    minute = previous = None
    committed = store.last(db)
    for line in stream:
        if not re.match(r"^\s*\d", line) or re.match(r"^\s*\d+: ", line):
            health.diagnostic(line)
            if health.fault or ("," in line and not re.match(r"^\s*\d+: ", line)):
                raise RuntimeError("receiver diagnostic")
            continue
        stamp, values = parse(line)
        if abs(time.time()-stamp) > 10 or (previous is not None and stamp <= previous):
            raise ValueError("stale or reversed clock")
        health.report()
        current = stamp - stamp % 60
        if committed is not None and current <= committed:
            raise ValueError("clock overlaps archived minute")
        if current != minute:
            if minute is not None:
                store.commit(db, minute, rows, health.phase)
            rows = [None]*60
            minute = current
        rows[stamp % 60] = values
        previous = stamp
        recent.append((stamp, values))
        while recent[0][0] < stamp - 119:
            recent.popleft()
        tmp = LIVE.with_suffix(".tmp")
        tmp.write_text(json.dumps([health.phase, list(recent)], allow_nan=False, separators=(",", ":")))
        tmp.replace(LIVE)


def admit(node):
    # Under both leases. DevicePolicy additionally restricts opens to this node.
    if not re.fullmatch(r"/dev/bus/usb/[0-9]{3}/[0-9]{3}", node) or not Path(node).is_char_device():
        raise RuntimeError("receiver node missing")
    devices = subprocess.check_output(["/usr/bin/lsusb", "-d", "0bda:2838"], timeout=5).splitlines()
    props = subprocess.check_output(["/usr/bin/udevadm", "info", "-q", "property", "-n", node],
                                    timeout=5).splitlines()
    if (len(devices) != 1 or b"SYSTEMD_ALIAS=/dev/sentinel-spectrum-receiver" not in props
            or b"ID_VENDOR_ID=0bda" not in props or b"ID_MODEL_ID=2838" not in props):
        raise RuntimeError("receiver identity mismatch")


def run(node):
    with closing(store.connect(DB)) as db:
        admit(node)
        with subprocess.Popen(COMMAND, stdout=subprocess.PIPE, stderr=subprocess.STDOUT) as proc:
            try:
                collect(db, lines(proc))
            finally:
                if proc.poll() is None:
                    proc.kill()


def feed():
    previous = end = None
    with closing(store.connect(DB, True)) as db:
        while True:
            phase, rows = json.loads(LIVE.read_bytes())
            if abs(time.time()-rows[-1][0]) > 12:
                raise RuntimeError("stale monitor")
            stamp = store.last(db)
            if previous != rows[-1][0]:
                packet = dict(phase=phase, samples=[r for r in rows if previous is None or r[0]>previous])
                if previous is None or stamp != end:
                    packet["history"] = store.history(db)
                    end = packet["history"]["end"]
                print(json.dumps(packet, separators=(",", ":"), allow_nan=False), flush=True)
                previous = rows[-1][0]
            time.sleep(0.5)


def main():
    args = sys.argv[1:]
    if len(args) == 2 and args[0] == "run":
        run(args[1])
    elif args == ["feed"]:
        feed()
    elif args == ["audit"]:
        with closing(store.connect(DB, True)) as db:
            db.execute("BEGIN")
            now = time.time()
            report = store.audit(db)
            report["week"] = store.window_coverage(db, now)
            print(json.dumps(report, allow_nan=False))
    elif args == ["status"]:
        with closing(store.connect(DB, True)) as db:
            print(json.dumps(store.history(db), allow_nan=False))
    elif len(args)==2 and args[0]=="minute" and re.fullmatch(r"[0-9]{10}", args[1]):
        with closing(store.connect(DB, True)) as db:
            stamp, rows, phase = store.recording(db, int(args[1]))
            print(json.dumps(dict(start=stamp, rows=rows, phase=phase, age=0,
                                  state="Capture ended" if len(rows)==60 and None not in rows
                                  else "Capture failed or incomplete",
                                  warnings=[PLL_WARNING] if phase=="startup" else []), allow_nan=False))
    else:
        raise SystemExit(2)


if __name__ == "__main__":
    main()
