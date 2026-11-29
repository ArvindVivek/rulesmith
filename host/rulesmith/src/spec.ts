// The rule file: what the translation step produces and what a person approves.
// It is plain JSON so it can be diffed, reviewed and stored next to the
// generated monitor. lowerSpec() checks it and turns it into the IR.

import type { Cmp, Expr, LinTerm, Param, Rule, Signal } from './ir.ts';
import { durToUs, FormulaError, KEYWORDS, parseDurationUs, parseFormula } from './parse.ts';
import type { Dur, Interval, SNode, STerm } from './parse.ts';

export interface SignalSpec {
  name: string;
  type: 'bool' | 'real';
  unit: string;
  description: string;
}

export interface ParamSpec {
  name: string;
  // A time such as "2s", or a plain number such as "1.1".
  value: string;
  source: 'stated' | 'assumed';
  note: string;
}

export interface StepSpec {
  at: string;
  set: { signal: string; value: number }[];
}

export interface TimelineSpec {
  id: string;
  expect: 'pass' | 'fail';
  // True when the timeline sits right at an edge of the rule (one tick early or late).
  boundary: boolean;
  note: string;
  length: string;
  steps: StepSpec[];
}

export interface RuleSpec {
  name: string;
  period: string;
  signals: SignalSpec[];
  params: ParamSpec[];
  formula: string;
  assumptions: string[];
  timelines: TimelineSpec[];
}

export class SpecError extends Error {
  readonly field: string;
  readonly at: number | null;
  constructor(field: string, message: string, at: number | null = null) {
    super(`${field}: ${message}`);
    this.name = 'SpecError';
    this.field = field;
    this.at = at;
  }
}

// Shortest period a monitor may use. QNX 8.0 timers are tick-based with a 1 ms
// default tick; finer periods need high-resolution timers and are not worth
// the risk for rules written in seconds and minutes.
export const MIN_PERIOD_US = 1_000;
// Longest window allowed, in ticks. Keeps every tick index well inside int64
// arithmetic and every queue length inside uint32.
export const MAX_WINDOW_TICKS = 1 << 30;

const NAME_RE = /^[a-z][a-z0-9_]{0,31}$/;

export function lowerSpec(spec: RuleSpec): Rule {
  if (!NAME_RE.test(spec.name)) throw new SpecError('name', `"${spec.name}" must be lower_snake_case, at most 32 characters`);
  const period_us = parseDurationUs(spec.period);
  if (period_us < MIN_PERIOD_US) throw new SpecError('period', `the period must be at least 1ms (got ${spec.period})`);

  const names = new Set<string>();
  const signals: Signal[] = [];
  for (const s of spec.signals) {
    if (!/^[a-z][a-z0-9_]{0,31}$/.test(s.name)) throw new SpecError('signals', `"${s.name}" must be lower_snake_case`);
    if (KEYWORDS.has(s.name)) throw new SpecError('signals', `"${s.name}" is a reserved word`);
    if (names.has(s.name)) throw new SpecError('signals', `"${s.name}" is declared twice`);
    if (s.type !== 'bool' && s.type !== 'real') throw new SpecError('signals', `"${s.name}" has type "${String(s.type)}"; use bool or real`);
    names.add(s.name);
    signals.push({ name: s.name, type: s.type, unit: s.unit, description: s.description });
  }
  if (signals.length === 0) throw new SpecError('signals', 'a rule needs at least one signal');
  if (signals.length > 32) throw new SpecError('signals', 'a rule may use at most 32 signals');

  const params: Param[] = [];
  for (const p of spec.params) {
    if (!/^[a-z][a-z0-9_]{0,31}$/.test(p.name)) throw new SpecError('params', `"${p.name}" must be lower_snake_case`);
    if (KEYWORDS.has(p.name) || names.has(p.name)) throw new SpecError('params', `"${p.name}" clashes with another name`);
    names.add(p.name);
    const v = p.value.trim();
    if (/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(v)) {
      params.push({ name: p.name, kind: 'number', value: Number(v), text: v, source: p.source });
    } else {
      const us = parseDurationUs(v);
      params.push({ name: p.name, kind: 'duration', value: toTicks(us, period_us, `param ${p.name}`, null), text: v, source: p.source });
    }
  }

  let tree: SNode;
  try {
    tree = parseFormula(spec.formula);
  } catch (e) {
    if (e instanceof FormulaError) throw new SpecError('formula', e.message, e.at);
    throw e;
  }
  if (tree.k !== 'always' || tree.iv !== null) {
    throw new SpecError('formula', 'the formula must start with "always (" and the rest of the rule inside it', 0);
  }
  const ctx: Ctx = { period_us, signals: new Map(signals.map((s) => [s.name, s])), params: new Map(params.map((p) => [p.name, p])) };
  const body = lowerNode(tree.a, ctx);
  return { name: spec.name, period_us, signals, params, body, text: spec.formula };
}

