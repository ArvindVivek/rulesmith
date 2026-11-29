"""Tests for host/oracle/rtamt_oracle.py, the RTAMT reference oracle."""

import json
import os
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ORACLE_DIR = os.path.join(HERE, "..", "..", "host", "oracle")
sys.path.insert(0, ORACLE_DIR)

import rtamt_oracle  # noqa: E402

A = [1, 2, 0, 1, 0, 0.5]
B = [0, 1, 1, 0, 0, 1]


def signs(formula, data=None):
    out = rtamt_oracle.run({"cases": [{"id": "c", "formula": formula, "data": data or {"a": A, "b": B}}]})
    res = out["results"][0]
    if "error" in res:
        raise AssertionError(res["error"])
    return res["sign"]


class OracleSemantics(unittest.TestCase):
    """The probe vectors from docs/design.md; these pin RTAMT's window clipping."""

    def test_until_from_zero(self):
        self.assertEqual(signs("((a > 0.5) until[0:2] (b > 0.5))"), [1, 1, 1, -1, -1, 1])

    def test_until_later_window(self):
        self.assertEqual(signs("((a > 0.5) until[1:2] (b > 0.5))"), [1, 1, -1, -1, -1, -1])

    def test_always_clipped(self):
        self.assertEqual(signs("(always[1:3] (a > 0.5))"), [-1, -1, -1, -1, 0, 1])

    def test_historically_before_start(self):
        self.assertEqual(signs("(historically[2:3] (a > 0.5))"), [1, 1, 1, 1, -1, -1])

    def test_constants(self):
        self.assertEqual(signs("(1 > 0)"), [1] * 6)
        self.assertEqual(signs("(0 > 1)"), [-1] * 6)


class OracleProtocol(unittest.TestCase):
    def test_bad_formula_is_reported_per_case(self):
        out = rtamt_oracle.run(
            {
                "cases": [
                    {"id": "bad", "formula": "(a >", "data": {"a": A}},
                    {"id": "good", "formula": "(a > 0.5)", "data": {"a": A}},
                ]
            }
        )
        self.assertIn("error", out["results"][0])
        self.assertEqual(out["results"][1]["sign"], [1, 1, -1, 1, -1, 0])

    def test_mismatched_lengths(self):
        out = rtamt_oracle.run({"cases": [{"id": "x", "formula": "(a > b)", "data": {"a": [1, 2], "b": [1]}}]})
        self.assertIn("expected 2", out["results"][0]["error"])

    def test_stdin_stdout(self):
        batch = {"cases": [{"id": "c", "formula": "(eventually[0:1] (b > 0.5))", "data": {"b": B}}]}
        proc = subprocess.run(
            [sys.executable, "-I", os.path.join(ORACLE_DIR, "rtamt_oracle.py")],
            input=json.dumps(batch),
            capture_output=True,
            text=True,
            check=True,
        )
        self.assertEqual(json.loads(proc.stdout), {"results": [{"id": "c", "sign": [1, 1, 1, -1, 1, 1]}]})

    def test_file_mode(self):
        batch = {"cases": [{"id": "c", "formula": "(eventually[0:1] (b > 0.5))", "data": {"b": B}}]}
        with tempfile.TemporaryDirectory() as d:
            src, dst = os.path.join(d, "in.json"), os.path.join(d, "out.json")
            with open(src, "w", encoding="utf-8") as f:
                json.dump(batch, f)
            proc = subprocess.run(
                [sys.executable, "-I", os.path.join(ORACLE_DIR, "rtamt_oracle.py"), src, dst],
                capture_output=True,
                text=True,
                check=True,
            )
            self.assertEqual(proc.stdout, "")
            with open(dst, encoding="utf-8") as f:
                self.assertEqual(json.load(f), {"results": [{"id": "c", "sign": [1, 1, 1, -1, 1, 1]}]})

    def test_one_path_is_a_usage_error(self):
        proc = subprocess.run(
            [sys.executable, "-I", os.path.join(ORACLE_DIR, "rtamt_oracle.py"), "only-one"],
            capture_output=True,
            text=True,
        )
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("usage", proc.stderr)


if __name__ == "__main__":
    unittest.main()
