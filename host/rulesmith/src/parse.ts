// Lexer and recursive-descent parser for the Rulesmith formula language.
// Grammar (docs/design.md section 2), lowest precedence first:
//   formula  := implies
//   implies  := or ('implies' implies)?            right associative
//   or       := and ('or' and)*
//   and      := untilx ('and' untilx)*
//   untilx   := unary ('until' interval unary)?    not chainable
//   unary    := 'not' unary
//             | ('always'|'eventually'|'historically'|'once') interval? unary
//             | primary
//   primary  := '(' formula ')' | ('rise'|'fall') '(' formula ')'
//             | 'true' | 'false' | atom
//   atom     := linexpr cmp linexpr | IDENT
//   linexpr  := ['-'] term (('+'|'-') term)*
//   term     := NUMBER | IDENT | NUMBER '*' IDENT
//   interval := '[' dur ',' dur ']'
//   dur      := NUMBER unit | IDENT        unit: ms s min h
// The parser only builds a surface tree. Names, units and bounds are checked
// in spec.ts (lowerSpec), which turns the tree into the IR.

import type { Cmp } from './ir.ts';

export class FormulaError extends Error {
  readonly at: number;
  constructor(message: string, at: number) {
    super(message);
    this.name = 'FormulaError';
    this.at = at;
  }
}

type TokKind = 'ident' | 'number' | 'sym' | 'eof';
interface Tok {
  kind: TokKind;
  text: string;
  at: number;
}

const SYMBOLS = ['<=', '>=', '<', '>', '(', ')', '[', ']', ',', '+', '-', '*'];

export const KEYWORDS = new Set([
  'always', 'eventually', 'historically', 'once', 'until',
  'not', 'and', 'or', 'implies', 'rise', 'fall', 'true', 'false',
]);

export function lex(src: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
      i++;
      continue;
    }
    const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
    if (id) {
      toks.push({ kind: 'ident', text: id[0], at: i });
      i += id[0].length;
      continue;
    }
    // A number never swallows a following unit letter: "15min" is 15 then min.
    const num = /^(\d+(\.\d+)?|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i));
    if (num) {
      toks.push({ kind: 'number', text: num[0], at: i });
      i += num[0].length;
      continue;
    }
    const sym = SYMBOLS.find((s) => src.startsWith(s, i));
    if (sym) {
      toks.push({ kind: 'sym', text: sym, at: i });
      i += sym.length;
      continue;
    }
    if (src.startsWith('==', i) || src.startsWith('!=', i) || c === '=') {
      throw new FormulaError('exact equality is not allowed; use a range such as "x >= a and x <= b"', i);
    }
    throw new FormulaError(`unexpected character "${c}"`, i);
  }
  toks.push({ kind: 'eof', text: '', at: src.length });
  return toks;
}

// ---- Surface tree -------------------------------------------------------

export type Dur =
  | { kind: 'lit'; value: number; unit: 'ms' | 's' | 'min' | 'h'; at: number }
  | { kind: 'param'; name: string; at: number };

export interface Interval {
  lo: Dur;
  hi: Dur;
  at: number;
}

// One term of a linear expression: coef * name, or a bare constant (name null).
export interface STerm {
  coef: number;
  name: string | null;
  at: number;
}

export type SNode =
  | { k: 'const'; v: boolean; at: number }
  | { k: 'ident'; name: string; at: number }
  | { k: 'cmp'; lhs: STerm[]; op: Cmp; rhs: STerm[]; at: number }
  | { k: 'not'; a: SNode; at: number }
  | { k: 'and' | 'or' | 'implies'; a: SNode; b: SNode; at: number }
  | { k: 'always' | 'eventually' | 'historically' | 'once'; iv: Interval | null; a: SNode; at: number }
  | { k: 'until'; iv: Interval; a: SNode; b: SNode; at: number }
  | { k: 'rise' | 'fall'; a: SNode; at: number };

