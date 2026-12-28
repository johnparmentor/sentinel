# SPDX-License-Identifier: Apache-2.0
"""Build the public research fixture from synthetic power on a disposable archive."""

from contextlib import closing
from datetime import datetime, timezone
import json
from pathlib import Path
from tempfile import TemporaryDirectory

import investigate
import monitor_store

START = int(datetime(2026, 1, 1, 12, tzinfo=timezone.utc).timestamp())
MINUTES = 60
SECONDS = 60
BINS = 256
CASE_BINS = (80, 144, 208, 32)
FLOOR = -95


def _rows(minute):
    row = [FLOOR] * BINS
    row[32] += 21
    if minute in (37, 38):
        row[80] += 18
    if minute in (8, 18, 28, 38, 48, 58):
        row[144] += 12
    if minute in (10, 20, 30, 40):
        row[208] += 9
    elif minute == 25:
        row[208] = None
    return [row.copy() for _ in range(SECONDS)]


def generate():
    """Return JSON-safe bin rankings and traces without writing a public file."""
    end = START + (MINUTES - 1) * SECONDS
    with TemporaryDirectory(prefix="sentinel-research-") as directory:
        path = Path(directory).resolve() / "synthetic.sqlite3"
        with closing(monitor_store.connect(path)) as db:
            for minute in range(MINUTES):
                monitor_store.commit(db, START + minute * SECONDS, _rows(minute), "none")
            report = investigate.analyze(db, f"1/{end}/all")
            cases = [dict(report["bins"][bin_index],
                          trace=investigate.analyze(db, f"1/{end}/{bin_index}")["trace"])
                     for bin_index in CASE_BINS]
    return dict(start=START, cases=cases)


def main():
    payload = json.dumps(generate(), allow_nan=False, separators=(",", ":"))
    Path("research-data.js").write_bytes(
        ("// SPDX-License-Identifier: Apache-2.0\nconst ResearchData = " + payload + ";\n").encode("utf-8")
    )


if __name__ == "__main__":
    main()
