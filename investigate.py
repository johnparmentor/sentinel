# SPDX-License-Identifier: Apache-2.0
"""Read a fixed archive window without controlling the radio."""
from contextlib import closing
import json
import math
from pathlib import Path
import re
import sqlite3
import struct
import sys

from recurrence import describe

DB = Path("/var/lib/sentinel-monitor/history.sqlite3")
PAIR = struct.Struct("<dd")
BINS = 256
THRESHOLD = 6.0


def arguments(text):
    match = re.fullmatch(r"(1|24|168)/([0-9]{10})/(all|[0-9]{1,3})", text)
    if not match:
        raise ValueError("invalid query")
    hours, end, target = match.groups()
    if int(end) % 60 or (target != "all" and int(target) >= BINS):
        raise ValueError("invalid window or bin")
    return int(hours), int(end), None if target == "all" else int(target)


def priority(event):
    return event["rise"], event["minutes"], event["stamp"], -event["bin"]


def analyze(db, query):
    hours, end, target = arguments(query)
    start = end - (hours * 60 - 1) * 60
    # Release SQLite's reader lock before scanning the bins.
    records = db.execute(
        "SELECT stamp,phase,summary,events FROM minutes WHERE stamp BETWEEN ? AND ? ORDER BY stamp",
        (start, end)).fetchall()
    if not records or records[-1][0] != end:
        raise ValueError("snapshot unavailable")
    phase = records[-1][1]
    if phase not in ("none", "startup"):
        raise ValueError("invalid phase")
    if records[0][0] % 60:
        raise ValueError("invalid first stamp")
    start = records[0][0]
    size = (end - start)//60 + 1
    result = dict(start=start, end=end, phase=phase, slots=size)
    states = [bytearray(b"?" * size) for _ in range(BINS)] if target is None else None
    trace = [None] * size
    best = [None] * BINS
    counts = [0] * BINS
    for stamp, diagnostic, blob, events in records:
        if diagnostic != phase:
            continue
        slot = (stamp-start)//60
        if len(blob) != PAIR.size * BINS or stamp % 60:
            raise ValueError("invalid archive")
        if target is None:
            for i, (level, _) in enumerate(PAIR.iter_unpack(blob)):
                if math.isfinite(level):
                    states[i][slot] = ord("1") if level >= THRESHOLD else ord("0")
        else:
            level, raw = PAIR.unpack_from(blob, target*PAIR.size)
            if math.isfinite(level):
                trace[slot] = [level, raw, None]
        for event in json.loads(events):
            i = event["bin"]
            if target is not None:
                if i == target and trace[slot] is not None:
                    trace[slot][2] = event
                continue
            counts[i] += 1
            event["stamp"] = stamp
            if best[i] is None or priority(event) > priority(best[i]):
                best[i] = event
    if target is not None:
        return dict(result, bin=target, trace=trace)
    bins = [dict(describe(state.decode("ascii")), bin=i, best=best[i], hits=counts[i])
            for i, state in enumerate(states)]
    ranked = sorted((item for item in bins if item["best"]),
                    key=lambda item: priority(item["best"]), reverse=True)
    for rank, item in enumerate(ranked, 1):
        item["rank"] = rank
    return dict(result, bins=bins)


def main():
    if len(sys.argv) != 2:
        raise SystemExit(2)
    arguments(sys.argv[1])
    with closing(sqlite3.connect(DB.as_uri()+"?mode=ro", uri=True, timeout=2)) as db:
        db.execute("PRAGMA query_only=ON")
        db.execute("PRAGMA trusted_schema=OFF")
        print(json.dumps(analyze(db, sys.argv[1]), allow_nan=False, separators=(",", ":")))