interface Ctx {
  period_us: number;
  signals: Map<string, Signal>;
  params: Map<string, Param>;
}

function toTicks(us: number, period_us: number, what: string, at: number | null): number {
  if (us % period_us !== 0) {
    throw new SpecError('formula', `${what} is not a whole number of periods (${us / 1000}ms with a ${period_us / 1000}ms period)`, at);
  }
  const ticks = us / period_us;
  if (ticks > MAX_WINDOW_TICKS) throw new SpecError('formula', `${what} is too long`, at);
  return ticks;
}

function durTicks(d: Dur, ctx: Ctx): number {
  if (d.kind === 'lit') {
    let us: number;
    try {
      us = durToUs(d.value, d.unit, d.at);
    } catch (e) {
      if (e instanceof FormulaError) throw new SpecError('formula', e.message, e.at);
      throw e;
    }
    return toTicks(us, ctx.period_us, `the time ${d.value}${d.unit}`, d.at);
  }
  const p = ctx.params.get(d.name);
  if (!p) throw new SpecError('formula', `"${d.name}" is not a declared parameter`, d.at);
  if (p.kind !== 'duration') throw new SpecError('formula', `"${d.name}" is a number, not a time`, d.at);
  return p.value;
}

function interval(iv: Interval, ctx: Ctx): { lo: number; hi: number } {
  const lo = durTicks(iv.lo, ctx);
  const hi = durTicks(iv.hi, ctx);
  if (lo > hi) throw new SpecError('formula', 'the window start is after its end', iv.at);
  return { lo, hi };
}

function lowerNode(n: SNode, ctx: Ctx): Expr {
  switch (n.k) {
    case 'const':
      return { k: 'const', v: n.v };
    case 'ident': {
      const s = ctx.signals.get(n.name);
      if (s?.type === 'bool') return { k: 'bool', sig: n.name };
      if (s?.type === 'real') throw new SpecError('formula', `"${n.name}" is a number signal; compare it, as in "${n.name} > 0"`, n.at);
      if (ctx.params.has(n.name)) throw new SpecError('formula', `"${n.name}" is a parameter, not a signal`, n.at);
      throw new SpecError('formula', `"${n.name}" is not a declared signal`, n.at);
    }
    case 'cmp':
      return lowerCmp(n.lhs, n.op, n.rhs, ctx);
    case 'not':
      return { k: 'not', a: lowerNode(n.a, ctx) };
    case 'and':
    case 'or':
    case 'implies':
      return { k: n.k, a: lowerNode(n.a, ctx), b: lowerNode(n.b, ctx) };
    case 'always':
    case 'eventually': {
      if (n.iv === null) {
        throw new SpecError('formula', `"${n.k}" inside the rule needs a time window, as in ${n.k}[0s, 5s]`, n.at);
      }
      const { lo, hi } = interval(n.iv, ctx);
      return { k: n.k, lo, hi, a: lowerNode(n.a, ctx) };
    }
    case 'historically':
    case 'once': {
      if (n.iv === null) return { k: n.k, lo: 0, hi: null, a: lowerNode(n.a, ctx) };
      const { lo, hi } = interval(n.iv, ctx);
      return { k: n.k, lo, hi, a: lowerNode(n.a, ctx) };
    }
    case 'until': {
      const { lo, hi } = interval(n.iv, ctx);
      return { k: 'until', lo, hi, a: lowerNode(n.a, ctx), b: lowerNode(n.b, ctx) };
    }
    case 'rise':
    case 'fall':
      return { k: n.k, a: lowerNode(n.a, ctx) };
  }
}

// Move every term to the left: sum(coef*sig) op rhs.
function lowerCmp(lhs: STerm[], op: Cmp, rhs: STerm[], ctx: Ctx): Expr {
  const coefs = new Map<string, number>();
  let constant = 0;
  const add = (t: STerm, sign: number): void => {
    if (t.name === null) {
      constant += sign * t.coef;
      return;
    }
    const s = ctx.signals.get(t.name);
    const p = ctx.params.get(t.name);
    if (s?.type === 'real') {
      coefs.set(t.name, (coefs.get(t.name) ?? 0) + sign * t.coef);
    } else if (s?.type === 'bool') {
      throw new SpecError('formula', `"${t.name}" is a yes/no signal and cannot be used in arithmetic`, t.at);
    } else if (p?.kind === 'number') {
      constant += sign * t.coef * p.value;
    } else if (p?.kind === 'duration') {
      throw new SpecError('formula', `"${t.name}" is a time and cannot be compared with a signal`, t.at);
    } else {
      throw new SpecError('formula', `"${t.name}" is not a declared signal or parameter`, t.at);
    }
  };
  for (const t of lhs) add(t, 1);
  for (const t of rhs) add(t, -1);
  const terms: LinTerm[] = [];
  for (const [sig, coef] of coefs) if (coef !== 0) terms.push({ sig, coef });
  const r = -constant;
  if (terms.length === 0) return { k: 'const', v: compare(0, op, r) };
  return { k: 'cmp', terms, op, rhs: r };
}