const UNITS = new Set(['ms', 's', 'min', 'h']);
const CMPS = new Set(['<', '<=', '>', '>=']);

class Parser {
  private toks: Tok[];
  private p = 0;
  constructor(src: string) {
    this.toks = lex(src);
  }

  private peek(): Tok {
    return this.toks[this.p]!;
  }
  private next(): Tok {
    return this.toks[this.p++]!;
  }
  private isSym(s: string): boolean {
    const t = this.peek();
    return t.kind === 'sym' && t.text === s;
  }
  private isKw(s: string): boolean {
    const t = this.peek();
    return t.kind === 'ident' && t.text === s;
  }
  private expectSym(s: string): Tok {
    const t = this.peek();
    if (t.kind !== 'sym' || t.text !== s) throw new FormulaError(`expected "${s}" but found ${describe(t)}`, t.at);
    return this.next();
  }

  parseAll(): SNode {
    const f = this.formula();
    const t = this.peek();
    if (t.kind !== 'eof') throw new FormulaError(`unexpected ${describe(t)} after the end of the formula`, t.at);
    return f;
  }

  private formula(): SNode {
    return this.implies();
  }

  private implies(): SNode {
    const a = this.or();
    if (this.isKw('implies')) {
      const at = this.next().at;
      const b = this.implies();
      return { k: 'implies', a, b, at };
    }
    return a;
  }

  private or(): SNode {
    let a = this.and();
    while (this.isKw('or')) {
      const at = this.next().at;
      a = { k: 'or', a, b: this.and(), at };
    }
    return a;
  }

  private and(): SNode {
    let a = this.untilx();
    while (this.isKw('and')) {
      const at = this.next().at;
      a = { k: 'and', a, b: this.untilx(), at };
    }
    return a;
  }

  private untilx(): SNode {
    const a = this.unary();
    if (this.isKw('until')) {
      const at = this.next().at;
      if (!this.isSym('[')) throw new FormulaError('"until" needs a time window, for example until[0s, 5s]', this.peek().at);
      const iv = this.interval();
      const b = this.unary();
      if (this.isKw('until')) throw new FormulaError('chained "until" is ambiguous; add parentheses', this.peek().at);
      return { k: 'until', iv, a, b, at };
    }
    return a;
  }

  private unary(): SNode {
    const t = this.peek();
    if (t.kind === 'ident' && t.text === 'not') {
      this.next();
      return { k: 'not', a: this.unary(), at: t.at };
    }
    if (t.kind === 'ident' && (t.text === 'always' || t.text === 'eventually' || t.text === 'historically' || t.text === 'once')) {
      this.next();
      const iv = this.isSym('[') ? this.interval() : null;
      return { k: t.text, iv, a: this.unary(), at: t.at };
    }
    return this.primary();
  }

  private primary(): SNode {
    const t = this.peek();
    if (this.isSym('(')) {
      this.next();
      const f = this.formula();
      this.expectSym(')');
      return f;
    }
    if (t.kind === 'ident' && (t.text === 'rise' || t.text === 'fall')) {
      this.next();
      this.expectSym('(');
      const a = this.formula();
      this.expectSym(')');
      return { k: t.text, a, at: t.at };
    }
    if (t.kind === 'ident' && (t.text === 'true' || t.text === 'false')) {
      this.next();
      return { k: 'const', v: t.text === 'true', at: t.at };
    }
    if (t.kind === 'ident' && KEYWORDS.has(t.text)) {
      throw new FormulaError(`"${t.text}" cannot start an expression here`, t.at);
    }
    return this.atom();
  }

