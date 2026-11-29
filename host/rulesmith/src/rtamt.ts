// Prints the IR as an RTAMT discrete-time STL formula, for the reference
// comparison in tests/ts/differential.test.ts. Time bounds are in samples (the
// oracle feeds time = 0, 1, 2, ...). RTAMT 0.4.10 rejects some unbracketed
// arithmetic, so every subterm is wrapped in parentheses. Yes/no signals are
// fed as 0 or 1 and read as "(x > 0.5)".

import type { Expr, LinTerm } from './ir.ts';

function num(n: number): string {
  if (!Number.isFinite(n)) throw new Error(`cannot print ${n} for RTAMT`);
  return String(n);
}

function product(t: LinTerm, abs: boolean): string {
  const c = abs ? Math.abs(t.coef) : t.coef;
  return c === 1 ? t.sig : `(${num(c)}*${t.sig})`;
}

function linear(terms: LinTerm[]): string {
  const [first, ...rest] = terms;
  if (!first) throw new Error('comparison with no terms');
  let s = first.coef < 0 ? `(0 - ${product(first, true)})` : product(first, false);
  for (const t of rest) s = `(${s} ${t.coef < 0 ? '-' : '+'} ${product(t, true)})`;
  return s;
}

export function toRtamt(e: Expr): string {
  switch (e.k) {
    case 'const':
      return e.v ? '(1 > 0)' : '(0 > 1)';
    case 'bool':
      return `(${e.sig} > 0.5)`;
    case 'cmp':
      return `(${linear(e.terms)} ${e.op} ${num(e.rhs)})`;
    case 'not':
      return `(not ${toRtamt(e.a)})`;
    case 'and':
    case 'or':
    case 'implies':
      return `(${toRtamt(e.a)} ${e.k} ${toRtamt(e.b)})`;
    case 'always':
    case 'eventually':
      return `(${e.k}[${e.lo}:${e.hi}] ${toRtamt(e.a)})`;
    case 'once':
    case 'historically':
      return e.hi === null ? `(${e.k}(${toRtamt(e.a)}))` : `(${e.k}[${e.lo}:${e.hi}] ${toRtamt(e.a)})`;
    case 'until':
      return `(${toRtamt(e.a)} until[${e.lo}:${e.hi}] ${toRtamt(e.b)})`;
    case 'rise':
    case 'fall':
      return `(${e.k}(${toRtamt(e.a)}))`;
  }
}
