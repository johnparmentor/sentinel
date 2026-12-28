# SPDX-License-Identifier: Apache-2.0
"""No device or remote connection required."""
import http.client
import io
import threading
import unittest
from unittest.mock import MagicMock, patch
from urllib.parse import urlsplit

import listen


def record(i):
    return (f"2026-01-01, 00:00:{i:02}, 98000000, 100000000, 7812.50, 2000"
            + ", 5.5" * 257 + "\n")


class Receiver(unittest.TestCase):
    def test_timeline(self):
        session = listen.Session()
        session.append(record(0))
        session.append(record(2))
        self.assertEqual(session.snapshot()["state"], "Stale or clock mismatch")
        self.assertIsNone(session.snapshot()["rows"][1])
        for i in (2, 1):
            with self.assertRaises(ValueError):
                session.append(record(i))
        session.diagnostic("[R82XX] PLL not locked!")
        self.assertIn("unverified", session.snapshot()["warnings"][0])

    def test_capture(self):
        full = "".join(record(i) for i in range(10))
        for data, ok in [(full, True), (full.rstrip(), False),
                         (record(0) + record(9), False), ("", False)]:
            with self.subTest(size=len(data)), patch("listen.subprocess.Popen") as start:
                proc = MagicMock(stdout=io.BytesIO(data.encode()), stderr=io.BytesIO())
                proc.wait.return_value = 0
                start.return_value.__enter__.return_value = proc
                session = listen.Session()
                listen.acquire(session, "test", 10)
                self.assertEqual(session.state == "Capture ended", ok)
                self.assertIn("-oStrictHostKeyChecking=yes", start.call_args.args[0])

    def test_boundary(self):
        server, url = listen.viewer(listen.Session())
        parsed = urlsplit(url)
        with server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            try:
                for path, headers, status in [
                    ("frames", {}, 200), ("", {}, 200), ("listen.py", {}, 404),
                    ("frames", {"Host": "other"}, 404),
                    ("frames", {"Sec-Fetch-Site": "cross-site"}, 404),
                    ("/frames", {}, 404),
                ]:
                    conn = http.client.HTTPConnection(parsed.netloc, timeout=3)
                    conn.request("GET", path if path.startswith("/") else parsed.path + path,
                                 headers=headers)
                    res = conn.getresponse()
                    self.assertEqual(res.status, status)
                    if status == 200:
                        self.assertEqual(res.getheader("Cache-Control"), "no-store")
                        self.assertIsNone(res.getheader("Access-Control-Allow-Origin"))
                    conn.close()
            finally:
                server.shutdown()
