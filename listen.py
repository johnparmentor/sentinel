# SPDX-License-Identifier: Apache-2.0
"""Bounded, receive-only spectrum viewer for a provisioned Linux host."""
import argparse
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import re
import secrets
import subprocess
import threading
import time
import webbrowser

from health import Health
from power import parse

# The check and the receiver both run admission. Only the latter takes a
# long-lived exclusive lease. An idle result is a point-in-time observation.
CHECK = r"""set -eu
test "$(systemctl show sentinel-spectrum -p ActiveState --value)" = inactive || exit 71
test "$(systemctl show sentinel-listen -p ActiveState --value)" = inactive || exit 71
test "$(lsusb -d 0bda:2838 | wc -l)" = 1 || exit 72
dev=$(lsusb -d 0bda:2838 | awk '{print "/dev/bus/usb/" $2 "/" substr($4,1,3)}')
test -c "$dev" && test "$(stat -c %G "$dev")" = sentinel-spectrum || exit 72
udevadm info -q property -n "$dev" | grep -Fxq SYSTEMD_ALIAS=/dev/sentinel-spectrum-receiver || exit 72
test -f /run/lock/sentinel-rtl-sdr.lock && test -f /opt/sentinel/.spectrum.guard || exit 73
flock -snE 71 /opt/sentinel/.spectrum.guard flock -xnE 71 /run/lock/sentinel-rtl-sdr.lock true
"""
REMOTE = CHECK + r"""exec sudo -n systemd-run --expand-environment=no --quiet --pipe --wait --collect \
    --unit=sentinel-listen --uid=sentinel-spectrum --setenv=TZ=UTC --setenv=LC_ALL=C \
    -p PrivateNetwork=yes -p ProtectSystem=strict -p ProtectHome=yes -p NoNewPrivileges=yes \
    -p CapabilityBoundingSet= -p MemoryMax=96M -p TasksMax=12 -p RuntimeMaxSec=RUNTIME_HERE \
    -p TimeoutStopSec=4 -p DevicePolicy=closed -p "DeviceAllow=$dev rw" \
    /usr/bin/flock -snFE 71 /opt/sentinel/.spectrum.guard \
    /usr/bin/flock -xnFE 71 /run/lock/sentinel-rtl-sdr.lock /bin/sh -ec '
    test "$(stat -c %G "$1")" = sentinel-spectrum
    udevadm info -q property -n "$1" | grep -Fxq SYSTEMD_ALIAS=/dev/sentinel-spectrum-receiver
    exec /usr/bin/stdbuf -oL -eL /usr/bin/rtl_power -f 98000000:100000000:8000 -i 1 -e SECONDS_HERE - 2>&1
' listen "$dev"
"""

BUSY = "Busy. Another operation holds the receiver or guard."
READY = "Idle. Receiver present and leases available."
UNKNOWN = "Receiver state unknown. Check SSH and host configuration before retrying."
REFUSED = {71: BUSY, 72: "Receiver absent, ambiguous or unapproved.",
           73: "Receiver guard unavailable.", 255: UNKNOWN}


def recovery_needed(detail):
    # SSH status 255 may mean the connection dropped after service admission.
    return detail not in (BUSY, REFUSED[72], REFUSED[73])


def ssh(host, command):
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_.@-]{0,180}", host):
        raise ValueError("Invalid destination")
    return ["ssh", "-T", "-oBatchMode=yes", "-oStrictHostKeyChecking=yes",
            "-oForwardAgent=no", "-oClearAllForwardings=yes", "-oUpdateHostKeys=no",
            "-oConnectTimeout=8", "-oServerAliveInterval=5", "-oServerAliveCountMax=2",
            host, command]


def check(host):
    try:
        result = subprocess.run(ssh(host, CHECK + "echo sentinel-idle"),
                                stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                stderr=subprocess.DEVNULL, timeout=12)
        if result.returncode == 0 and result.stdout.strip() == b"sentinel-idle":
            return READY
        return REFUSED.get(result.returncode, UNKNOWN)
    except (OSError, subprocess.TimeoutExpired):
        return UNKNOWN


ASSETS = {"radio.html": "text/html", "radio.js": "text/javascript",
          "investigate.js": "text/javascript",
          "recording.js": "text/javascript", "radio.css": "text/css", "mark.svg": "image/svg+xml"}


