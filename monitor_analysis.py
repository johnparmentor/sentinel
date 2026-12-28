# SPDX-License-Identifier: Apache-2.0
"""Offline sustained-power summaries and historical change candidates."""

import math

BINS = 256
SLOTS = 60
MIN_OBSERVATIONS = 48
MAX_PRIOR_MINUTES = 1440
MIN_PRIOR_MINUTES = 5
MAD_FACTOR = 6 * 1.4826
MIN_RISE = 6.0
MIN_RAW_RISE = 1.0
MAX_CANDIDATES = 12


def _parts(value, length):
    if not isinstance(value, (list, tuple)) or len(value) != length:
        raise ValueError(f"expected {length} entries")
    return value


def _power(value):
    if type(value) not in (int, float):
        raise ValueError("expected finite power")
    try:
        return _finite(float(value))
    except OverflowError:
        raise ValueError("expected finite power") from None


def _finite(value):
    if not math.isfinite(value):
        raise ValueError("power or derived level out of range")
    return value


def _median(values):
    ordered = sorted(values)
    mid = len(ordered) // 2
    if len(ordered) % 2:
        return ordered[mid]
    a, b = ordered[mid - 1], ordered[mid]
    total = a + b
    return total / 2 if math.isfinite(total) else a / 2 + b / 2


def summarize(rows):
    """Return per-bin [normalized, raw] maxima of adjacent pair minima.

    A slot needs at least half the band observed to be usable. An unusable
    slot or an individual missing bin breaks that bin's consecutive pairs.
    Use the raw level from the same pair as the strongest normalized rise.
    """
    counts = [0] * BINS
    norm_peak = [-math.inf] * BINS
    raw_peak = [-math.inf] * BINS
    previous = None
    usable = 0
    for row in _parts(rows, SLOTS):
        if row is None:
            previous = None
            continue
        raw = [None if value is None else _power(value) for value in _parts(row, BINS)]
        observed = [value for value in raw if value is not None]
        if len(observed) < BINS // 2:
            previous = None
            continue
        usable += 1
        center = _median(observed)
        normalized = [None] * BINS
        for j, value in enumerate(raw):
            if value is None:
                continue
            counts[j] += 1
            relative = normalized[j] = _finite(value - center)
            if previous is None or previous[0][j] is None:
                continue
            pair = min(previous[1][j], relative)
            raw_pair = min(previous[0][j], value)
            if pair > norm_peak[j] or (pair == norm_peak[j] and raw_pair > raw_peak[j]):
                raw_peak[j] = raw_pair
                norm_peak[j] = pair
        previous = raw, normalized
    if usable < MIN_OBSERVATIONS:
        return [None] * BINS
    return [
        [norm_peak[j], raw_peak[j]] if counts[j] >= MIN_OBSERVATIONS and norm_peak[j] != -math.inf else None
        for j in range(BINS)
    ]


def _summary(summary):
    for item in _parts(summary, BINS):
        if item is None:
            yield None
        else:
            level, raw = _parts(item, 2)
            yield _power(level), _power(raw)


def detect(history, current):
    """Compare one minute to its prior history; return eligible count and candidates.

    Eligibility requires a current summary and five prior summaries in the
    bin. Bounds are inclusive bin indices. A group's strongest rise supplies
    its bin, kind and diagnostics; ties favor the lower bin.
    """
    if not isinstance(history, (list, tuple)) or len(history) > MAX_PRIOR_MINUTES:
        raise ValueError("expected at most 1440 prior minute summaries")
    present = list(_summary(current))
    prior = [[] for _ in range(BINS)]
    raw_prior = [[] for _ in range(BINS)]
    for minute in history:
        for j, item in enumerate(_summary(minute)):
            if item is not None and present[j] is not None:
                level, raw = item
                prior[j].append(level)
                raw_prior[j].append(raw)

    eligible = 0
    groups = []
    group = None
    for j, item in enumerate(present):
        hit = None
        values = prior[j]
        if item is not None and len(values) >= MIN_PRIOR_MINUTES:
            eligible += 1
            level, raw = item
            if level >= MIN_RISE and _finite(raw - _median(raw_prior[j])) >= MIN_RAW_RISE:
                baseline = _median(values)
                rise = _finite(level - baseline)
                if rise >= MIN_RISE:
                    mad = _median([_finite(abs(value - baseline)) for value in values])
                    if rise >= max(MIN_RISE, _finite(MAD_FACTOR * mad)):
                        hit = dict(bin=j, low=j, high=j, rise=rise, baseline=baseline,
                                   level=level, minutes=len(values),
                                   kind="new" if max(values) < MIN_RISE else "stronger")
        if hit is None:
            group = None
        elif group is None:
            group = hit
            groups.append(group)
        else:
            group["high"] = j
            if hit["rise"] > group["rise"]:
                hit["low"] = group["low"]
                group.update(hit)
    groups.sort(key=lambda candidate: (-candidate["rise"], candidate["bin"]))
    return eligible, groups[:MAX_CANDIDATES]
