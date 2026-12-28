# SPDX-License-Identifier: Apache-2.0
import json
from pathlib import Path
import unittest
from unittest.mock import patch

from build_research import generate, main


class ResearchFixtureTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fixture = generate()
        cls.cases = {case["bin"]: case for case in cls.fixture["cases"]}

    def test_start_case_order_and_full_minute_grid(self):
        self.assertEqual(set(self.fixture), {"start", "cases"})
        self.assertEqual(self.fixture["start"], 1767268800)
        self.assertEqual(list(self.cases), [80, 144, 208, 32])
        for case in self.cases.values():
            self.assertEqual(len(case["trace"]), 60)
            self.assertEqual(case["observed"], 59 if case["bin"] == 208 else 60)

    def test_ranked_peaks_and_event_timing(self):
        for bin_index, rank, rise, minute, slots, kind in (
            (80, 1, 18, 38, [37, 38], "stronger"),
            (144, 2, 12, 58, [8, 18, 28, 38, 48, 58], "stronger"),
            (208, 3, 9, 40, [10, 20, 30, 40], "stronger"),
        ):
            with self.subTest(bin=bin_index):
                case = self.cases[bin_index]
                self.assertEqual(case["rank"], rank)
                self.assertEqual(case["hits"], len(slots))
                self.assertEqual(case["best"]["rise"], rise)
                self.assertEqual(case["best"]["kind"], kind)
                self.assertEqual(case["best"]["stamp"], self.fixture["start"] + minute * 60)
                self.assertEqual([i for i, row in enumerate(case["trace"]) if row and row[2]], slots)
                self.assertEqual(case["trace"][slots[0]][2]["kind"], "new")
        carrier = self.cases[32]
        self.assertNotIn("rank", carrier)
        self.assertIsNone(carrier["best"])
        self.assertEqual(carrier["hits"], 0)
        self.assertEqual(carrier["trace"], [[21, -74, None]] * 60)

    def test_period_and_missing_bin(self):
        periodic = self.cases[144]
        self.assertEqual((periodic["period"], periodic["cycles"], periodic["first"]), (10, 5, 8))
        self.assertEqual((periodic["active"], periodic["runs"], periodic["returns"]), (6, 6, 5))
        interrupted = self.cases[208]
        self.assertEqual((interrupted["period"], interrupted["cycles"]), (None, 0))
        self.assertEqual((interrupted["active"], interrupted["runs"], interrupted["returns"]), (4, 4, 2))
        for bin_index, active_slots in ((80, {37, 38}), (144, {8, 18, 28, 38, 48, 58}),
                                        (208, {10, 20, 30, 40})):
            trace = self.cases[bin_index]["trace"]
            self.assertEqual({i for i, row in enumerate(trace) if row is None},
                             {25} if bin_index == 208 else set())
            self.assertEqual({i for i, row in enumerate(trace) if row and row[0] >= 6}, active_slots)
        burst = self.cases[80]
        self.assertEqual((burst["runs"], burst["longest"], burst["returns"]), (1, 2, 0))

    def test_serialization_without_writing_public_file(self):
        with patch("build_research.generate", return_value=self.fixture), patch.object(Path, "write_bytes") as write:
            main()
        payload, = write.call_args.args
        header = b"// SPDX-License-Identifier: Apache-2.0\nconst ResearchData = "
        self.assertTrue(payload.startswith(header))
        self.assertTrue(payload.endswith(b";\n"))
        self.assertNotIn(b"\r", payload)
        self.assertEqual(json.loads(payload[len(header):-2]), self.fixture)
        self.assertEqual(payload[len(header):-2], json.dumps(self.fixture, allow_nan=False,
                         separators=(",", ":")).encode("utf-8"))


if __name__ == "__main__":
    unittest.main()
