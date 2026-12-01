// C code generator (docs/design.md section 7). It turns one rule into
// rs_<name>.c, which exports `const rs_monitor_desc_t rs_rule_<name>`, and a
// list of rules into rs_rules.c, the table rulesmithd serves. No AI.
//
// The output is a transcription of the streaming monitor in online.ts, node
// for node: the same pops before pushes, the same positions, the same sums in
// the same order. Nodes are numbered in post-order; each becomes a few fixed
// fields in one struct and a fixed block of statements in step(). There is no
// recursion, no function pointer, no loop over the formula and no heap; the
// only loops are queue pops, bounded by the window. Every node's output
// exists from tick delay(node) on, so warm-up checks are compile-time
// constants.

import { analyzeRule, delayOf } from './analyze.ts';
import type { Expr, Rule } from './ir.ts';

export interface EmittedFile {
  name: string;
  text: string;
}

// A ring of `cap` entries with a head index and a count (8 bytes of header,
// as analyze.ts counts it).
interface Ring {
  f: string; // field prefix
  cap: number;
}

class RuleEmitter {
  private f64: string[] = ['int64_t tick; /* ticks consumed so far */'];
  private f32: string[] = [];
  private f8: string[] = [];
  private initLines: string[] = [];
  private code: string[] = [];
  private next = 0;
  private readonly sig: Map<string, number>;

  constructor(rule: Rule) {
    this.sig = new Map(rule.signals.map((s, i) => [s.name, i]));
  }

