# SPDX-License-Identifier: Apache-2.0
"""Bounded private archive. Commit evidence and findings together."""
import json
import math
import sqlite3
import struct
import zlib

from monitor_analysis import detect, summarize

DAY = 86400
WEEK = 7 * DAY
GRID = struct.Struct("<512d")


def encode(summary):
    return GRID.pack(*(v for pair in summary for v in (pair or [math.nan, math.nan])))


def decode(blob):
    return [None if math.isnan(a) else [a, b] for a, b in struct.iter_unpack("<dd", blob)]


def connect(path, readonly=False):
    db = sqlite3.connect(path.as_uri() + ("?mode=ro" if readonly else "?mode=rwc"), uri=True, timeout=3)
    db.execute("PRAGMA trusted_schema=OFF")
    if readonly:
        db.execute("PRAGMA query_only=ON")
        return db
    db.execute("PRAGMA page_size=4096")
    db.execute("PRAGMA max_page_count=40960")
    db.execute("PRAGMA synchronous=FULL")
    db.executescript("""
        CREATE TABLE IF NOT EXISTS minutes (
          stamp INTEGER PRIMARY KEY, reports INTEGER, phase TEXT, summary BLOB,
          eligible INTEGER, events TEXT);
        CREATE TABLE IF NOT EXISTS replay (stamp INTEGER PRIMARY KEY, body BLOB);
    """)
    return db


def last(db):
    return db.execute("SELECT max(stamp) FROM minutes").fetchone()[0]


# The supported rtl_power producer emits hundredths of a dB. Store them
# losslessly as signed integers. The two reserved codes distinguish a
# missing bin from an absent second. Never round an unexpected format.
SLOT = struct.Struct("<256h")
GAP = SLOT.pack(*([-32768] * 256))


def pack_rows(rows):
    data = bytearray(b"R1")
    for row in rows:
        if row is None:
            data.extend(GAP)
            continue
        codes = []
        for v in row:
            if v is None:
                codes.append(-32767)
            else:
                code = round(v * 100)
                if abs(code) > 30000 or code / 100 != v:
                    raise ValueError("unsupported rtl_power precision")
                codes.append(code)
        data.extend(SLOT.pack(*codes))
    return zlib.compress(data, 1)


def unpack_rows(body):
    data = zlib.decompress(body)
    if not data.startswith(b"R1"):
        return json.loads(data)  # pilot archive
    if len(data) != 2 + 60 * SLOT.size:
        raise ValueError("invalid minute length")
    return [None if row[0] == -32768 else
            [None if code == -32767 else code / 100 for code in row]
            for row in SLOT.iter_unpack(data[2:])]


def commit(db, stamp, rows, phase):
    if stamp % 60 or len(rows) != 60 or phase not in ("none", "startup"):
        raise ValueError("invalid minute")
    previous = last(db)
    if previous is not None and stamp <= previous:
        raise ValueError("out-of-order minute")
    summary = summarize(rows)
    prior = [decode(blob) for blob, in db.execute(
        "SELECT summary FROM minutes WHERE stamp>=? AND stamp<? AND phase=? ORDER BY stamp",
        (stamp - DAY, stamp, phase))]
    eligible, events = detect(prior, summary)
    body = pack_rows(rows)
    with db:
        db.execute("DELETE FROM replay WHERE stamp<=?", (stamp - DAY,))
        db.execute("DELETE FROM minutes WHERE stamp<=?", (stamp - WEEK,))
        db.execute("INSERT INTO minutes VALUES(?,?,?,?,?,?)",
                   (stamp, sum(row is not None for row in rows), phase, encode(summary),
                    eligible, json.dumps(events, allow_nan=False, separators=(",", ":"))))
        db.execute("INSERT INTO replay VALUES(?,?)", (stamp, body))


