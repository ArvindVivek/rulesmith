// Mutation check: are the approved timelines sharp enough to pin the formula
// down? Each mutant is the formula with one small, plausible mistake (a window
// one tick longer, ">" instead of ">=", "or" instead of "and"...). A mutant is
// caught when some approved timeline gets a different verdict under it. A
// mutant nobody catches is a misreading the examples would not have revealed,
// so the tool asks for another timeline that tells the two apart.

import type { Expr, Rule } from './ir.ts';
import { analyzeExpr } from './analyze.ts';
import { checkRule } from './evaluate.ts';
import type { Trace } from './evaluate.ts';
import type { TimelineSpec } from './spec.ts';
import { timelineTrace } from './timeline.ts';

export interface Mutant {
  description: string;
  body: Expr;
}

type Rewrite = (e: Expr) => { description: string; e: Expr }[];

const FLIP: Record<string, '<' | '<=' | '>' | '>='> = { '<': '<=', '<=': '<', '>': '>=', '>=': '>' };
const REVERSE: Record<string, '<' | '<=' | '>' | '>='> = { '<': '>', '<=': '>=', '>': '<', '>=': '<=' };

const local: Rewrite = (e) => {
  const out: { description: string; e: Expr }[] = [];
  switch (e.k) {
    case 'cmp': {
      out.push({ description: `"${e.op}" becomes "${FLIP[e.op]}"`, e: { ...e, op: FLIP[e.op]! } });
      out.push({ description: `"${e.op}" becomes "${REVERSE[e.op]}"`, e: { ...e, op: REVERSE[e.op]! } });
      const step = e.rhs === 0 ? 1 : Math.abs(e.rhs) * 0.1;
      out.push({ description: `threshold ${e.rhs} raised by 10%`, e: { ...e, rhs: e.rhs + step } });
      out.push({ description: `threshold ${e.rhs} lowered by 10%`, e: { ...e, rhs: e.rhs - step } });
      break;
    }
    case 'not':
      out.push({ description: 'a "not" is dropped', e: e.a });
      break;
    case 'and':
      out.push({ description: '"and" becomes "or"', e: { ...e, k: 'or' } });
      break;
    case 'or':
      out.push({ description: '"or" becomes "and"', e: { ...e, k: 'and' } });
      break;
    case 'implies':
      out.push({ description: '"implies" becomes "and"', e: { ...e, k: 'and' } });
      out.push({ description: 'the two sides of "implies" swap', e: { ...e, a: e.b, b: e.a } });
      break;
    case 'always':
    case 'eventually': {
      const other = e.k === 'always' ? 'eventually' : 'always';
      out.push({ description: `"${e.k}" becomes "${other}"`, e: { ...e, k: other } });
      out.push({ description: `"${e.k}" is dropped`, e: e.a });
      out.push(...windows(e.k, e.lo, e.hi).map((w) => ({ description: w.description, e: { ...e, lo: w.lo, hi: w.hi } })));
      break;
    }
    case 'once':
    case 'historically': {
      const other = e.k === 'once' ? 'historically' : 'once';
      out.push({ description: `"${e.k}" becomes "${other}"`, e: { ...e, k: other } });
      out.push({ description: `"${e.k}" is dropped`, e: e.a });
      if (e.hi !== null) out.push(...windows(e.k, e.lo, e.hi).map((w) => ({ description: w.description, e: { ...e, lo: w.lo, hi: w.hi } })));
      break;
    }
    case 'until':
      out.push(...windows('until', e.lo, e.hi).map((w) => ({ description: w.description, e: { ...e, lo: w.lo, hi: w.hi } })));
      out.push({ description: '"until" keeps only its right side, inside "eventually"', e: { k: 'eventually', lo: e.lo, hi: e.hi, a: e.b } });
      break;
    case 'rise':
    case 'fall': {
      const other = e.k === 'rise' ? 'fall' : 'rise';
      out.push({ description: `"${e.k}" becomes "${other}"`, e: { ...e, k: other } });
      out.push({ description: `"${e.k}" is dropped`, e: e.a });
      break;
    }
    case 'const':
    case 'bool':
      break;
  }
  return out;
};

function windows(kind: string, lo: number, hi: number): { description: string; lo: number; hi: number }[] {
  const out: { description: string; lo: number; hi: number }[] = [];
  out.push({ description: `the "${kind}" window ends one tick later`, lo, hi: hi + 1 });
  if (hi - 1 >= lo) out.push({ description: `the "${kind}" window ends one tick earlier`, lo, hi: hi - 1 });
  if (lo > 0) out.push({ description: `the "${kind}" window starts one tick earlier`, lo: lo - 1, hi });
  if (lo + 1 <= hi) out.push({ description: `the "${kind}" window starts one tick later`, lo: lo + 1, hi });
  out.push({ description: `the "${kind}" window is twice as long`, lo, hi: lo + 2 * (hi - lo) + 1 });
  if (hi - lo >= 2) out.push({ description: `the "${kind}" window is half as long`, lo, hi: lo + Math.floor((hi - lo) / 2) });
  return out;
}

// Every expression obtained by applying one rewrite at one place in e.
function mutateAt(e: Expr): { description: string; e: Expr }[] {
  const out = local(e);
  const wrap = (sub: { description: string; e: Expr }[], rebuild: (x: Expr) => Expr) =>
    sub.map((m) => ({ description: m.description, e: rebuild(m.e) }));
  switch (e.k) {
    case 'not':
    case 'always':
    case 'eventually':
    case 'once':
    case 'historically':
    case 'rise':
    case 'fall':
      out.push(...wrap(mutateAt(e.a), (a) => ({ ...e, a })));
      break;
    case 'and':
    case 'or':
    case 'implies':
    case 'until':
      out.push(...wrap(mutateAt(e.a), (a) => ({ ...e, a })));
      out.push(...wrap(mutateAt(e.b), (b) => ({ ...e, b })));
      break;
    case 'const':
    case 'bool':
    case 'cmp':
      break;
  }
  return out;
}

export function mutants(rule: Rule): Mutant[] {
  return mutateAt(rule.body).map((m) => ({ description: m.description, body: m.e }));
}

export interface MutationReport {
  total: number;
  caught: number;
  survivors: string[];
}

export function mutationCheck(rule: Rule, timelines: TimelineSpec[]): MutationReport {
  const traces: { tl: TimelineSpec; trace: Trace }[] = timelines.map((tl) => ({ tl, trace: timelineTrace(rule, tl) }));
  const all = mutants(rule);
  const survivors: string[] = [];
  for (const m of all) {
    const mr: Rule = { ...rule, body: m.body };
    const delay = analyzeExpr(m.body).delay;
    const caught = traces.some(({ tl, trace }) => (checkRule(mr, trace, delay).holds ? 'pass' : 'fail') !== tl.expect);
    if (!caught) survivors.push(m.description);
  }
  return { total: all.length, caught: all.length - survivors.length, survivors };
}