  // Emits the node and its children; returns the C variable that holds its
  // value at the current tick (meaningful from tick delayOf(e) on).
  node(e: Expr): string {
    switch (e.k) {
      case 'const':
        return this.leaf(e, e.v ? 'true' : 'false');
      case 'bool':
        return this.leaf(e, `x[${this.index(e.sig)}] > 0.5`);
      case 'cmp': {
        // Summed left to right from 0, one product per statement, exactly as
        // the TypeScript evaluators do, so the result matches bit for bit.
        const id = this.next++;
        this.code.push(`double s${id} = 0.0;`);
        for (const t of e.terms) this.code.push(`s${id} = s${id} + ${num(t.coef)} * x[${this.index(t.sig)}];`);
        this.code.push(`const bool v${id} = s${id} ${e.op} ${num(e.rhs)};`);
        return `v${id}`;
      }
      case 'not': {
        const a = this.node(e.a);
        const id = this.next++;
        this.code.push(`const bool v${id} = !${a};`);
        return `v${id}`;
      }
      case 'and':
      case 'or':
      case 'implies': {
        const [va, vb] = this.align(e.a, e.b);
        const id = this.next++;
        const expr = e.k === 'and' ? `${va} && ${vb}` : e.k === 'or' ? `${va} || ${vb}` : `!${va} || ${vb}`;
        this.code.push(`const bool v${id} = ${expr}; /* ${e.k} */`);
        return `v${id}`;
      }
      case 'eventually':
      case 'always': {
        // When the child's value for position s arrives, answer for s - hi,
        // whose window [s - hi + lo, s] has now been fully seen. Only the
        // last witness position is kept (true for eventually, false for always).
        const a = this.node(e.a);
        const da = delayOf(e.a);
        const id = this.next++;
        const p = `st->n${id}_`;
        this.f64.push(`int64_t n${id}_last; /* ${e.k}[${e.lo},${e.hi}]: last ${e.k === 'eventually' ? 'true' : 'false'} position */`);
        this.initLines.push(`${p}last = INT64_MIN;`);
        const witness = e.k === 'eventually' ? a : `!${a}`;
        this.code.push(
          `bool v${id} = false; /* ${e.k}[${e.lo},${e.hi}] */`,
          `if (t >= ${int(da)}) {`,
          `    const int64_t s = t - ${int(da)};`,
          `    if (${witness}) ${p}last = s;`,
          `    v${id} = ${e.k === 'eventually' ? '' : '!'}(${p}last >= s - ${int(e.hi - e.lo)});`,
          `}`,
        );
        return `v${id}`;
      }
      case 'once':
      case 'historically': {
        const a = this.node(e.a);
        const da = delayOf(e.a);
        const id = this.next++;
        const p = `st->n${id}_`;
        const isOnce = e.k === 'once';
        const witness = isOnce ? a : `!${a}`;
        if (e.hi === null) {
          this.f8.push(`uint8_t n${id}_seen; /* ${e.k}: sticky bit */`);
          this.code.push(
            `bool v${id} = false; /* ${e.k} */`,
            `if (t >= ${int(da)}) {`,
            `    if (${witness}) ${p}seen = 1;`,
            `    v${id} = ${isOnce ? '' : '!'}${p}seen;`,
            `}`,
          );
          return `v${id}`;
        }
        // Delay the child by lo ticks (read the old slot, then write the new
        // one), then keep the last witness position.
        const { lo, hi } = e;
        this.f64.push(`int64_t n${id}_last; /* ${e.k}[${lo},${hi}]: last ${isOnce ? 'true' : 'false'} position */`);
        this.initLines.push(`${p}last = INT64_MIN;`);
        const body: string[] = [`    const int64_t s = t - ${int(da)};`];
        if (lo > 0) {
          const ring = this.ring(`n${id}_line`, lo, 'uint8_t', `${e.k}: ${lo}-tick delay line`);
          body.push(
            `    if (s >= ${int(lo)}) {`,
            `        const bool old = ${ringFront(ring)};`,
            ...ringPop(ring).map((l) => `        ${l}`),
            `        if (${isOnce ? 'old' : '!old'}) ${p}last = s - ${int(lo)};`,
            `    }`,
            ...ringPush(ring, a).map((l) => `    ${l}`),
          );
        } else {
          body.push(`    if (${witness}) ${p}last = s;`);
        }
        const found = lo > 0 ? `s >= ${int(lo)} && ${p}last >= s - ${int(hi)}` : `${p}last >= s - ${int(hi)}`;
        body.push(`    v${id} = ${isOnce ? '' : '!'}(${found});`);
        this.code.push(`bool v${id} = false; /* ${e.k}[${lo},${hi}] */`, `if (t >= ${int(da)}) {`, ...body, `}`);
        return `v${id}`;
      }
      case 'until': {
        const [va, vb] = this.align(e.a, e.b);
        const d = Math.max(delayOf(e.a), delayOf(e.b));
        const { lo, hi } = e;
        const id = this.next++;
        // qa: positions in [tau, s] where the left side is false;
        // qb: positions in [tau + lo, s] where the right side is true.
        const qa = this.ring(`n${id}_qa`, hi + 1, 'int64_t', 'until: positions where the left side is false');
        const qb = this.ring(`n${id}_qb`, hi - lo + 1, 'int64_t', 'until: positions where the right side is true');
        this.code.push(
          `bool v${id} = false; /* until[${lo},${hi}] */`,
          `if (t >= ${int(d)}) {`,
          `    const int64_t s = t - ${int(d)};`,
          `    const int64_t tau = s - ${int(hi)};`,
          `    if (tau >= 0) {`,
          `        while (${qa.f}_count > 0 && ${ringFront(qa)} < tau) {`,
          ...ringPop(qa).map((l) => `            ${l}`),
          `        }`,
          `        while (${qb.f}_count > 0 && ${ringFront(qb)} < tau + ${int(lo)}) {`,
          ...ringPop(qb).map((l) => `            ${l}`),
          `        }`,
          `    }`,
          `    if (!${va}) {`,
          ...ringPush(qa, 's').map((l) => `        ${l}`),
          `    }`,
          `    if (${vb} && s >= ${int(lo)}) {`,
          ...ringPush(qb, 's').map((l) => `        ${l}`),
          `    }`,
          `    if (tau >= 0) v${id} = ${qb.f}_count > 0 && (${qa.f}_count == 0 || ${ringFront(qb)} <= ${ringFront(qa)});`,
          `}`,
        );
        return `v${id}`;
      }
      case 'rise':
      case 'fall': {
        const a = this.node(e.a);
        const da = delayOf(e.a);
        const id = this.next++;
        const p = `st->n${id}_`;
        this.f8.push(`uint8_t n${id}_prev; /* ${e.k}: previous value */`);
        // The value before the trace starts counts as false for rise and true
        // for fall, as in RTAMT.
        if (e.k === 'fall') this.initLines.push(`${p}prev = 1;`);
        const expr = e.k === 'rise' ? `${a} && !${p}prev` : `!${a} && ${p}prev`;
        this.code.push(
          `bool v${id} = false; /* ${e.k} */`,
          `if (t >= ${int(da)}) {`,
          `    v${id} = ${expr};`,
          `    ${p}prev = ${a};`,
          `}`,
        );
        return `v${id}`;
      }
    }
  }

