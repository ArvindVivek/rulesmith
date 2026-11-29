// Runs the RTAMT reference oracle (host/oracle/rtamt_oracle.py) on a batch of
// cases and returns the sign of the robustness at every sample.

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

// Longest one oracle call may take. A 250-trace batch of the demo rule takes
// about 50 s, so 5 minutes leaves room for a busy machine but still turns a
// stall into a failure instead of an hours-long hang.
export const ORACLE_TIMEOUT_MS = Number(process.env.RULESMITH_ORACLE_TIMEOUT_S ?? 300) * 1000;

// The batch goes through files, not a stdin pipe. A pipe-fed run of 10,000
// traces stalled for hours with the oracle stuck reading stdin.
export function runOracle(cases: OracleCase[]): Map<string, number[]> {
  const dir = mkdtempSync(join(tmpdir(), 'rulesmith-oracle-'));
  try {
    const src = join(dir, 'in.json');
    const dst = join(dir, 'out.json');
    writeFileSync(src, JSON.stringify({ cases }));
    const res = spawnSync(PYTHON, ['-I', ORACLE, src, dst], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: ORACLE_TIMEOUT_MS,
      killSignal: 'SIGKILL',
    });
    if (res.error && (res.error as NodeJS.ErrnoException).code === 'ETIMEDOUT') {
      throw new Error(`oracle timed out after ${ORACLE_TIMEOUT_MS / 1000} s on ${cases.length} cases (RULESMITH_ORACLE_TIMEOUT_S raises the limit)`);
    }
    if (res.status !== 0) throw new Error(`oracle failed (${res.status ?? res.signal}): ${res.stderr || res.error}`);
    return parseResults(readFileSync(dst, 'utf8'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function parseResults(text: string): Map<string, number[]> {
  const out = JSON.parse(text) as { results: { id: string; sign?: number[]; error?: string }[] };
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
