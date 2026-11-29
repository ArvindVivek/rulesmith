// The frozen intermediate form of a rule. Everything downstream (reference
// evaluator, RTAMT emitter, C code generator, mutation) reads only this.
// Time is in whole ticks of the rule period. See docs/design.md section 3.

export type Cmp = '<' | '<=' | '>' | '>=';

export interface LinTerm {
  coef: number;
  sig: string;
}

export type Expr =
  | { k: 'const'; v: boolean }
  | { k: 'bool'; sig: string }
  // sum(coef * sig) op rhs
  | { k: 'cmp'; terms: LinTerm[]; op: Cmp; rhs: number }
  | { k: 'not'; a: Expr }
  | { k: 'and' | 'or' | 'implies'; a: Expr; b: Expr }
  // Future operators: window [t+lo, t+hi], always bounded.
  | { k: 'always' | 'eventually'; lo: number; hi: number; a: Expr }
  // Past operators: window [t-hi, t-lo]; hi null means "since the start" (lo is then 0).
  | { k: 'historically' | 'once'; lo: number; hi: number | null; a: Expr }
  | { k: 'until'; lo: number; hi: number; a: Expr; b: Expr }
  | { k: 'rise' | 'fall'; a: Expr };

export type SignalType = 'bool' | 'real';

export interface Signal {
  name: string;
  type: SignalType;
  unit: string;
  description: string;
}

export interface Param {
  name: string;
  // A duration param stores ticks; a number param stores its value.
  kind: 'duration' | 'number';
  value: number;
  text: string;
  source: 'stated' | 'assumed';
}

export interface Rule {
  name: string;
  period_us: number;
  signals: Signal[];
  params: Param[];
  // The body of the implicit top-level "always": the rule holds when body is
  // true at every decided instant.
  body: Expr;
  // The formula as written, for logs and the README of a generated monitor.
  text: string;
}

export function children(e: Expr): Expr[] {
  switch (e.k) {
    case 'const':
    case 'bool':
    case 'cmp':
      return [];
    case 'not':
    case 'always':
    case 'eventually':
    case 'historically':
    case 'once':
    case 'rise':
    case 'fall':
      return [e.a];
    case 'and':
    case 'or':
    case 'implies':
    case 'until':
      return [e.a, e.b];
  }
}

export function signalsUsed(e: Expr, out: Set<string> = new Set()): Set<string> {
  if (e.k === 'bool') out.add(e.sig);
  if (e.k === 'cmp') for (const t of e.terms) out.add(t.sig);
  for (const c of children(e)) signalsUsed(c, out);
  return out;
}

export function size(e: Expr): number {
  let n = 1;
  for (const c of children(e)) n += size(c);
  return n;
}
