# SPDX-License-Identifier: Apache-2.0
import itertools
import json
from pathlib import Path
import re
import sys
import tempfile
import unittest

import investigate
import monitor_store as store
from monitor_client import Monitor, bounded_read
from recurrence import describe

T = 1800000000


class Investigation(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = store.connect(Path(tmp.name).resolve() / "db")
        self.addCleanup(self.db.close)

    def minute(self, offset, level, hits=(), phase="none"):
        values = [None]*256
        values[10] = [level, -30]
        values[20] = [12, -30]
        events = [dict(bin=i, low=i, high=i, rise=rise, baseline=0, minutes=n,
                       level=rise, kind="new") for i, rise, n in hits]
        self.db.execute("INSERT INTO minutes VALUES(?,?,?,?,?,?)",
                        (T+60*offset,60,phase,store.encode(values),256,json.dumps(events)))

    def test_history_not_limited_to_latest_changes(self):
        self.minute(0, 18, [(10,18,120)])
        for i in range(1,121):
            self.minute(i, 0, [(20,12,100)])
        self.assertEqual(len(store.history(self.db)["changes"]), 100)
        result = investigate.analyze(self.db, f"168/{T+7200}/all")
        a, b = [result["bins"][i] for i in (10,20)]
        self.assertEqual((a["rank"], b["rank"], b["hits"]), (1,2,120))
        self.assertEqual(b["best"]["stamp"], T+7200)
        short = investigate.analyze(self.db, f"1/{T+7200}/all")
        self.assertEqual(short["slots"], 60)
        self.assertIsNone(short["bins"][10]["best"])

    def test_rank_trace_and_phase(self):
        self.minute(0, 12, [(10,12,5), (20,12,10)])
        self.minute(1, 15, [(10,15,90)], "startup")
        for i in range(3,11):
            self.minute(i, 6 if i%2==0 else 5.99)
        q = f"24/{T+600}/"
        result = investigate.analyze(self.db, q+"all")
        a = result["bins"][10]
        self.assertEqual((a["rank"],a["period"],a["cycles"],a["first"],a["returns"]), (2,2,3,4,3))
        self.assertEqual((a["active"],a["observed"]), (5,9))
        trace = investigate.analyze(self.db, q+"10")["trace"]
        self.assertEqual(trace[1:3], [None,None])
        self.assertEqual(trace[0][2]["rise"], 12)
        self.assertEqual(trace[4], [6,-30,None])
        self.assertEqual(result["bins"][1]["observed"], 0)

    def test_bounded_process(self):
        def command(code):
            return [sys.executable, "-ISB", "-c", code]
        self.assertEqual(bounded_read(command("print(42)"), 16, 5), 42)
        with self.assertRaises(ValueError):
            bounded_read(command("print('x'*100000)"), 512, 5)
        with self.assertRaises(ValueError):
            bounded_read(command("import time; time.sleep(20)"), 512, 0.2)

    def test_bounded_queries(self):
        reader = Monitor("host", None)
        reader.history = {"end":T}
        for q in ["", f"1/{T}/256", f"1/{T}/0;id", f"1/{T}/all\n", f"0/{T}/all",
                  f"1/{T+1}/all", f"24/{T+60}/all", f"24/{T-86400}/0"]:
            with self.assertRaises(ValueError):
                reader.investigate(q)
        with self.assertRaises(ValueError):
            investigate.analyze(self.db, f"1/{T}/all")

    def test_independent_pattern_oracle(self):
        for chars in itertools.product("01?", repeat=8):
            s = "".join(chars)
            a = describe(s)
            groups = [re.findall("1+", block) for block in s.split("?")]
            self.assertEqual(a["returns"], sum(max(0,len(g)-1) for g in groups))
            self.assertEqual(a["runs"], len(re.findall("1+", s)))
            self.assertEqual(a["period"], 2 if s == "01010101" else None)