def history(db):
    # One point per hour, including coverage and total candidate groups.
    # Take the end from the same SQLite snapshot as the observations.
    end = None
    hours = {}
    changes = []
    count = ready = 0
    for stamp, reports, eligible, events, phase in db.execute(
            "SELECT stamp,reports,eligible,events,phase FROM minutes ORDER BY stamp DESC"):
        count += 1
        if count == 1:
            end = stamp
            ready = eligible
        point = hours.setdefault(stamp // 3600 * 3600, [0, 0, 0])
        point[0] += reports
        point[1] += 1
        candidates = json.loads(events)
        point[2] += len(candidates)
        if len(changes) < 100:
            for event in candidates[:100-len(changes)]:
                changes.append(dict(event, stamp=stamp, phase=phase, replay=stamp > end-DAY))
    return dict(hours=[[t, *hours[t]] for t in sorted(hours)], changes=changes,
                minutes=count, ready=ready, end=end)


def window_coverage(db, now):
    """Check the last 10,080 closed UTC minutes independently of archive bounds."""
    stop = int(now) // 60 * 60
    start = stop - WEEK
    row = db.execute("""
        SELECT min(stamp), max(stamp), count(*), coalesce(sum(reports), 0)
        FROM minutes WHERE stamp >= ? AND stamp < ?
    """, (start, stop)).fetchone()
    first, last_stamp, count, reports = row
    return dict(start=start, stop_exclusive=stop, expected_minutes=WEEK//60,
                leading_gap=(first-start)//60 if count else None,
                trailing_gap=(stop-last_stamp)//60-1 if count else None,
                missing_minutes=WEEK//60-count, missing_reports=WEEK-reports)


def audit(db):
    """Report retention and gaps without reading individual power values."""
    rows = db.execute("""
        SELECT stamp, reports, eligible, phase, replay.stamp IS NOT NULL
        FROM minutes LEFT JOIN replay USING(stamp)
        UNION ALL
        SELECT stamp, NULL, NULL, NULL, 1 FROM replay
        WHERE NOT EXISTS (SELECT 1 FROM minutes WHERE minutes.stamp = replay.stamp)
        ORDER BY 1
    """).fetchall()
    if not rows:
        return dict(minutes=0)
    first, end = rows[0][0], rows[-1][0]
    if any(t % 60 or type(n) is not int or not 1 <= n <= 60 or
           type(ready) is not int or not 0 <= ready <= 256 or
           phase not in ("startup", "none") for t, n, ready, phase, _ in rows):
        raise ValueError("invalid archive metadata")
    span = (end - first) // 60 + 1
    total = sum(n for _, n, *_ in rows)
    gaps = [(b[0] - a[0]) // 60 - 1 for a, b in zip(rows, rows[1:])]
    return dict(first=first, end=end, minutes=len(rows), span=span,
                missing_minutes=span-len(rows), longest_gap=max(gaps, default=0),
                partial_minutes=sum(n < 60 for _, n, *_ in rows),
                reports=total, missing_reports=span * 60 - total,
                compared_minutes=sum(r[2] > 0 for r in rows),
                startup_warning_minutes=sum(r[3] == "startup" for r in rows),
                replay_minutes=sum(r[4] for r in rows),
                replay_mismatches=sum(bool(r[4]) != (r[0] > end - DAY) for r in rows),
                page_bytes=db.execute("PRAGMA page_size").fetchone()[0] *
                           db.execute("PRAGMA page_count").fetchone()[0])


def recording(db, stamp):
    result = db.execute("SELECT body,phase FROM replay JOIN minutes USING(stamp) WHERE stamp=?",
                        (stamp,)).fetchone()
    if result is None:
        raise ValueError("recording unavailable")
    rows = unpack_rows(result[0])
    first = next(i for i, row in enumerate(rows) if row is not None)
    stop = 60 - next(i for i, row in enumerate(reversed(rows)) if row is not None)
    return stamp + first, rows[first:stop], result[1]
