"""Reference oracle: evaluates STL formulas with RTAMT (BSD-3-Clause).

Usage: rtamt_oracle.py [IN.json OUT.json]   (stdin and stdout when no paths)

Reads one JSON batch:
    {"cases": [{"id": "...", "formula": "...", "data": {"sig": [..], ...}}]}
Writes one JSON object:
    {"results": [{"id": "...", "sign": [1, -1, 0, ...]}]}  or  {"id": ..., "error": "..."}

Only the sign of the robustness is returned: +1 means the formula holds at
that sample, -1 means it does not, 0 means a tie (a value exactly on a
threshold), where strict and non-strict comparisons cannot be told apart.
Signs also avoid putting infinities into JSON.
"""

import json
import sys

import rtamt


def sign(v):
    if v > 0:
        return 1
    if v < 0:
        return -1
    return 0


def evaluate(case):
    data = case["data"]
    names = sorted(data)
    if not names:
        raise ValueError("case has no signals")
    n = len(data[names[0]])
    spec = rtamt.StlDiscreteTimeSpecification()
    for name in names:
        if len(data[name]) != n:
            raise ValueError("signal %s has %d samples, expected %d" % (name, len(data[name]), n))
        spec.declare_var(name, "float")
    spec.declare_var("rs_out", "float")
    spec.spec = "rs_out = " + case["formula"]
    spec.parse()
    dataset = {"time": list(range(n))}
    for name in names:
        dataset[name] = [float(x) for x in data[name]]
    rob = spec.evaluate(dataset)
    return [sign(v) for _, v in rob]


def run(batch):
    results = []
    for case in batch["cases"]:
        try:
            results.append({"id": case["id"], "sign": evaluate(case)})
        except Exception as e:  # report per case; one bad formula must not hide the rest
            results.append({"id": case["id"], "error": "%s: %s" % (type(e).__name__, e)})
    return {"results": results}


def main(argv):
    # With two paths, read the batch from a file and write the result to a
    # file. The test harness uses this mode, so a large batch never waits on
    # a pipe. With no arguments, use stdin and stdout.
    if len(argv) == 2:
        with open(argv[0], encoding="utf-8") as f:
            batch = json.load(f)
        with open(argv[1], "w", encoding="utf-8") as f:
            json.dump(run(batch), f)
        return
    if argv:
        sys.exit("usage: rtamt_oracle.py [IN.json OUT.json]")
    batch = json.load(sys.stdin)
    json.dump(run(batch), sys.stdout)
    sys.stdout.write("\n")


if __name__ == "__main__":
    main(sys.argv[1:])