class Session:
    def __init__(self):
        self.lock = threading.Lock()
        self.rows = []
        self.health = Health()
        self.cancel = threading.Event()
        self.detail = ""
        self.recovery = ""
        self.state = "Connecting"
        self.last = 0
        self.first = None

    def diagnostic(self, line):
        with self.lock:
            self.health.diagnostic(line)

    def append(self, line):
        stamp, values = parse(line)
        with self.lock:
            if self.first is None:
                self.first = stamp
            index = stamp - self.first
            if not len(self.rows) <= index < 125:
                raise ValueError("duplicate, reversed or out-of-range time")
            self.rows.extend([None] * (index - len(self.rows)))
            self.rows.append(values)
            self.health.report()
            self.last = time.monotonic()
            self.state = "Receiving"

    def snapshot(self):
        with self.lock:
            age = time.monotonic() - self.last if self.rows else None
            state = self.state
            if state == "Receiving" and (age > 3 or abs(time.time() - self.first - len(self.rows) + 1) > 5):
                state = "Stale or clock mismatch"
            return dict(state=state, start=self.first, rows=self.rows.copy(),
                        warnings=sorted(self.health.warnings), age=age,
                        phase=self.health.phase, detail=self.detail, recovery=self.recovery)


def acquire(session, host, seconds):
    if type(seconds) is not int or not 10 <= seconds <= 120:
        raise ValueError("Expected 10 to 120 seconds")
    remote = REMOTE.replace("SECONDS_HERE", str(seconds)).replace("RUNTIME_HERE", str(seconds + 8))
    cmd = ssh(host, remote)
    result = "Capture failed or incomplete"
    detail = "Unable to start SSH."
    timeout = threading.Event()
    done = threading.Event()
    try:
        with subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                              stderr=subprocess.DEVNULL,
                              creationflags=getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)) as proc:
            def watchdog():
                deadline = time.monotonic() + seconds + 25
                while not done.wait(0.1):
                    if time.monotonic() >= deadline:
                        timeout.set()
                    if session.cancel.is_set() or timeout.is_set():
                        proc.kill()
                        return

            monitor = threading.Thread(target=watchdog, daemon=True)
            monitor.start()
            try:
                detail = "Malformed receiver output. Partial data only."
                # The remote producer merges diagnostics into its line-buffered
                # stream. Local SSH stderr never enters the receiver data.
                while line := proc.stdout.readline(8192):
                    if not line.endswith(b"\n"):
                        raise ValueError("truncated record")
                    if re.match(rb"^\s*\d", line) and not re.match(rb"^\s*\d+: ", line):
                        session.append(line.decode("ascii"))
                    else:
                        session.diagnostic(line.decode("ascii", "replace"))
                        if session.health.fault:
                            detail = "Receiver fault. Treat measurements as suspect."
                            return
                        if (b"," in line and not re.match(rb"^\s*\d+: ", line)
                                and line.strip() != b"User cancel, exiting..."):
                            raise ValueError("unrecognized receiver output")
                code = proc.wait()
                if session.cancel.is_set():
                    detail = "Cancelled. Partial data only."
                elif timeout.is_set():
                    detail = "Receiver deadline exceeded."
                elif code:
                    detail = REFUSED.get(code, "Receiver stopped unexpectedly.")
                elif len(session.rows) < seconds or None in session.rows:
                    detail = "Missing or insufficient reports."
                else:
                    result = "Capture ended"
                    detail = "Reports complete. Absolute frequency unverified."
            finally:
                done.set()
                monitor.join(2)
                if proc.poll() is None:
                    proc.kill()
    except (ValueError, OSError):
        pass
    finally:
        with session.lock:
            session.state = result
            session.detail = detail
            if result != "Capture ended" and recovery_needed(detail):
                session.recovery = "Checking receiver release…"


def recover(session, host, seconds):
    """Poll only for release. Never start a second acquisition or stop another owner."""
    end = time.monotonic() + seconds + 15
    while True:
        status = check(host)
        with session.lock:
            waiting = status == BUSY and time.monotonic() < end
            session.recovery = "Waiting for receiver release…" if waiting else status
        if not waiting:
            return status
        time.sleep(3)


