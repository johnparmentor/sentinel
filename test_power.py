# SPDX-License-Identifier: Apache-2.0
import unittest

import power


HEADER = ("1970-01-02", "00:00:03", "98000000", "100000000", "7812.50", "8")


def row(values=None, *, header=HEADER, tail=None):
    values = ["-74.25"] * 256 if values is None else values
    return ", ".join([*header, *values, values[-1] if tail is None else tail])


class PowerTests(unittest.TestCase):
    def test_utc_and_repeated_tail(self):
        values = ["2.09", "-inf", "nan", *(["-74.25"] * 252), "-62.50"]
        seconds, bins = power.parse(row(values) + "\r\n")
        self.assertEqual(seconds, 86403)
        self.assertEqual(bins, [2.09, None, None, *([-74.25] * 252), -62.5])
        self.assertEqual(len(bins), 256)

    def test_missing_final_bin_and_power_edges(self):
        values = ["-300", "300", *(["-80"] * 253), "nan"]
        _, bins = power.parse(row(values) + "\n")
        self.assertEqual(bins[:2], [-300.0, 300.0])
        self.assertIsNone(bins[-1])
        with self.assertRaises(ValueError):
            power.parse(row(values, tail="-inf"))

    def test_row_and_grid_bounds(self):
        valid = row()
        for invalid in ("", valid.rsplit(",", 1)[0], valid + ", -74.25", valid + "\n\n",
                        valid + "\r", valid.replace(", ", ",\n", 1), " " * power.MAX_LINE + valid,
                        row(tail="-74.24"), valid.replace("98000000", "98000001"),
                        valid.replace("100000000", "100000001"), valid.replace("7812.50", "7812.51")):
            with self.subTest(invalid=invalid[:75]), self.assertRaises(ValueError):
                power.parse(invalid)

    def test_invalid_date_and_sample_count(self):
        for index, bad in ((0, "2026-02-29"), (0, "0000-01-01"), (1, "24:00:00"),
                           (1, "00:00:00Z"), (5, "0"), (5, "-1"), (5, "2147483648")):
            header = list(HEADER)
            header[index] = bad
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                power.parse(row(header=header))

    def test_invalid_or_all_missing_power(self):
        for bad in ("", "inf", "+inf", "NaN", "-301", "300.01", "1e999", "０", "0" * 25):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                power.parse(row([bad, *(["-80"] * 255)]))
        with self.assertRaises(ValueError):
            power.parse(row(["-inf", "nan"] * 128))


if __name__ == "__main__":
    unittest.main()
