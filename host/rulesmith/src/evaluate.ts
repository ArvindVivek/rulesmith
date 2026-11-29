// Offline reference evaluator: the truth of a formula at every instant of a
// finite trace, by direct reading of the definitions. It is deliberately
// simple and is the yardstick the RTAMT comparison and the C monitor are both
// held to.
//
// Windows are clipped to the trace, as RTAMT does: an empty future or past
// window makes "eventually"/"once"/"until" false and "always"/"historically"
// true. The streaming monitor only reports instants whose windows fit inside
// the samples it has seen, and on those instants clipping never applies.

import type { Expr, Rule } from './ir.ts';
import { compare } from './spec.ts';

export type Trace = Record<string, Float64Array>;

export function traceLength(trace: Trace): number {
  let n = -1;
  for (const [name, v] of Object.entries(trace)) {
    if (n === -1) n = v.length;
    else if (v.length !== n) throw new Error(`signal ${name} has ${v.length} samples, expected ${n}`);
  }
  if (n === -1) throw new Error('trace has no signals');
  return n;
}

// 1 where the formula holds, 0 where it does not.
export function evaluate(e: Expr, trace: Trace, n: number = traceLength(trace)): Uint8Array {
  const out = new Uint8Array(n);
  switch (e.k) {
    case 'const':
      out.fill(e.v ? 1 : 0);
      return out;
    case 'bool': {
      const x = signal(trace, e.sig, n);
      for (let t = 0; t < n; t++) out[t] = x[t]! > 0.5 ? 1 : 0;
      return out;
    }
    case 'cmp': {
      const xs = e.terms.map((term) => ({ coef: term.coef, x: signal(trace, term.sig, n) }));
      for (let t = 0; t < n; t++) {
        let sum = 0;
        for (const { coef, x } of xs) sum += coef * x[t]!;
        out[t] = compare(sum, e.op, e.rhs) ? 1 : 0;
      }
      return out;
    }
    case 'not': {
      const a = evaluate(e.a, trace, n);
      for (let t = 0; t < n; t++) out[t] = a[t] ? 0 : 1;
      return out;
    }
    case 'and':
    case 'or':
    case 'implies': {
      const a = evaluate(e.a, trace, n);
      const b = evaluate(e.b, trace, n);
      for (let t = 0; t < n; t++) {
        const x = a[t] === 1;
        const y = b[t] === 1;
        const v = e.k === 'and' ? x && y : e.k === 'or' ? x || y : !x || y;
        out[t] = v ? 1 : 0;
      }
      return out;
    }
    case 'eventually':
    case 'always': {
      // Search for a witness (true for eventually, false for always).
      const want = e.k === 'eventually' ? 1 : 0;
      const next = nextIndex(evaluate(e.a, trace, n), want);
      for (let t = 0; t < n; t++) {
        const lo = t + e.lo;
        const hi = Math.min(t + e.hi, n - 1);
        const found = lo <= hi && next[lo]! <= hi;
        out[t] = (e.k === 'eventually') === found ? 1 : 0;
      }
      return out;
    }
    case 'once':
    case 'historically': {
      const want = e.k === 'once' ? 1 : 0;
      const prev = prevIndex(evaluate(e.a, trace, n), want);
      for (let t = 0; t < n; t++) {
        const hi = t - e.lo;
        const lo = e.hi === null ? 0 : Math.max(0, t - e.hi);
        const found = hi >= lo && prev[hi]! >= lo;
        out[t] = (e.k === 'once') === found ? 1 : 0;
      }
      return out;
    }
    case 'until': {
      // a until[lo,hi] b at t: some s in [t+lo, t+hi] has b(s), and a holds on [t, s).
      const a = evaluate(e.a, trace, n);
      const b = evaluate(e.b, trace, n);
      const aFalse = nextIndex(a, 0);
      const bTrue = nextIndex(b, 1);
      for (let t = 0; t < n; t++) {
        const lo = t + e.lo;
        const hi = Math.min(t + e.hi, n - 1, aFalse[t]!);
        out[t] = lo <= hi && bTrue[lo]! <= hi ? 1 : 0;
      }
      return out;
    }
    case 'rise':
    case 'fall': {
      // Before the first sample, the input counts as false for rise and true for fall.
      const a = evaluate(e.a, trace, n);
      let prev = e.k === 'fall' ? 1 : 0;
      for (let t = 0; t < n; t++) {
        const cur = a[t]!;
        out[t] = e.k === 'rise' ? (cur === 1 && prev === 0 ? 1 : 0) : cur === 0 && prev === 1 ? 1 : 0;
        prev = cur;
      }
      return out;
    }
  }
}

function signal(trace: Trace, name: string, n: number): Float64Array {
  const x = trace[name];
  if (!x) throw new Error(`trace is missing signal ${name}`);
  if (x.length !== n) throw new Error(`signal ${name} has ${x.length} samples, expected ${n}`);
  return x;
}

// next[i] = smallest j >= i with v[j] === want, or v.length if none.
function nextIndex(v: Uint8Array, want: number): Int32Array {
  const n = v.length;
  const next = new Int32Array(n + 1);
  next[n] = n;
  for (let i = n - 1; i >= 0; i--) next[i] = v[i] === want ? i : next[i + 1]!;
  return next;
}

// prev[i] = largest j <= i with v[j] === want, or -1 if none.
function prevIndex(v: Uint8Array, want: number): Int32Array {
  const prev = new Int32Array(v.length);
  let last = -1;
  for (let i = 0; i < v.length; i++) {
    if (v[i] === want) last = i;
    prev[i] = last;
  }
  return prev;
}

export interface RuleVerdict {
  // Instants 0 .. decided-1 have a final answer; later ones need samples past the end.
  decided: number;
  holds: boolean;
  firstViolation: number | null;
  violations: number;
}

// The rule holds on a trace when its body is true at every decided instant.
export function checkRule(rule: Rule, trace: Trace, delay: number): RuleVerdict {
  const n = traceLength(trace);
  const body = evaluate(rule.body, trace, n);
  const decided = Math.max(0, n - delay);
  let firstViolation: number | null = null;
  let violations = 0;
  for (let t = 0; t < decided; t++) {
    if (body[t] === 0) {
      violations++;
      if (firstViolation === null) firstViolation = t;
    }
  }
  return { decided, holds: violations === 0, firstViolation, violations };
}