def viewer(session, seconds=60):
    prefix = "/" + secrets.token_urlsafe(24) + "/"
    assets = {name: Path(__file__).with_name(name).read_bytes() for name in ASSETS}

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            if (self.headers.get("Host") != authority or not self.path.startswith(prefix)
                    or self.headers.get("Sec-Fetch-Site", "none") not in ("none", "same-origin")):
                return self.send_error(404)
            name = self.path[len(prefix):] or "radio.html"
            if name == "frames":
                body = json.dumps(dict(session.snapshot(), seconds=seconds), allow_nan=False, separators=(",", ":")).encode()
                kind = "application/json"
            elif hasattr(session, "minute") and re.fullmatch(r"minute/[0-9]{10}", name):
                try:
                    archive = session.minute(int(name[7:]))
                    body = json.dumps(archive, allow_nan=False).encode()
                except (ValueError, OSError, subprocess.SubprocessError):
                    return self.send_error(404)
                kind = "application/json"
            elif hasattr(session, "investigate") and name.startswith("investigate/"):
                try:
                    report = session.investigate(name[len("investigate/"):])
                    body = json.dumps(report, allow_nan=False, separators=(",", ":")).encode()
                except (ValueError, OSError, subprocess.SubprocessError):
                    return self.send_error(404)
                kind = "application/json"
            elif name in assets:
                body, kind = assets[name], ASSETS[name]
            else:
                return self.send_error(404)
            self.send_response(200)
            self.send_header("Content-Type", kind + "; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("Content-Security-Policy", "default-src 'none'; style-src 'self'; "
                             "script-src 'self'; connect-src 'self'; img-src 'self'; "
                             "frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
            self.end_headers()
            self.wfile.write(body)

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    authority = "127.0.0.1:" + str(server.server_port)
    return server, "http://" + authority + prefix


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("host", type=str, help="Trusted OpenSSH destination")
    parser.add_argument("--seconds", type=int, default=60, choices=range(10, 121), metavar="10..120")
    parser.add_argument("--no-browser", action="store_true")
    parser.add_argument("--check", action="store_true", help="Check receiver availability without tuning")
    parser.add_argument("--monitor", action="store_true", help="View an existing monitor without tuning")
    args = parser.parse_args()
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_.@-]{0,180}", args.host):
        parser.error("Invalid destination")
    if args.check:
        status = check(args.host)
        print(status)
        return 0 if status == READY else 1
    if args.monitor:
        from monitor_client import Monitor
        session = Monitor(args.host, ssh)
    else:
        session = Session()
    server, url = viewer(session, 120 if args.monitor else args.seconds)
    with server:
        print(url, flush=True)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        if not args.no_browser:
            webbrowser.open(url)
        try:
            if args.monitor:
                print("Read-only monitor. Ctrl+C closes this viewer and leaves collection running.")
                reader = threading.Thread(target=session.follow, daemon=True)
                reader.start()
                try:
                    while reader.is_alive():
                        reader.join(0.5)
                except KeyboardInterrupt:
                    pass
                finally:
                    session.close()
                    reader.join(3)
                return 0
            thread = threading.Thread(target=acquire, args=(session, args.host, args.seconds))
            thread.start()
            print("Ctrl+C interrupts capture and keeps partial results available.", flush=True)
            try:
                while thread.is_alive():
                    thread.join(0.2)
            except KeyboardInterrupt:
                session.cancel.set()
                thread.join()

            data = session.snapshot()
            missing = data["rows"].count(None)
            print(data["state"], len(data["rows"]) - missing, "reports,", missing, "gaps.",
                  *data["warnings"], flush=True)
            print(data["detail"], flush=True)
            if data["state"] != "Capture ended" and recovery_needed(data["detail"]):
                print("Checking receiver release without restarting.", flush=True)
                print(recover(session, args.host, args.seconds), flush=True)
            print("Local history available for 15 minutes. Ctrl+C closes the viewer.", flush=True)
            time.sleep(900)
            return 0 if data["state"] == "Capture ended" else 1
        except KeyboardInterrupt:
            print("Viewer closed. Remote capture may continue until its timeout.")
            return 130
        finally:
            server.shutdown()


if __name__ == "__main__":
    raise SystemExit(main())