  // Lines up two children with different delays: the faster child's values
  // wait in a delay line of |da - db| entries. Pop first, then push.
  private align(ea: Expr, eb: Expr): [string, string] {
    const va = this.node(ea);
    const vb = this.node(eb);
    const da = delayOf(ea);
    const db = delayOf(eb);
    if (da === db) return [va, vb];
    const id = this.next; // shares the number of the node being built
    const aFaster = da < db;
    const gap = Math.abs(da - db);
    const ring = this.ring(`n${id}_align`, gap, 'uint8_t', `delay line for the faster child (${gap} ticks)`);
    const held = `h${id}`;
    this.code.push(
      `bool ${held} = false;`,
      `if (t >= ${int(Math.max(da, db))}) {`,
      `    ${held} = ${ringFront(ring)};`,
      ...ringPop(ring).map((l) => `    ${l}`),
      `}`,
      `if (t >= ${int(Math.min(da, db))}) {`,
      ...ringPush(ring, aFaster ? va : vb).map((l) => `    ${l}`),
      `}`,
    );
    return aFaster ? [held, vb] : [va, held];
  }

  private ring(name: string, cap: number, type: 'uint8_t' | 'int64_t', note: string): Ring {
    (type === 'int64_t' ? this.f64 : this.f8).push(`${type} ${name}[${cap}]; /* ${note} */`);
    this.f32.push(`uint32_t ${name}_head, ${name}_count;`);
    return { f: `st->${name}`, cap };
  }

  private leaf(e: Expr, expr: string): string {
    const id = this.next++;
    this.code.push(`const bool v${id} = ${expr}; /* ${e.k} */`);
    return `v${id}`;
  }

  private index(name: string): number {
    const i = this.sig.get(name);
    if (i === undefined) throw new Error(`formula uses ${name}, which is not a declared signal`);
    return i;
  }

  fields(): string[] {
    // int64 first, then uint32, then bytes: padding can only fall at the end.
    return [...this.f64, ...this.f32, ...this.f8];
  }
  inits(): string[] {
    return this.initLines;
  }
  statements(): string[] {
    return this.code;
  }
}

function ringFront(r: Ring): string {
  return `${r.f}[${r.f}_head]`;
}

function ringPop(r: Ring): string[] {
  return [`${r.f}_head = ${r.f}_head + 1 == ${r.cap}u ? 0 : ${r.f}_head + 1;`, `${r.f}_count--;`];
}

function ringPush(r: Ring, value: string): string[] {
  return [
    `{`,
    `    uint32_t w = ${r.f}_head + ${r.f}_count;`,
    `    if (w >= ${r.cap}u) w -= ${r.cap}u;`,
    `    ${r.f}[w] = ${value};`,
    `    ${r.f}_count++;`,
    `}`,
  ];
}

// Tick counts and positions. Every one of them fits in int64_t.
function int(n: number): string {
  if (!Number.isSafeInteger(n)) throw new Error(`tick count ${n} is not a safe integer`);
  return Math.abs(n) <= 0x7fffffff ? String(n) : `INT64_C(${n})`;
}

// A double literal that reads back as exactly the same value: JavaScript
// prints the shortest decimal that round-trips, and C compilers round decimal
// literals correctly.
function num(v: number): string {
  if (!Number.isFinite(v)) throw new Error(`constant ${v} is not a finite number`);
  let s = String(v);
  if (!/[.e]/.test(s)) s += '.0';
  return v < 0 || Object.is(v, -0) ? `(${s})` : s;
}

// A C string literal. Anything outside printable ASCII becomes an octal escape.
function cString(text: string): string {
  let out = '"';
  for (const b of Buffer.from(text, 'utf8')) {
    if (b === 0x22 || b === 0x5c) out += `\\${String.fromCharCode(b)}`;
    else if (b >= 0x20 && b < 0x7f && b !== 0x3f) out += String.fromCharCode(b); // '?' escaped to avoid trigraphs
    else out += `\\${b.toString(8).padStart(3, '0')}`;
  }
  return out + '"';
}

