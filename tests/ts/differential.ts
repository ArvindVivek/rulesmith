// The checks behind the RTAMT comparison, shared by differential.test.ts (the
// short run in `make test`) and diff_full.ts (the 10,000-trace run in chunks).
//
// Every trace or formula i of a check comes from its own seed, so any range
// [from, to) can run on its own and still give the same cases. Cases are built
// one batch at a time, so memory stays near one batch (about 25 MB for the demo
// rule) however many traces a run covers.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyzeRule } from '../../host/rulesmith/src/analyze.ts';
import { evaluate, type Trace } from '../../host/rulesmith/src/evaluate.ts';
import type { Expr, Rule } from '../../host/rulesmith/src/ir.ts';
import { OnlineMonitor } from '../../host/rulesmith/src/online.ts';
import { toRtamt } from '../../host/rulesmith/src/rtamt.ts';
import { asRuleSpec, lowerSpec } from '../../host/rulesmith/src/spec.ts';
import { rng } from './helpers.ts';
import { randomExpr, randomTrace } from './gen.ts';
import { runOracle, ruleTrace, traceData, type OracleCase } from './oracle.ts';

// Cases per oracle call. 250 traces of the demo rule is a 13 MB batch that
// RTAMT finishes in about 50 s.
export const BATCH = 250;

export interface Tally {
  cases: number;
  instants: number;
  ties: number;
  passing: number;
  failing: number;
}

export function emptyTally(): Tally {
  return { cases: 0, instants: 0, ties: 0, passing: 0, failing: 0 };
}

export function addTally(a: Tally, b: Tally): Tally {
  return {
    cases: a.cases + b.cases,
    instants: a.instants + b.instants,
    ties: a.ties + b.ties,
    passing: a.passing + b.passing,
    failing: a.failing + b.failing,
  };
}

export const RANDOM = 'random formulas';
export const RULES: [string, string][] = [
  ['occlusion_alarm', '../../rules/occlusion_alarm.json'],
  ['s04 occlusion_stop', '../../host/eval/translation_check/synthetic/s04.json'],
  ['s09 watchdog_alarm', '../../host/eval/translation_check/synthetic/s09.json'],
];
export const CHECKS = [RANDOM, ...RULES.map(([name]) => name)];

// One independent generator per case.
export function caseRng(check: string, i: number): () => number {
  let h = 2166136261;
  for (let k = 0; k < check.length; k++) h = Math.imul(h ^ check.charCodeAt(k), 16777619);
  return rng((h ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0);
}

// Compare every sample with a nonzero RTAMT sign. A zero sign is a tie at a
// threshold, where RTAMT's robustness cannot tell > from >=.
function compare(label: string, e: Expr, signs: number[] | undefined, tr: Trace, n: number, tally: Tally): void {
  assert.ok(signs, `${label}: oracle returned no result`);
  const ours = evaluate(e, tr, n);
  assert.equal(signs.length, n, `${label}: oracle returned ${signs.length} samples, expected ${n}`);
  for (let t = 0; t < n; t++) {
    const s: number = signs[t]!;
    if (s === 0) {
      tally.ties++;
      continue;
    }
    tally.instants++;
    assert.equal(ours[t] === 1, s > 0, `${label}: instant ${t} is ${ours[t] === 1 ? 'true' : 'false'} here, RTAMT says ${s > 0 ? 'true' : 'false'} (${toRtamt(e)})`);
  }
}

function loadRule(rel: string): Rule {
  return lowerSpec(asRuleSpec(JSON.parse(readFileSync(new URL(rel, import.meta.url), 'utf8'))));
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

export type Progress = (line: string) => void;

// Runs cases [from, to) of one check. Throws on the first disagreement.
export function runCheck(check: string, from: number, to: number, progress?: Progress): Tally {
  const tally = emptyTally();
  if (check === RANDOM) {
    const n = 40;
    forBatches(check, from, to, progress, (lo, hi) => {
      const jobs = [];
      for (let i = lo; i < hi; i++) {
        const r = caseRng(check, i);
        jobs.push({ id: `f${i}`, e: randomExpr(r, 4), tr: randomTrace(r, n) });
      }
      const signs = runOracle(jobs.map((j): OracleCase => ({ id: j.id, formula: toRtamt(j.e), data: traceData(j.tr) })));
      for (const j of jobs) compare(j.id, j.e, signs.get(j.id), j.tr, n, tally);
      tally.cases += jobs.length;
    });
    return tally;
  }
  const found = RULES.find(([name]) => name === check);
  if (!found) throw new Error(`unknown check "${check}"; known: ${CHECKS.join(', ')}`);
  const rule = loadRule(found[1]);
  const { delay } = analyzeRule(rule);
  const span = Math.max(delay, ...windowEnds(rule.body), 1);
  const n = 3 * span + 10;
  const formula = toRtamt(rule.body);
  forBatches(check, from, to, progress, (lo, hi) => {
    const jobs = [];
    for (let i = lo; i < hi; i++) jobs.push({ id: `${check}#${i}`, tr: ruleTrace(rule, caseRng(check, i), n, span) });
    const signs = runOracle(jobs.map((j): OracleCase => ({ id: j.id, formula, data: traceData(j.tr) })));
    for (const j of jobs) {
      compare(j.id, rule.body, signs.get(j.id), j.tr, n, tally);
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
    tally.cases += jobs.length;
  });
  return tally;
}

function forBatches(check: string, from: number, to: number, progress: Progress | undefined, fn: (lo: number, hi: number) => void): void {
  for (let lo = from; lo < to; lo += BATCH) {
    const hi = Math.min(to, lo + BATCH);
    const t0 = Date.now();
    fn(lo, hi);
    progress?.(`${check}: cases ${lo}..${hi - 1} done in ${((Date.now() - t0) / 1000).toFixed(1)} s, rss ${(process.memoryUsage().rss / 1e6).toFixed(0)} MB`);
  }
}
