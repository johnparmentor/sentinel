# SPDX-License-Identifier: Apache-2.0
import unittest

from recurrence import describe


def onsets(*positions):
    return "".join("1" if minute in positions else "0" for minute in range(positions[-1] + 1))


class DescribeTests(unittest.TestCase):
    def test_empty_and_inactive(self):
        empty = dict(active=0, observed=0, runs=0, returns=0, longest=0, period=None, cycles=0, first=None)
        self.assertEqual(describe(""), empty)
        self.assertEqual(describe("???"), empty)
        self.assertEqual(describe("00?0"), dict(empty, observed=3))

    def test_runs_and_returns_respect_coverage(self):
        self.assertEqual(describe("1100111?11?00101"), dict(
            active=9, observed=14, runs=5, returns=2, longest=3, period=None, cycles=0, first=None))
        self.assertEqual(describe("1?01")["returns"], 0)
        self.assertEqual(describe("1?101")["returns"], 1)

    def test_period_requires_four_observed_onsets(self):
        self.assertIsNone(describe("1010101")["period"])
        result = describe("01010101")
        self.assertEqual((result["period"], result["cycles"]), (2, 3))
        result = describe("01100110011001100")
        self.assertEqual((result["period"], result["cycles"]), (4, 3))

    def test_period_never_bridges_a_gap(self):
        # All six visible onsets fit the same grid, but neither segment has four.
        result = describe("01001001?01001001")
        self.assertEqual((result["period"], result["cycles"]), (None, 0))

    def test_extra_onset_interrupts_equal_spacing(self):
        result = describe(onsets(1, 4, 6, 7, 10))
        self.assertEqual((result["period"], result["cycles"]), (None, 0))

    def test_longest_wins_and_equal_length_favors_latest(self):
        for states, expected in (
            (onsets(1, 3, 5, 7, 9, 12, 15, 18), (2, 4)),
            (onsets(1, 3, 5, 7, 10, 13, 16), (3, 3)),
            (onsets(1, 3, 5, 7) + "?" + onsets(1, 4, 7, 10), (3, 3)),
        ):
            with self.subTest(states=states):
                result = describe(states)
                self.assertEqual((result["period"], result["cycles"]), expected)

    def test_validation_and_maximum_window(self):
        self.assertEqual(describe("01" * 5040), dict(active=5040, observed=10080,
            runs=5040, returns=5039, longest=1, period=2, cycles=5039, first=1))
        for invalid in ("0" * 10081, "10 1", "10\n", "１"):
            with self.subTest(length=len(invalid)), self.assertRaises(ValueError):
                describe(invalid)
        with self.assertRaises(TypeError):
            describe(["0", "1"])


if __name__ == "__main__":
    unittest.main()
