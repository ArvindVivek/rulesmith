// Checks the Rulesmith evaluators against RTAMT, an independent STL library
// (BSD-3-Clause). The default run is sized for `make test`; set
// RULESMITH_DIFF_TRACES=10000 for the full run that the docs quote.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { analyzeRule } from '../../host/rulesmith/src/analyze.ts';
import { evaluate } from '../../host/rulesmith/src/evaluate.ts';
import type { Expr, Rule } from '../../host/rulesmith/src/ir.ts';
import { OnlineMonitor } from '../../host/rulesmith/src/online.ts';
import { toRtamt } from '../../host/rulesmith/src/rtamt.ts';
import { asRuleSpec, lowerSpec } from '../../host/rulesmith/src/spec.ts';
import { rng } from './helpers.ts';
import { randomExpr, randomTrace } from './gen.ts';
import { runOracle, ruleTrace, traceData, type OracleCase } from './oracle.ts';

// 100 keeps `make test` near 20 s; RTAMT needs about 0.2 s per 6000-tick
// trace of the demo rule, so the full run takes about 35 minutes.
const TRACES = Number(process.env.RULESMITH_DIFF_TRACES ?? 100);
const BATCH = 250;

interface Tally {
  instants: number;
  ties: number;
  passing: number;
  failing: number;
}

// Compare every sample with a nonzero RTAMT sign. A zero sign is a tie at a
// threshold, where RTAMT's robustness cannot tell > from >=.
function compare(label: string, e: Expr, signs: number[], tr: Record<string, Float64Array>, n: number, tally: Tally): void {
  const ours = evaluate(e, tr, n);
  assert.equal(signs.length, n, `${label}: oracle returned ${signs.length} samples, expected ${n}`);
  for (let t = 0; t < n; t++) {
    const s = signs[t]!;
    if (s === 0) {
      tally.ties++;
      continue;
    }
    tally.instants++;
    assert.equal(ours[t] === 1, s > 0, `${label}: instant ${t} is ${ours[t] === 1 ? 'true' : 'false'} here, RTAMT says ${s > 0 ? 'true' : 'false'} (${toRtamt(e)})`);
  }
}

function inBatches<T>(items: T[], fn: (batch: T[]) => void): void {
  for (let i = 0; i < items.length; i += BATCH) fn(items.slice(i, i + BATCH));
}

test(`random formulas agree with RTAMT (${TRACES} formulas)`, (t) => {
  const r = rng(424242);
  const n = 40;
  const jobs = Array.from({ length: TRACES }, (_, i) => ({ id: `f${i}`, e: randomExpr(r, 4), tr: randomTrace(r, n) }));
  const tally: Tally = { instants: 0, ties: 0, passing: 0, failing: 0 };
  inBatches(jobs, (batch) => {
    const signs = runOracle(batch.map((j): OracleCase => ({ id: j.id, formula: toRtamt(j.e), data: traceData(j.tr) })));
    for (const j of batch) compare(j.id, j.e, signs.get(j.id)!, j.tr, n, tally);
  });
  t.diagnostic(`${tally.instants} instants compared, ${tally.ties} ties skipped`);
  assert.ok(tally.instants > TRACES * n * 0.5);
});

function loadRule(rel: string): Rule {
  return lowerSpec(asRuleSpec(JSON.parse(readFileSync(new URL(rel, import.meta.url), 'utf8'))));
}

const RULES: [string, string][] = [
  ['occlusion_alarm', '../../rules/occlusion_alarm.json'],
  ['s04 occlusion_stop', '../../host/eval/translation_check/synthetic/s04.json'],
  ['s09 watchdog_alarm', '../../host/eval/translation_check/synthetic/s09.json'],
];

for (const [name, rel] of RULES) {
  test(`${name}: whole-trace and streaming evaluators agree with RTAMT on ${TRACES} random traces`, (t) => {
    const rule = loadRule(rel);
    const { delay } = analyzeRule(rule);
    const span = Math.max(delay, ...windowEnds(rule.body), 1);
    const n = 3 * span + 10;
    const r = rng(name.length * 7919);
    const tally: Tally = { instants: 0, ties: 0, passing: 0, failing: 0 };
    const jobs = Array.from({ length: TRACES }, (_, i) => ({ id: `${name}#${i}`, tr: ruleTrace(rule, r, n, span) }));
    const formula = toRtamt(rule.body);
    inBatches(jobs, (batch) => {
      const signs = runOracle(batch.map((j): OracleCase => ({ id: j.id, formula, data: traceData(j.tr) })));
      for (const j of batch) {
        compare(j.id, rule.body, signs.get(j.id)!, j.tr, n, tally);
        // The streaming monitor must match on every instant it decides.
        const want = evaluate(rule.body, j.tr, n);
        const m = new OnlineMonitor(rule.body);
        let broken = false;
        for (let k = 0; k < n; k++) {
          const x: Record<string, number> = {};
          for (const s of rule.signals) x[s.name] = j.tr[s.name]![k]!;
          const got = m.step(x);
          if (k < delay) continue;
          assert.equal(got, want[k - delay] === 1, `${j.id}: streaming differs at instant ${k - delay}`);
          if (!got) broken = true;
        }
        if (broken) tally.failing++;
        else tally.passing++;
      }
    });
    t.diagnostic(`${tally.instants} instants compared, ${tally.ties} ties skipped; ${tally.passing} traces pass, ${tally.failing} fail`);
    // Random traces that never break the rule would make this check weak.
    assert.ok(tally.failing > TRACES * 0.05, `only ${tally.failing} of ${TRACES} traces break the rule`);
    assert.ok(tally.passing > TRACES * 0.05, `only ${tally.passing} of ${TRACES} traces satisfy the rule`);
  });
}

function windowEnds(e: Expr): number[] {
  const out: number[] = [];
  const walk = (x: Expr): void => {
    if ('hi' in x && typeof x.hi === 'number') out.push(x.hi);
    for (const c of Object.values(x)) if (c && typeof c === 'object' && 'k' in c) walk(c as Expr);
  };
  walk(e);
  return out;
}