export function cFileName(rule: Rule): string {
  return `rs_${rule.name}.c`;
}

export function emitRule(rule: Rule, source = ''): EmittedFile {
  const analysis = analyzeRule(rule); // refuses rules over the memory budget
  if (rule.signals.length === 0) throw new Error(`${rule.name} has no input signals`);
  if (rule.signals.length > 32) throw new Error(`${rule.name} has ${rule.signals.length} signals; the runtime takes at most 32`);
  const em = new RuleEmitter(rule);
  const root = em.node(rule.body);
  const S = `struct rs_${rule.name}_state`;
  // The struct holds what analyze.ts counts plus the 8-byte tick counter.
  const bound = Math.ceil(analysis.stateBytes / 8) * 8 + 8;
  const D = analysis.delay;
  const lines = [
    `/* Generated by rulesmith emit${source ? ` from ${source}` : ''}. Do not edit. */`,
    `/* rule ${rule.name}: ${rule.text.replace(/\*\//g, '* /')} */`,
    `/* period ${rule.period_us} us, looks ahead ${D} ticks, state ${analysis.stateBytes} bytes + 8 for the tick */`,
    `#include <stdbool.h>`,
    `#include <stdint.h>`,
    `#include <string.h>`,
    ``,
    `#include "rs_monitor.h"`,
    ``,
    `/* Sums must not be fused into multiply-adds: the host checks expect the`,
    `   same rounding as the TypeScript evaluators. GCC (and so qcc) does not`,
    `   know the standard pragma and warns about it, so it is only given to`,
    `   other compilers; GCC builds pass -ffp-contract=off instead. */`,
    `#if !defined(__GNUC__) || defined(__clang__)`,
    `#pragma STDC FP_CONTRACT OFF`,
    `#endif`,
    ``,
    `${S} {`,
    ...em.fields().map((f) => `    ${f}`),
    `};`,
    `_Static_assert(sizeof(${S}) <= ${bound}u, "state is larger than the analysis allows");`,
    ``,
    `static const char *const sig_names[${rule.signals.length}] = {${rule.signals.map((s) => cString(s.name)).join(', ')}};`,
    ``,
    `static void init(void *state) {`,
    `    ${S} *st = state;`,
    `    memset(st, 0, sizeof *st);`,
    ...em.inits().map((l) => `    ${l}`),
    `}`,
    ``,
    `static rs_verdict_t step(void *state, const double *x) {`,
    `    ${S} *st = state;`,
    `    const int64_t t = st->tick;`,
    `    (void)x;`,
    ...em.statements().map((l) => `    ${l}`),
    `    st->tick = t + 1;`,
    `    if (t < ${int(D)}) return RS_PENDING;`,
    `    return ${root} ? RS_SAT : RS_VIOL;`,
    `}`,
    ``,
    `const rs_monitor_desc_t rs_rule_${rule.name} = {`,
    `    RS_ABI_VERSION,`,
    `    ${cString(rule.name)},`,
    `    ${cString(rule.text)},`,
    `    ${rule.period_us}u,`,
    `    ${rule.signals.length}u,`,
    `    sig_names,`,
    `    ${int(D)},`,
    `    sizeof(${S}),`,
    `    init,`,
    `    step,`,
    `};`,
    ``,
  ];
  return { name: cFileName(rule), text: lines.join('\n') };
}

export function emitTable(rules: Rule[]): EmittedFile {
  const names = rules.map((r) => r.name);
  const dup = names.find((n, i) => names.indexOf(n) !== i);
  if (dup) throw new Error(`two rules are named ${dup}`);
  if (rules.length === 0) throw new Error('no rules to emit');
  const lines = [
    `/* Generated by rulesmith emit. Do not edit. */`,
    `#include "rs_rules.h"`,
    ``,
    ...names.map((n) => `extern const rs_monitor_desc_t rs_rule_${n};`),
    ``,
    `const rs_monitor_desc_t *const rs_rules[] = {`,
    ...names.map((n) => `    &rs_rule_${n},`),
    `};`,
    `const size_t rs_rule_count = sizeof rs_rules / sizeof rs_rules[0];`,
    ``,
  ];
  return { name: 'rs_rules.c', text: lines.join('\n') };
}
