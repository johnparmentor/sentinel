# SPDX-License-Identifier: Apache-2.0
import json
import unittest

from monitor_analysis import detect, summarize


def rows(power=-95.0):
    return [[power] * 256 for _ in range(60)]


def summary(items):
    result = [None] * 256
    for bin_index, pair in items.items():
        result[bin_index] = pair
    return result


class SummaryTests(unittest.TestCase):
    def test_pair_minima_and_each_type_of_gap(self):
        data = rows()
        for i in (1, 3, 9, 11, 13, 15):
            data[i][7] = -50
        data[2][7] = None
        data[10] = None
        data[14] = [-50] * 127 + [None] * 129
        data[20][7], data[21][7] = -76, -73
        result = summarize(data)
        self.assertEqual(result[7], [19, -76])
        self.assertEqual(result[0], [0, -95])

    def test_raw_evidence_must_match_normalized_pair(self):
        data = rows()
        data[0][3] = data[1][3] = -70
        for i in (8, 9):
            data[i] = [-75] * 256
            data[i][3] = -65
        self.assertEqual(summarize(data)[3], [25, -70])

    def test_exact_coverage_limits_and_no_resampling(self):
        data = [[-95] * 128 + [None] * 128 for _ in range(48)] + [None] * 12
        for row in data[:48]:
            row[0] = -85
        result = summarize(data)
        self.assertEqual(result[0], [10, -85])
        self.assertIsNone(result[128])
        data[0][0] = None  # Only 127 present: the entire slot is unusable.
        self.assertEqual(summarize(data), [None] * 256)
        data = rows()
        for row in data[:13]:
            row[0] = None
        self.assertIsNone(summarize(data)[0])
        self.assertEqual(summarize(data)[1], [0, -95])

    def test_reject_invalid_shapes_or_nonfinite_values(self):
        for data in ([], [None] * 61, [[-90] * 255] + [None] * 59,
                     [[True] + [-90] * 255] + [None] * 59,
                     [[float("nan")] + [-90] * 255] + [None] * 59):
            with self.subTest(length=len(data)), self.assertRaises(ValueError):
                summarize(data)


class DetectTests(unittest.TestCase):
    def test_cold_start_and_bin_specific_valid_minute_counts(self):
        current = summary({1: [10, -80], 2: [11, -79], 3: [20, -70]})
        prior = summary({1: [0, -90], 2: [0, -90], 4: [0, -90]})
        self.assertEqual(detect([prior] * 4, current), (0, []))
        history = [prior] * 4 + [summary({1: [0, -90]})] + [[None] * 256]
        self.assertEqual(detect(history, current), (1, [dict(bin=1, low=1, high=1,
            rise=10, baseline=0, level=10, minutes=5, kind="new")]))

    def test_common_gain_and_relative_only_rises_do_not_trigger(self):
        data = rows()
        for row in data:
            row[17] = -65
        before = summarize(data)
        gained = summarize([[value + 12 for value in row] for row in data])
        self.assertEqual(detect([before] * 5, gained), (256, []))
        quieter_band = [[-105] * 256 for _ in range(60)]
        for row in quieter_band:
            row[17] = -65  # Apparent +10 dB relative, unchanged in raw power.
        self.assertEqual(detect([before] * 5, summarize(quieter_band)), (256, []))
        for row in quieter_band:
            row[17] += 1  # Exactly +1 dB raw corroboration.
        self.assertEqual(detect([before] * 5, summarize(quieter_band))[1][0]["rise"], 11)

    def test_mad_gate_and_current_excluded_from_baseline(self):
        history = [summary({0: [v, -90]}) for v in (0, 0, 4, 4, 8)]
        self.assertEqual(detect(history, summary({0: [30, -80]})), (1, []))
        self.assertEqual(detect(history, summary({0: [40, -80]})), (1, [dict(
            bin=0, low=0, high=0, rise=36, baseline=4, level=40, minutes=5, kind="stronger")]))
        self.assertEqual(detect([summary({0: [-3, -90]})] * 5, summary({0: [5, -80]})), (1, []))
        self.assertEqual(len(detect([summary({0: [0, -90]})] * 5, summary({0: [6, -89]}))[1]), 1)

    def test_adjacency_peak_kind_ties_rank_limit_and_json_safety(self):
        old = summary({j: [6 if j == 4 else 0, -90] for j in range(256)})
        current = summary({3: [8, -80], 4: [19, -80], 5: [13, -80], 8: [14, -80]})
        eligible, candidates = detect([old] * 5, current)
        self.assertEqual(eligible, 4)
        self.assertEqual(candidates, [
            dict(bin=8, low=8, high=8, rise=14, baseline=0, level=14, minutes=5, kind="new"),
            dict(bin=4, low=3, high=5, rise=13, baseline=6, level=19, minutes=5, kind="stronger"),
        ])
        self.assertEqual(json.loads(json.dumps(candidates, allow_nan=False)), candidates)
        even = summary({j: [10, -80] for j in range(0, 40, 2)})
        self.assertEqual([c["bin"] for c in detect([old] * 5, even)[1]],
                         [j for j in range(0, 26, 2) if j != 4])

    def test_invalid_summary_and_history_bound(self):
        blank = [None] * 256
        for history, current in (([blank] * 1441, blank), ([blank[:-1]], blank),
                                 ([], summary({2: [10, float("inf")]}))):
            with self.assertRaises(ValueError):
                detect(history, current)


if __name__ == "__main__":
    unittest.main()