export function compare(x: number, op: Cmp, r: number): boolean {
  switch (op) {
    case '<':
      return x < r;
    case '<=':
      return x <= r;
    case '>':
      return x > r;
    case '>=':
      return x >= r;
  }
}

// JSON Schema for the rule file. Used for structured output in live AI calls,
// so every object closes its properties and lists every field as required.
export const RULE_SPEC_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'period', 'signals', 'params', 'formula', 'assumptions', 'timelines'],
  properties: {
    name: { type: 'string' },
    period: { type: 'string' },
    signals: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'type', 'unit', 'description'],
        properties: {
          name: { type: 'string' },
          type: { type: 'string', enum: ['bool', 'real'] },
          unit: { type: 'string' },
          description: { type: 'string' },
        },
      },
    },
    params: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'value', 'source', 'note'],
        properties: {
          name: { type: 'string' },
          value: { type: 'string' },
          source: { type: 'string', enum: ['stated', 'assumed'] },
          note: { type: 'string' },
        },
      },
    },
    formula: { type: 'string' },
    assumptions: { type: 'array', items: { type: 'string' } },
    timelines: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'expect', 'boundary', 'note', 'length', 'steps'],
        properties: {
          id: { type: 'string' },
          expect: { type: 'string', enum: ['pass', 'fail'] },
          boundary: { type: 'boolean' },
          note: { type: 'string' },
          length: { type: 'string' },
          steps: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['at', 'set'],
              properties: {
                at: { type: 'string' },
                set: {
                  type: 'array',
                  items: {
                    type: 'object',
                    additionalProperties: false,
                    required: ['signal', 'value'],
                    properties: { signal: { type: 'string' }, value: { type: 'number' } },
                  },
                },
              },
            },
          },
        },
      },
    },
  },
} as const;

// Shape check for JSON that came from outside (a model reply or a file).
export function asRuleSpec(x: unknown): RuleSpec {
  const o = obj(x, 'rule');
  const spec: RuleSpec = {
    name: str(o.name, 'name'),
    period: str(o.period, 'period'),
    signals: arr(o.signals, 'signals').map((s, i) => {
      const so = obj(s, `signals[${i}]`);
      return { name: str(so.name, 'signals'), type: str(so.type, 'signals') as 'bool' | 'real', unit: str(so.unit ?? '', 'signals'), description: str(so.description ?? '', 'signals') };
    }),
    params: arr(o.params ?? [], 'params').map((p, i) => {
      const po = obj(p, `params[${i}]`);
      const source = str(po.source ?? 'assumed', 'params');
      if (source !== 'stated' && source !== 'assumed') throw new SpecError('params', `source must be stated or assumed`);
      return { name: str(po.name, 'params'), value: String(po.value), source, note: str(po.note ?? '', 'params') };
    }),
    formula: str(o.formula, 'formula'),
    assumptions: arr(o.assumptions ?? [], 'assumptions').map((a) => str(a, 'assumptions')),
    timelines: arr(o.timelines ?? [], 'timelines').map((t, i) => {
      const to = obj(t, `timelines[${i}]`);
      const expect = str(to.expect, 'timelines');
      if (expect !== 'pass' && expect !== 'fail') throw new SpecError('timelines', `expect must be pass or fail`);
      return {
        id: str(to.id, 'timelines'),
        expect,
        boundary: to.boundary === true,
        note: str(to.note ?? '', 'timelines'),
        length: str(to.length, 'timelines'),
        steps: arr(to.steps, 'timelines').map((st, j) => {
          const sto = obj(st, `timelines[${i}].steps[${j}]`);
          return {
            at: str(sto.at, 'timelines'),
            set: arr(sto.set, 'timelines').map((kv) => {
              const kvo = obj(kv, 'timelines');
              const value = kvo.value;
              if (typeof value !== 'number' || !Number.isFinite(value)) throw new SpecError('timelines', 'every value must be a finite number');
              return { signal: str(kvo.signal, 'timelines'), value };
            }),
          };
        }),
      };
    }),
  };
  return spec;
}

function obj(x: unknown, field: string): Record<string, unknown> {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) throw new SpecError(field, 'expected an object');
  return x as Record<string, unknown>;
}
function arr(x: unknown, field: string): unknown[] {
  if (!Array.isArray(x)) throw new SpecError(field, 'expected a list');
  return x;
}
function str(x: unknown, field: string): string {
  if (typeof x !== 'string') throw new SpecError(field, 'expected text');
  return x;
}
