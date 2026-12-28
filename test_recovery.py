# SPDX-License-Identifier: Apache-2.0
"""Recovery checks use injected faults, no SSH connections."""
import io
import subprocess
import unittest
from unittest.mock import MagicMock, patch

import listen
from test_listen import record


class Recovery(unittest.TestCase):
    def capture(self, text, code=0, cancelled=False):
        with patch("listen.subprocess.Popen") as start:
            proc = MagicMock(stdout=io.BytesIO(text.encode()))
            proc.wait.return_value = code
            start.return_value.__enter__.return_value = proc
            session = listen.Session()
            if cancelled:
                session.cancel.set()
            listen.acquire(session, "test", 10)
            self.assertIn("RuntimeMaxSec=18", start.call_args.args[0][-1])
            self.assertEqual(start.call_count, 1)
            return session.snapshot()

    def test_ordered_receiver_diagnostics(self):
        pll = "[R82XX] PLL not locked!\n"
        full = "".join(record(i) for i in range(10))
        before = self.capture(pll + full)
        self.assertEqual(before["phase"], "startup")
        self.assertEqual(before["state"], "Capture ended")
        after = self.capture(full + pll)
        self.assertEqual(after["phase"], "running")
        self.assertIn("failed", after["state"])
        self.assertIn("failed", self.capture(full + "Short read, samples lost!\n")["state"])
        self.assertEqual(len(self.capture(record(0) + pll + full)["rows"]), 1)
        self.assertIn("failed", self.capture(full + "bad,row\n")["state"])
        self.assertEqual(self.capture("  0: sample, example, a, b, c, d, e\n" + full)["state"], "Capture ended")

    def test_interruption_and_invalid_input_preserve_valid_prefix(self):
        for d in [self.capture(record(0), cancelled=True),
                  self.capture(record(0), 255), self.capture(record(0) + "2026-bad\n"),
                  self.capture(record(0) + record(1).strip())]:
            self.assertEqual(len(d["rows"]), 1)
            self.assertIn("failed", d["state"])
            self.assertTrue(d["detail"])

    def test_refusals(self):
        for rc, message in listen.REFUSED.items():
            result = self.capture("", rc)
            self.assertEqual(result["detail"], message)
            self.assertFalse(result["rows"])

    def test_disconnected_transport_is_unconfirmed(self):
        d = self.capture(record(0), 255)
        self.assertIn("Checking", d["recovery"])
        self.assertEqual(self.capture("", 71)["recovery"], "")

    def test_watchdog_breaks_a_blocked_read(self):
        import sys
        import threading
        s = listen.Session()
        with patch("listen.ssh", return_value=[sys.executable, "-ISB", "-c",
                                              "import time;time.sleep(6)"]):
            t = threading.Thread(target=listen.acquire, args=(s, "test", 10))
            t.start()
            s.cancel.set()
            t.join(3)
            self.assertFalse(t.is_alive())
            self.assertIn("Cancelled", s.detail)

    def test_idle_requires_positive_proof(self):
        for status, body, expected in [(0, b"", listen.UNKNOWN), (0, b"sentinel-idle\n", listen.READY),
                                       (71, b"", listen.BUSY), (255, b"", listen.UNKNOWN)]:
            with patch("listen.subprocess.run", return_value=subprocess.CompletedProcess(
                    [], status, stdout=body)) as run:
                self.assertEqual(listen.check("test"), expected)
                self.assertNotIn("systemd-run", run.call_args.args[0][-1])
                self.assertNotIn("rtl_power", run.call_args.args[0][-1])
        with patch("listen.subprocess.run", side_effect=subprocess.TimeoutExpired([], 12)):
            self.assertEqual(listen.check("test"), listen.UNKNOWN)

    def test_recovery_stops_when_unknown_or_idle(self):
        for final in [listen.READY, listen.UNKNOWN]:
            with patch("listen.check", side_effect=[listen.BUSY, final]) as check, patch("listen.time.sleep"):
                s = listen.Session()
                self.assertEqual(listen.recover(s, "test", 10), final)
                self.assertEqual(check.call_count, 2)
                self.assertEqual(s.recovery, final)

    def test_stale_receiver(self):
        s = listen.Session()
        s.append(record(0))
        with patch("listen.time.time", return_value=s.first), patch("listen.time.monotonic", return_value=s.last + 4):
            self.assertEqual(s.snapshot()["state"], "Stale or clock mismatch")
