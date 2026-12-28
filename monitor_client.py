# SPDX-License-Identifier: Apache-2.0
"""Read the Pi's power feed over a trusted SSH session. No tuning commands."""
import json
import math
import subprocess
import threading
import time

from health import PLL_WARNING

READ = "sudo -n -u sentinel-spectrum /usr/bin/python3 -ISB /usr/local/lib/sentinel-monitor/monitor.pyz "


class Monitor:
    def __init__(self, host, ssh):
        self.host = host
        self.ssh = ssh
        self.lock = threading.Lock()
        self.fetch = threading.Lock()
        self.stop = threading.Event()
        self.proc = None
        self.first = None
        self.rows = []
        self.history = {}
        self.phase = "none"
        self.state = "Connecting"

    def update(self, packet):
        phase = packet["phase"]
        if phase not in ("startup", "none") or not 1 <= len(packet["samples"]) <= 120:
            raise ValueError("invalid monitor packet")
        with self.lock:
            first, rows = self.first, list(self.rows)
            for stamp, row in packet["samples"]:
                if (type(stamp) is not int or len(row) != 256 or
                        not all(v is None or (type(v) in (float, int) and math.isfinite(v)
                                              and -300 <= v <= 300) for v in row)):
                    raise ValueError("bad report")
                if first is None or stamp >= first + len(rows) + 119:
                    first, rows = stamp, []
                gap = stamp - first - len(rows)
                if gap < 0:
                    raise ValueError("reversed or duplicate live data")
                rows.extend([None] * gap)
                rows.append(row)
                if len(rows) > 120:
                    rows = rows[-120:]
                    first = stamp - 119
                    while rows[0] is None:
                        rows.pop(0)
                        first += 1
            self.first, self.rows = first, rows
            self.phase = phase
            self.state = "Receiving"
            if "history" in packet:
                self.history = packet["history"]

    def snapshot(self):
        with self.lock:
            state, age = self.state, None
            if self.rows:
                delta = time.time() - (self.first + len(self.rows) - 1)
                age = max(0, delta)
                if abs(delta) > 5:
                    state = "Stale or clock mismatch"
            return dict(state=state, start=self.first, rows=self.rows, age=age,
                        warnings=[PLL_WARNING] if self.phase == "startup" else [], phase=self.phase,
                        history=self.history, detail="Rolling two-minute view", recovery="")

    def minute(self, stamp):
        if type(stamp) is not int or stamp % 60:
            raise ValueError("invalid minute")
        end = self.history.get("end")
        if not end or not end - 86400 < stamp <= end or not self.fetch.acquire(False):
            raise ValueError("unavailable")
        try:
            command = self.ssh(self.host, READ + "minute " + str(stamp))
            result = subprocess.run(command, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                    stderr=subprocess.DEVNULL, check=True, timeout=12)
            if len(result.stdout) > 1048576:
                raise ValueError("oversized minute")
            return json.loads(result.stdout)
        finally:
            self.fetch.release()

    def close(self):
        self.stop.set()
        with self.lock:
            if self.proc is not None:
                self.proc.kill()

    def watchdog(self, proc, done):
        while not done.wait(5):
            with self.lock:
                if proc is not self.proc:
                    return
                if time.monotonic() - self.received > 20:
                    proc.kill()
                    return

    def follow(self):
        # Reconnect only to the reader, never to the capture command.
        while not self.stop.is_set():
            try:
                with subprocess.Popen(self.ssh(self.host, READ + "feed"), stdin=subprocess.DEVNULL,
                                      stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as proc:
                    done = threading.Event()
                    try:
                        with self.lock:
                            self.received = time.monotonic()
                            self.proc = proc
                            if self.stop.is_set():
                                return
                        threading.Thread(target=self.watchdog, args=(proc, done), daemon=True).start()
                        initial = True
                        while line := proc.stdout.readline(1048576):
                            if not line.endswith(b"\n"):
                                break
                            if initial:
                                with self.lock:
                                    self.first, self.rows = None, []
                                initial = False
                            self.update(json.loads(line))
                            with self.lock:
                                self.received = time.monotonic()
                    finally:
                        done.set()
                        if proc.poll() is None:
                            proc.kill()
            except (OSError, KeyError, TypeError, ValueError):
                pass
            finally:
                with self.lock:
                    self.proc = None
                    self.state = "Stale or clock mismatch"
            if self.stop.wait(30):
                return
