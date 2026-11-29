// Random formulas and traces for the property tests and the RTAMT comparison.

import type { Expr } from '../../host/rulesmith/src/ir.ts';
import type { Trace } from '../../host/rulesmith/src/evaluate.ts';

export const GEN_SIGNALS = ['x', 'y', 'q'] as const; // x, y real; q yes/no

export function randomExpr(r: () => number, depth: number, maxWin = 6): Expr {
  const int = (n: number) => Math.floor(r() * n);
  const win = () => {
    const lo = int(maxWin);
    return { lo, hi: lo + int(maxWin) };
  };
  if (depth <= 0 || r() < 0.2) {
    const pick = int(3);
    if (pick === 0) return { k: 'bool', sig: 'q' };
    const op = (['<', '<=', '>', '>='] as const)[int(4)]!;
    if (pick === 1) return { k: 'cmp', terms: [{ sig: GEN_SIGNALS[int(2)]!, coef: 1 }], op, rhs: int(5) - 2 };
    return { k: 'cmp', terms: [{ sig: 'x', coef: 1 }, { sig: 'y', coef: -2 }], op, rhs: int(3) - 1 };
  }
  const d = depth - 1;
  switch (int(11)) {
    case 0:
      return { k: 'not', a: randomExpr(r, d, maxWin) };
    case 1:
      return { k: 'and', a: randomExpr(r, d, maxWin), b: randomExpr(r, d, maxWin) };
    case 2:
      return { k: 'or', a: randomExpr(r, d, maxWin), b: randomExpr(r, d, maxWin) };
    case 3:
      return { k: 'implies', a: randomExpr(r, d, maxWin), b: randomExpr(r, d, maxWin) };
    case 4:
      return { k: 'always', ...win(), a: randomExpr(r, d, maxWin) };
    case 5:
      return { k: 'eventually', ...win(), a: randomExpr(r, d, maxWin) };
    case 6: {
      const w = r() < 0.3 ? { lo: 0, hi: null } : win();
      return { k: 'once', ...w, a: randomExpr(r, d, maxWin) };
    }
    case 7: {
      const w = r() < 0.3 ? { lo: 0, hi: null } : win();
      return { k: 'historically', ...w, a: randomExpr(r, d, maxWin) };
    }
    case 8:
      return { k: 'until', ...win(), a: randomExpr(r, d, maxWin), b: randomExpr(r, d, maxWin) };
    case 9:
      return { k: 'rise', a: randomExpr(r, d, maxWin) };
    default:
      return { k: 'fall', a: randomExpr(r, d, maxWin) };
  }
}

// Small integers keep many comparisons exactly at their threshold, which is
// where off-by-one and strict/non-strict mistakes show up.
export function randomTrace(r: () => number, n: number): Trace {
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const q = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    x[i] = Math.floor(r() * 5) - 2;
    y[i] = Math.floor(r() * 3) - 1;
    q[i] = r() < 0.5 ? 0 : 1;
  }
  return { x, y, q };
}
