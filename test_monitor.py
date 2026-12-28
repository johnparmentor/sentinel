# SPDX-License-Identifier: Apache-2.0
import json
import random
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import build_monitor
import monitor_pi
import monitor_store as store
from monitor_client import Monitor
from test_power import row

T = 1800000000


def samples():
    return [[-50.] * 256 for _ in range(60)]


class Archive(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name).resolve() / "private.sqlite"
        self.db = store.connect(self.path)
        self.addCleanup(self.db.close)

    def test_lossless_bounded_payload(self):
        data = samples()
        data[0][:5] = [-300., -0.01, 13.37, None, 300.]
        data[22] = None
        self.assertEqual(store.unpack_rows(store.pack_rows(data)), data)
        data[1][5] = 0.001
        with self.assertRaises(ValueError):
            store.pack_rows(data)

    def test_history_single_snapshot(self):
        with patch.object(store, "last", side_effect=AssertionError):
            self.assertIsNone(store.history(self.db)["end"])
        store.commit(self.db, T, samples(), "none")
        with patch.object(store, "last", return_value=T-60):
            self.assertEqual(store.history(self.db)["end"], T)

    def test_reopen_and_detect(self):
        for i in range(5):
            store.commit(self.db, T + i*60, samples(), "startup")
        self.assertEqual(store.history(self.db)["ready"], 0)
        data = samples()
        for i in [12, 13]:
            data[i][90] += 12
        store.commit(self.db, T+300, data, "startup")
        reader = store.connect(self.path, True)
        self.addCleanup(reader.close)
        hist = store.history(reader)
        self.assertEqual(hist["ready"], 256)
        self.assertEqual(hist["hours"], [[T, 360, 6, 1]])
        hit, = hist["changes"]
        self.assertEqual((hit["kind"], hit["bin"], hit["minutes"]), ("new", 90, 5))
        self.assertEqual(store.recording(reader, T+300), (T+300, data, "startup"))
        with self.assertRaises(ValueError):
            store.commit(self.db, T+300, data, "none")
        store.commit(self.db, T+360+store.DAY, data, "none")
        self.assertFalse(store.history(reader)["changes"][0]["replay"])
        self.assertEqual(store.history(reader)["ready"], 0)

    def test_distinct_diagnostic_baselines(self):
        for i in range(5):
            store.commit(self.db, T + i*60, samples(), "startup")
        store.commit(self.db, T+300, samples(), "none")
        self.assertEqual(store.history(self.db)["ready"], 0)

    def test_equal_relative_pair_prefers_raw_support(self):
        data = samples()
        for i in (0,1,4,5):
            if i < 2:
                data[i] = [-60.] * 256
            data[i][5] += 10
        self.assertEqual(store.summarize(data)[5], [10, -40])

    def test_retention_and_missing_slots(self):
        data = samples()
        data[0] = data[20] = data[59] = None
        store.commit(self.db, T, data, "none")
        self.assertEqual(store.recording(self.db, T), (T+1, data[1:-1], "none"))
        store.commit(self.db, T+store.DAY, samples(), "none")
        with self.assertRaises(ValueError):
            store.recording(self.db, T)
        self.assertEqual(store.history(self.db)["minutes"], 2)
        store.commit(self.db, T+store.WEEK, samples(), "none")
        self.assertEqual(store.history(self.db)["minutes"], 2)
        self.assertEqual(store.history(self.db)["hours"][0][0], T+store.DAY)

    def test_audit_separates_missing_minutes_and_partial_seconds(self):
        self.assertEqual(store.audit(self.db), {"minutes": 0})
        store.commit(self.db, T, samples(), "none")
        store.commit(self.db, T+180, samples()[:58]+[None]*2, "startup")
        stats = store.audit(self.db)
        self.assertEqual((stats["span"], stats["minutes"], stats["longest_gap"]), (4,2,2))
        self.assertEqual((stats["reports"], stats["missing_reports"]), (118,122))
        self.assertEqual(stats["partial_minutes"], 1)
        self.assertEqual(stats["startup_warning_minutes"], 1)
        self.db.execute("DELETE FROM replay WHERE stamp=?", (T,))
        self.assertEqual(store.audit(self.db)["replay_mismatches"], 1)
        self.db.execute("DELETE FROM minutes WHERE stamp=?", (T+180,))
        with self.assertRaises(ValueError):
            store.audit(self.db)

    def test_week_includes_outages_at_both_edges(self):
        stop = T + store.WEEK
        self.assertEqual(store.window_coverage(self.db, stop)["missing_minutes"], 10080)
        store.commit(self.db, T+120, samples(), "none")
        store.commit(self.db, stop-240, samples(), "none")
        week = store.window_coverage(self.db, stop+17)
        self.assertEqual((week["leading_gap"], week["trailing_gap"]), (2,3))
        self.assertEqual((week["missing_minutes"], week["missing_reports"]), (10078,604680))

    def test_full_archive_rollover(self):
        # Fill the retention windows with noisy data and 12 events/minute.
        rng = random.Random(77)
        rows = [[rng.randint(-30000, 30000)/100 for _ in range(256)] for _ in range(60)]
        blob = store.encode(store.summarize(rows))
        body = store.pack_rows(rows)
        events = json.dumps([dict(bin=j, low=j, high=j, kind="stronger", rise=6.987654321,
                                  level=10.129999999999, baseline=3.142345678999, minutes=1440)
                             for j in range(12)])
        with self.db:
            self.db.executemany("INSERT INTO minutes VALUES(?,?,?,?,?,?)",
                                ((T-60*i, 60, "none", blob, 256, events) for i in range(1,10081)))
            self.db.executemany("INSERT INTO replay VALUES(?,?)",
                                ((T-60*i, body) for i in range(1,1441)))
        store.commit(self.db, T, rows, "none")
        hist = store.history(self.db)
        self.assertEqual((hist["minutes"], hist["ready"], len(hist["changes"])), (10080,256,100))
        stats = store.audit(self.db)
        self.assertEqual((stats["span"], stats["reports"], stats["replay_minutes"],
                          stats["replay_mismatches"]), (10080,604800,1440,0))
        self.assertEqual(self.db.execute("SELECT count(*) FROM replay").fetchone()[0], 1440)
        self.assertLess(self.db.execute("PRAGMA page_count").fetchone()[0], 40960)

    def test_rollback_interrupted_write(self):
        store.commit(self.db, T, samples(), "none")
        self.db.execute("CREATE TRIGGER abort BEFORE INSERT ON replay BEGIN SELECT RAISE(ABORT,'stop'); END")
        with self.assertRaises(store.sqlite3.IntegrityError):
            store.commit(self.db, T+store.WEEK, samples(), "none")
        self.assertEqual(store.last(self.db), T)
        self.assertEqual(store.recording(self.db, T)[1], samples())

    def test_receiver_boundary_and_stale(self):
        live = self.path.with_name("live.json")
        a = row().replace("00:00:03", "00:00:59")
        b = row().replace("00:00:03", "00:01:00")
        with patch.object(monitor_pi, "LIVE", live), patch("time.time", return_value=86460):
            with self.assertRaises(ValueError):
                monitor_pi.collect(self.db, [a,b,b])
            self.assertEqual(store.history(self.db)["hours"], [[86400,1,1,0]])
            self.assertEqual(len(json.loads(live.read_bytes())[1]), 2)
            for invalid in (a, row()):
                with self.assertRaises(ValueError):
                    monitor_pi.collect(self.db, [invalid])


