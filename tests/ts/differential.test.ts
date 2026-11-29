// Checks the Rulesmith evaluators against RTAMT, an independent STL library
// (BSD-3-Clause). This run is sized for `make test`; `make diff-full` runs
// 10,000 cases per check in chunks (tests/ts/diff_full.ts).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BATCH, CHECKS, RANDOM, runCheck } from './differential.ts';

// 100 keeps `make test` near 20 s.
const TRACES = Number(process.env.RULESMITH_DIFF_TRACES ?? 100);

// Progress lines only when a check needs more than one oracle call, so a long
// run shows it is moving and the short run stays quiet.
const progress = TRACES > BATCH ? (line: string) => process.stderr.write(`[diff] ${line}\n`) : undefined;

test(`random formulas agree with RTAMT (${TRACES} formulas)`, (t) => {
  const tally = runCheck(RANDOM, 0, TRACES, progress);
  t.diagnostic(`${tally.instants} instants compared, ${tally.ties} ties skipped`);
  assert.equal(tally.cases, TRACES);
  assert.ok(tally.instants > TRACES * 40 * 0.5);
});

for (const name of CHECKS.filter((c) => c !== RANDOM)) {
  test(`${name}: whole-trace and streaming evaluators agree with RTAMT on ${TRACES} random traces`, (t) => {
    const tally = runCheck(name, 0, TRACES, progress);
    t.diagnostic(`${tally.instants} instants compared, ${tally.ties} ties skipped; ${tally.passing} traces pass, ${tally.failing} fail`);
    assert.equal(tally.cases, TRACES);
    // Random traces that never break the rule would make this check weak.
    assert.ok(tally.failing > TRACES * 0.05, `only ${tally.failing} of ${TRACES} traces break the rule`);
    assert.ok(tally.passing > TRACES * 0.05, `only ${tally.passing} of ${TRACES} traces satisfy the rule`);
  });
}