  private atom(): SNode {
    const at = this.peek().at;
    const lhs = this.linexpr();
    const t = this.peek();
    if (t.kind === 'sym' && CMPS.has(t.text)) {
      this.next();
      const rhs = this.linexpr();
      const after = this.peek();
      if (after.kind === 'sym' && CMPS.has(after.text)) {
        throw new FormulaError('chained comparisons are not allowed; write "a < x and x < b"', after.at);
      }
      return { k: 'cmp', lhs, op: t.text as Cmp, rhs, at };
    }
    if (lhs.length === 1 && lhs[0]!.name !== null && lhs[0]!.coef === 1) {
      return { k: 'ident', name: lhs[0]!.name, at };
    }
    throw new FormulaError(`expected a comparison such as "<" or ">=" but found ${describe(t)}`, t.at);
  }

  private linexpr(): STerm[] {
    const terms: STerm[] = [];
    let sign = 1;
    if (this.isSym('-')) {
      this.next();
      sign = -1;
    }
    terms.push(this.term(sign));
    while (this.isSym('+') || this.isSym('-')) {
      sign = this.next().text === '-' ? -1 : 1;
      terms.push(this.term(sign));
    }
    return terms;
  }

  private term(sign: number): STerm {
    const t = this.peek();
    if (t.kind === 'number') {
      this.next();
      const v = Number(t.text);
      if (this.isSym('*')) {
        this.next();
        const id = this.peek();
        if (id.kind !== 'ident' || KEYWORDS.has(id.text)) throw new FormulaError(`expected a signal name after "*" but found ${describe(id)}`, id.at);
        this.next();
        return { coef: sign * v, name: id.text, at: t.at };
      }
      return { coef: sign * v, name: null, at: t.at };
    }
    if (t.kind === 'ident' && !KEYWORDS.has(t.text)) {
      this.next();
      if (this.isSym('*')) throw new FormulaError('write the number first, as in "1.1 * rate"', this.peek().at);
      return { coef: sign, name: t.text, at: t.at };
    }
    throw new FormulaError(`expected a signal name or a number but found ${describe(t)}`, t.at);
  }

  private interval(): Interval {
    const at = this.expectSym('[').at;
    const lo = this.dur();
    this.expectSym(',');
    const hi = this.dur();
    this.expectSym(']');
    return { lo, hi, at };
  }

  private dur(): Dur {
    const t = this.peek();
    if (t.kind === 'number') {
      this.next();
      const u = this.peek();
      if (u.kind !== 'ident' || !UNITS.has(u.text)) {
        throw new FormulaError(`the time "${t.text}" needs a unit: ms, s, min or h`, u.at);
      }
      this.next();
      return { kind: 'lit', value: Number(t.text), unit: u.text as 'ms' | 's' | 'min' | 'h', at: t.at };
    }
    if (t.kind === 'ident' && !KEYWORDS.has(t.text)) {
      this.next();
      return { kind: 'param', name: t.text, at: t.at };
    }
    throw new FormulaError(`expected a time such as 500ms or a parameter name but found ${describe(t)}`, t.at);
  }
}

function describe(t: Tok): string {
  if (t.kind === 'eof') return 'the end of the formula';
  return `"${t.text}"`;
}

export function parseFormula(src: string): SNode {
  return new Parser(src).parseAll();
}

const UNIT_US: Record<'ms' | 's' | 'min' | 'h', number> = {
  ms: 1_000,
  s: 1_000_000,
  min: 60_000_000,
  h: 3_600_000_000,
};

// Parse a standalone duration such as "1ms", "15 min" or "1.5s" into microseconds.
export function parseDurationUs(text: string): number {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(ms|s|min|h)\s*$/.exec(text);
  if (!m) throw new FormulaError(`"${text}" is not a time; write it like 500ms, 2s, 15min or 1h`, 0);
  return durToUs(Number(m[1]), m[2] as 'ms' | 's' | 'min' | 'h', 0);
}

export function durToUs(value: number, unit: 'ms' | 's' | 'min' | 'h', at: number): number {
  const us = value * UNIT_US[unit];
  const rounded = Math.round(us);
  if (Math.abs(us - rounded) > 1e-6) throw new FormulaError(`the time ${value}${unit} is finer than one microsecond`, at);
  return rounded;
}
