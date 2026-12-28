# SPDX-License-Identifier: Apache-2.0
"""Parse one fixed 98–100 MHz rtl_power row into uncalibrated relative dB."""

import calendar
from datetime import datetime
import re

MAX_LINE = 8192
MAX_SAMPLES = (1 << 31) - 1
MAX_ABS_DB = 300
_TIMESTAMP = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2}")
_POWER = re.compile(r"[+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)")


def parse(line: str) -> tuple[int, list[float | None]]:
    """Return UTC Unix seconds and 256 bins; reject malformed or empty data."""
    if not isinstance(line, str) or not 0 < len(line) <= MAX_LINE or not line.isascii():
        raise ValueError("invalid row length or encoding")
    if line.endswith("\r\n"):
        line = line[:-2]
    elif line.endswith("\n"):
        line = line[:-1]
    if "\r" in line or "\n" in line:
        raise ValueError("expected a single CSV row")
    fields = [field.strip(" \t") for field in line.split(",")]
    if len(fields) != 263:
        raise ValueError("expected six header fields and 257 power fields")

    date, time, low, high, width, samples = fields[:6]
    if (low, high) != ("98000000", "100000000") or not re.fullmatch(r"7812\.50{0,4}", width):
        raise ValueError("unexpected frequency grid")
    if not re.fullmatch(r"[1-9][0-9]{0,9}", samples) or int(samples) > MAX_SAMPLES:
        raise ValueError("invalid accumulation count")
    stamp = f"{date} {time}"
    if not _TIMESTAMP.fullmatch(stamp):
        raise ValueError("invalid UTC timestamp")
    try:
        seconds = calendar.timegm(datetime.strptime(stamp, "%Y-%m-%d %H:%M:%S").timetuple())
    except (ValueError, OverflowError):
        raise ValueError("invalid UTC timestamp") from None

    # This producer prints the last power token twice, including missing markers.
    if fields[-1] != fields[-2]:
        raise ValueError("missing repeated final power")
    bins = []
    for token in fields[6:-1]:
        if token in ("-inf", "nan"):
            bins.append(None)
        else:
            if len(token) > 24 or not _POWER.fullmatch(token):
                raise ValueError("invalid power token")
            value = float(token)
            if not -MAX_ABS_DB <= value <= MAX_ABS_DB:
                raise ValueError("power out of bounds")
            bins.append(value)
    if all(value is None for value in bins):
        raise ValueError("no observed power bins")
    return seconds, bins
