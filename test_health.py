# SPDX-License-Identifier: Apache-2.0
import unittest

from health import Health, MAX_LINE


PLL = "Tuner reported PLL unlock. Frequency accuracy unverified."
RECEIVER = "Receiver diagnostic. Treat this capture as suspect."


class HealthTests(unittest.TestCase):
    def test_normal_startup_status_and_shutdown_are_not_faults(self):
        health = Health()
        for line in ("Found Rafael Micro R820T tuner", "Tuner gain set to automatic.",
                     "WARNING: Failedness is not a diagnostic token.", "Total FFT bins: 256",
                     "Samples per million lost (minimum): 0.000", "0 samples lost",
                     "Signal caught, finishing scan.\r\n", "User cancel, exiting..."):
            health.diagnostic(line)
        health.report()
        self.assertEqual((health.phase, health.fault, health.warnings), ("none", False, set()))

    def test_pll_unlock_before_and_after_valid_reports(self):
        health = Health()
        health.diagnostic("[R82XX] PLL not locked!\n")
        self.assertEqual((health.phase, health.fault, health.warnings), ("startup", False, {PLL}))
        health.report()
        self.assertEqual((health.phase, health.fault), ("startup", False))
        health.diagnostic("r82xx: pll is not locked")
        self.assertEqual((health.phase, health.fault, health.warnings), ("running", True, {PLL}))
        health.report()
        self.assertTrue(health.fault)

    def test_first_pll_occurrence_after_report_is_running(self):
        health = Health()
        health.report()
        health.diagnostic("[R82XX] PLL not locked!")
        self.assertEqual((health.phase, health.fault, health.warnings), ("running", True, {PLL}))

    def test_errors_and_nonzero_loss_latch_fault_even_before_first_report(self):
        for line in ("No supported devices found.", "Failed to open rtlsdr device #0.",
                     "usb_open error -3", "WARNING: sync read failed.",
                     "Short read, samples lost, exiting!", "lost at least 32 bytes",
                     "Samples per million lost (minimum): 0.125", "cb transfer status: 5",
                     "overrun", "Lost 1 samples"):
            with self.subTest(line=line):
                health = Health()
                health.diagnostic(line)
                health.report()
                health.diagnostic("Samples per million lost (minimum): 0")
                self.assertEqual((health.phase, health.fault, health.warnings), ("none", True, {RECEIVER}))
                health.diagnostic("[R82XX] PLL not locked!")
                self.assertEqual((health.phase, health.fault, health.warnings), ("running", True, {PLL, RECEIVER}))

    def test_bad_diagnostic_framing_fails_closed_without_exporting_text(self):
        for line in ("a" * (MAX_LINE + 1), "hello\nworld", "raw\0data", None):
            with self.subTest(kind=type(line)):
                health = Health()
                health.diagnostic(line)
                self.assertEqual((health.phase, health.fault, health.warnings), ("none", True, {RECEIVER}))


if __name__ == "__main__":
    unittest.main()
