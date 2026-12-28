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

from power import parse

REMOTE = r"""set -eu
test "$(systemctl show sentinel-spectrum -p ActiveState --value)" = inactive
test "$(lsusb -d 0bda:2838 | wc -l)" = 1
dev=$(lsusb -d 0bda:2838 | awk '{print "/dev/bus/usb/" $2 "/" substr($4,1,3)}')
test -c "$dev"
test "$(stat -c %G "$dev")" = sentinel-spectrum
sudo -n systemd-run --expand-environment=no --quiet --pipe --wait --collect --unit=sentinel-listen --uid=sentinel-spectrum --setenv=TZ=UTC --setenv=LC_ALL=C -p PrivateNetwork=yes -p ProtectSystem=strict -p ProtectHome=yes -p NoNewPrivileges=yes -p CapabilityBoundingSet= -p MemoryMax=96M -p TasksMax=12 -p RuntimeMaxSec=130 -p TimeoutStopSec=4 -p DevicePolicy=closed -p "DeviceAllow=$dev rw" /usr/bin/flock -snF /opt/sentinel/.spectrum.guard /usr/bin/flock -xnF /run/lock/sentinel-rtl-sdr.lock /bin/sh -ec '
    test "$(stat -c %G "$1")" = sentinel-spectrum
    udevadm info -q property -n "$1" | grep -Fxq SYSTEMD_ALIAS=/dev/sentinel-spectrum-receiver
    exec /usr/bin/rtl_power -f 98000000:100000000:8000 -i 1 -e SECONDS_HERE -
' listen "$dev"
"""
ASSETS = {"radio.html": "text/html", "radio.js": "text/javascript",
          "recording.js": "text/javascript", "radio.css": "text/css", "mark.svg": "image/svg+xml"}


class Session:
    def __init__(self):
        self.lock = threading.Lock()
        self.rows = []
        self.warnings = set()
        self.state = "Connecting"
        self.last = 0
        self.first = None

    def diagnostic(self, line):
        text = line.lower()
        with self.lock:
            if "pll not locked" in text:
                self.warnings.add("Tuner reported PLL unlock. Frequency accuracy unverified.")
            elif any(word in text for word in ("lost", "error", "fail", "short read", "overrun")):
                self.warnings.add("Receiver diagnostic. Treat this capture as suspect.")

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
            self.last = time.monotonic()
            self.state = "Receiving"

    def snapshot(self):
        with self.lock:
            age = time.monotonic() - self.last if self.rows else None
            state = self.state
            if state == "Receiving" and (age > 3 or abs(time.time() - self.first - len(self.rows) + 1) > 5):
                state = "Stale or clock mismatch"
            return dict(state=state, start=self.first, rows=self.rows.copy(),
                        warnings=sorted(self.warnings), age=age)


def acquire(session, host, seconds):
    cmd = ["ssh", "-T", "-oBatchMode=yes", "-oStrictHostKeyChecking=yes",
           "-oForwardAgent=no", "-oClearAllForwardings=yes", "-oUpdateHostKeys=no",
           "-oConnectTimeout=8", "-oServerAliveInterval=5", "-oServerAliveCountMax=2",
           host, REMOTE.replace("SECONDS_HERE", str(seconds))]
    result = "Capture failed or incomplete"
    try:
        with subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                              stderr=subprocess.PIPE) as proc:
            def diagnostics():
                for line in proc.stderr:
                    session.diagnostic(line.decode("ascii", "replace"))
            reader = threading.Thread(target=diagnostics, daemon=True)
            reader.start()
            timer = threading.Timer(seconds + 25, proc.kill)
            timer.start()
            try:
                while line := proc.stdout.readline(8192):
                    if not line.endswith(b"\n"):
                        raise ValueError("truncated record")
                    session.append(line.decode("ascii"))
                if proc.wait() == 0 and len(session.rows) >= seconds and None not in session.rows:
                    result = "Capture ended"
            finally:
                timer.cancel()
                if proc.poll() is None:
                    proc.kill()
                reader.join(3)
    except (ValueError, OSError):
        pass
    finally:
        with session.lock:
            session.state = result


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
    args = parser.parse_args()
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_.@-]{0,180}", args.host):
        parser.error("Invalid destination")
    session = Session()
    server, url = viewer(session, args.seconds)
    with server:
        print(url, flush=True)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        if not args.no_browser:
            webbrowser.open(url)
        try:
            acquire(session, args.host, args.seconds)
            data = session.snapshot()
            missing = data["rows"].count(None)
            print(data["state"], len(data["rows"]) - missing, "reports,", missing, "gaps.",
                  *data["warnings"], flush=True)
            if data["state"] != "Capture ended":
                print("Verify the remote unit and receiver lease before retrying.", flush=True)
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
