import csv
import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import host
import probe


class EvaluationTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name)

    def test_contracts(self):
        self.assertFalse(probe.valid("guide", b'{"ok":true}'))
        self.assertFalse(probe.valid("account", b'{"user":"x","backend":false}'))
        self.assertFalse(probe.valid("home", b"<html>Bad Gateway</html>"))
        self.assertFalse(probe.valid("read", b"not json"))
        self.assertFalse(probe.valid("discover", b'{"items":[{"id":1,"title":"a"},{"id":1,"title":"b"}]}'))
        self.assertTrue(probe.valid("globe", b'[{"slug":"longquan-celadon"}]'))

    def test_archived_baseline(self):
        archive = Path(__file__).parent / "2026-12-17"
        manifest = (archive / "SHA256SUMS").read_text().splitlines()
        self.assertEqual(len(manifest), 13)
        for line in manifest:
            digest, name = line.split()
            self.assertEqual(hashlib.sha256((archive / name).read_bytes()).hexdigest(), digest, name)
        for name, count in (("live", 120), ("local", 120), ("member", 60)):
            with (archive / (name + ".csv")).open(encoding="utf-8") as f:
                rows = list(csv.DictReader(f))
            self.assertEqual(len(rows), count)
            self.assertTrue(all(r["pass_gate"] for r in probe.summarize(rows).values()))
        for name in ("live", "local"):
            data = (archive / f"entry-{name}.jsonl").read_text().splitlines()
            self.assertEqual(len(data), 3)
            self.assertTrue(all(json.loads(line)["pass"] for line in data))

    def test_quantiles_and_gates(self):
        rows = [dict(origin=probe.LIVE, case="health", round=i, curl=0, status=200,
                     ok=1, total_ms=i, ttfb_ms=i, wire_body_B=31) for i in range(1, 21)]
        check = lambda rs: probe.summarize(rs)["health"]
        self.assertEqual(check(rows)["p95"], 19)
        self.assertTrue(check(rows)["pass_gate"])
        self.assertFalse(check(rows[:-1])["pass_gate"])
        self.assertFalse(check(rows+[rows[-1]])["pass_gate"])
        for change in (dict(status=500), dict(ok=0), dict(curl=28), dict(wire_body_B=1025)):
            self.assertFalse(check(rows[:-1]+[rows[-1] | change])["pass_gate"])
        self.assertFalse(check([r | dict(total_ms=601) for r in rows])["pass_gate"])
        with self.assertRaises(ValueError):
            check(rows+[rows[0] | dict(origin="other")])

    def test_circuit_breaker_and_non_overwrite(self):
        for code, count in ((429, 1), (503, 1), (500, 2)):
            path = self.path / str(code)
            row = dict(ok=0, status=code, curl=0, total_ms=2)
            with patch("probe.fetch", return_value=row), patch("probe.time.sleep"):
                self.assertEqual(len(probe.collect(probe.LIVE, path)), count)
                with path.open() as f:
                    self.assertEqual(len(list(csv.DictReader(f))), count)
                with self.assertRaises(FileExistsError):
                    probe.collect(probe.LIVE, path)

    def test_no_live_signup(self):
        with patch("sys.argv", ["probe", "--live", "--register-local", "file"]), \
                patch("sys.stderr"), patch("probe.register_local") as register:
            with self.assertRaises(SystemExit):
                probe.main()
            register.assert_not_called()

    def test_host_counters(self):
        root = self.path
        net = root / "eth0/statistics"
        net.mkdir(parents=True)
        (net / "tx_bytes").write_text("500")
        (root / "stat").write_text("cpu 10 0 30 45 10 0 0 5 10 0\n")
        (root / "meminfo").write_text("MemAvailable: 524288 kB\nMemTotal: 2097152 kB")
        prev = host.snapshot("eth0", root, root)
        cur = prev | dict(total=200, idle=90, wait=20, steal=10,
                          clock=prev["clock"]+5, tx=3125500)
        result = host.delta(prev, cur)
        self.assertEqual(result["busy_pct"], 40)
        self.assertEqual(result["available_MiB"], 512)
        self.assertEqual(result["tx_Mbps"], 5)
        with self.assertRaises(ValueError):
            host.delta(prev, cur | dict(tx=0))
