// Runs the RTAMT reference oracle (host/oracle/rtamt_oracle.py) on a batch of
// cases and returns the sign of the robustness at every sample.

import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { Expr, Rule } from '../../host/rulesmith/src/ir.ts';
import type { Trace } from '../../host/rulesmith/src/evaluate.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const ORACLE = fileURLToPath(new URL('../../host/oracle/rtamt_oracle.py', import.meta.url));
export const PYTHON = process.env.RULESMITH_PYTHON ?? `${ROOT}.venv/bin/python`;

export interface OracleCase {
  id: string;
  formula: string;
  data: Record<string, number[]>;
}

export function runOracle(cases: OracleCase[]): Map<string, number[]> {
  const res = spawnSync(PYTHON, ['-I', ORACLE], {
    input: JSON.stringify({ cases }),
    encoding: 'utf8',
    maxBuffer: 1 << 30,
  });
  if (res.status !== 0) throw new Error(`oracle failed (${res.status}): ${res.stderr || res.error}`);
  const out = JSON.parse(res.stdout) as { results: { id: string; sign?: number[]; error?: string }[] };
  const m = new Map<string, number[]>();
  for (const r of out.results) {
    if (r.error !== undefined || !r.sign) throw new Error(`oracle could not evaluate ${r.id}: ${r.error}`);
    m.set(r.id, r.sign);
  }
  return m;
}

export function traceData(tr: Trace): Record<string, number[]> {
  const d: Record<string, number[]> = {};
  for (const [k, v] of Object.entries(tr)) d[k] = Array.from(v);
  return d;
}

// Thresholds that appear in a rule, so random traces can sit on and around them.
export function thresholds(e: Expr, out: number[] = []): number[] {
  if (e.k === 'cmp') out.push(e.rhs);
  for (const c of Object.values(e)) if (c && typeof c === 'object' && 'k' in c) thresholds(c as Expr, out);
  return out;
}

// Piecewise-constant random traces for a rule's own signals. Segment lengths
// are drawn up to the rule's longest window so that both passing and failing
// traces are common.
export function ruleTrace(rule: Rule, r: () => number, n: number, maxHold: number): Trace {
  const ths = thresholds(rule.body);
  const tr: Trace = {};
  for (const s of rule.signals) {
    const v = new Float64Array(n);
    let i = 0;
    while (i < n) {
      const hold = 1 + Math.floor(r() * r() * maxHold);
      let val: number;
      if (s.type === 'bool') val = r() < 0.5 ? 0 : 1;
      else {
        const base = ths.length ? ths[Math.floor(r() * ths.length)]! : 0;
        const pick = Math.floor(r() * 4);
        val = pick === 0 ? base : pick === 1 ? base + 1 : pick === 2 ? base - 1 : base + (r() - 0.5) * 20;
      }
      v.fill(val, i, Math.min(n, i + hold));
      i += hold;
    }
    tr[s.name] = v;
  }
  return tr;
}