class Feed(unittest.TestCase):
    def test_platform_independent_archive_metadata(self):
        info = build_monitor.entry("example.py")
        self.assertEqual(info.create_system, 0)
        self.assertEqual(info.date_time, (1980, 1, 1, 0, 0, 0))

    def test_admission_rejects_missing_alias_and_duplicate(self):
        node = "/dev/bus/usb/001/002"
        props = b"ID_VENDOR_ID=0bda\nID_MODEL_ID=2838\n"
        valid = props + b"SYSTEMD_ALIAS=/dev/sentinel-spectrum-receiver\n"
        with patch.object(Path, "is_char_device", return_value=True):
            for devices, info in [(b"one", props), (b"one\ntwo", valid)]:
                with patch("subprocess.check_output", side_effect=[devices, info]):
                    with self.assertRaises(RuntimeError):
                        monitor_pi.admit(node)
            with patch("subprocess.check_output", side_effect=[b"one", valid]):
                monitor_pi.admit(node)

    def test_live_gaps(self):
        reader = Monitor("host", None)
        def send(*timestamps):
            reader.update(dict(phase="none", samples=[[t, [-30.]*256] for t in timestamps]))
        send(T,T+2)
        self.assertIsNone(reader.snapshot()["rows"][1])
        with self.assertRaises(ValueError):
            send(T+2)
        send(T+120)
        self.assertEqual(reader.snapshot()["start"], T+2)
        with patch("time.time", return_value=T+130):
            self.assertEqual(reader.snapshot()["state"], "Stale or clock mismatch")
        send(T+500)
        self.assertEqual(len(reader.snapshot()["rows"]), 1)
        reader.history = dict(end=T)
        for stamp in (T+60, T-1, T-store.DAY):
            with self.assertRaises(ValueError):
                reader.minute(stamp)
