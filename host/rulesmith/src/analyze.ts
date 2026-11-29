// Delay and memory analysis for the streaming monitor (docs/design.md section 4).
//
// The monitor reads one sample per tick. A node whose truth at instant tau
// depends on samples up to tau + d can only be decided at tick tau + d; d is
// the node's delay. The rule's verdict at tick t is for instant t - D, where D
// is the delay of the rule body, and it is PENDING while t < D.
//
// Every node keeps a fixed amount of state, computed here from the formula
// alone. The generated C code reserves exactly this much at compile time, so
// the monitor never allocates after start.

import type { Expr, Rule } from './ir.ts';
import { children } from './ir.ts';

// Upper bound on monitor state. A monitor that needs more is almost always a
// rule written at a finer period than its windows need; the error says so.
export const MAX_STATE_BYTES = 1 << 20;

export interface NodeCost {
  kind: Expr['k'];
  delay: number;
  stateBytes: number;
  note: string;
}

export interface Analysis {
  delay: number;
  stateBytes: number;
  nodes: NodeCost[];
}

export class BudgetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BudgetError';
  }
}

const I64 = 8;
// Ring buffers carry a head index and a count.
const RING_HEADER = 8;

export function delayOf(e: Expr): number {
  switch (e.k) {
    case 'const':
    case 'bool':
    case 'cmp':
      return 0;
    case 'not':
    case 'historically':
    case 'once':
    case 'rise':
    case 'fall':
      return delayOf(e.a);
    case 'and':
    case 'or':
    case 'implies':
      return Math.max(delayOf(e.a), delayOf(e.b));
    case 'always':
    case 'eventually':
      return delayOf(e.a) + e.hi;
    case 'until':
      return Math.max(delayOf(e.a), delayOf(e.b)) + e.hi;
  }
}

// A one-byte-per-tick delay line that lines up the faster child of a binary
// node with the slower one.
function alignBytes(da: number, db: number): number {
  const gap = Math.abs(da - db);
  return gap === 0 ? 0 : gap + RING_HEADER;
}

function cost(e: Expr, out: NodeCost[]): void {
  for (const c of children(e)) cost(c, out);
  const delay = delayOf(e);
  let stateBytes = 0;
  let note = '';
  switch (e.k) {
    case 'const':
    case 'bool':
    case 'cmp':
    case 'not':
      note = 'no state';
      break;
    case 'and':
    case 'or':
    case 'implies': {
      stateBytes = alignBytes(delayOf(e.a), delayOf(e.b));
      note = stateBytes === 0 ? 'children already aligned' : `delay line of ${Math.abs(delayOf(e.a) - delayOf(e.b))} ticks`;
      break;
    }
    case 'eventually':
    case 'always':
      // Only the position of the last true (or last false) sample is kept.
      stateBytes = I64;
      note = e.k === 'eventually' ? 'position of the last true sample' : 'position of the last false sample';
      break;
    case 'until': {
      // Qa holds positions where the left side was false, Qb positions where
      // the right side was true, each limited to the window that still matters.
      const qa = e.hi + 1;
      const qb = e.hi - e.lo + 1;
      stateBytes = alignBytes(delayOf(e.a), delayOf(e.b)) + (qa + qb) * I64 + 2 * RING_HEADER;
      note = `two position queues of ${qa} and ${qb} entries`;
      break;
    }
    case 'once':
    case 'historically':
      if (e.hi === null) {
        stateBytes = 1;
        note = 'one sticky bit';
      } else {
        stateBytes = (e.lo === 0 ? 0 : e.lo + RING_HEADER) + I64;
        note = e.lo === 0 ? 'position of the last matching sample' : `delay line of ${e.lo} ticks and one position`;
      }
      break;
    case 'rise':
    case 'fall':
      stateBytes = 1;
      note = 'previous value';
      break;
  }
  out.push({ kind: e.k, delay, stateBytes, note });
}

export function analyzeExpr(e: Expr): Analysis {
  const nodes: NodeCost[] = [];
  cost(e, nodes);
  const stateBytes = nodes.reduce((s, n) => s + n.stateBytes, 0);
  return { delay: delayOf(e), stateBytes, nodes };
}

export function analyzeRule(rule: Rule): Analysis {
  const a = analyzeExpr(rule.body);
  if (a.stateBytes > MAX_STATE_BYTES) {
    const worst = a.nodes.reduce((m, n) => (n.stateBytes > m.stateBytes ? n : m));
    throw new BudgetError(
      `this rule needs ${a.stateBytes} bytes of monitor memory, more than the ${MAX_STATE_BYTES}-byte limit. ` +
        `Most of it is "${worst.kind}" (${worst.note}). Try a longer period, such as 10ms or 100ms.`,
    );
  }
  return a;
}
