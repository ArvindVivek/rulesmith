// The generated C monitors against the TypeScript streaming monitor
// (docs/build-plan.md M-12). Every rule and a few hundred random formulas are
// emitted, compiled with the strict Mac flags, and replayed; the C verdict must
// equal OnlineMonitor's at every tick, pending ticks included. OnlineMonitor
// itself is compared with RTAMT in differential.test.ts, so this closes the
// chain from the generated C to the reference.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { analyzeRule } from '../../host/rulesmith/src/analyze.ts';
import { emitRule, emitTable } from '../../host/rulesmith/src/codegen.ts';
import type { Trace } from '../../host/rulesmith/src/evaluate.ts';
import type { Expr, Rule } from '../../host/rulesmith/src/ir.ts';
import { OnlineMonitor } from '../../host/rulesmith/src/online.ts';
import { toRtamt } from '../../host/rulesmith/src/rtamt.ts';
import { asRuleSpec, lowerSpec } from '../../host/rulesmith/src/spec.ts';
import { rng } from './helpers.ts';
import { GEN_SIGNALS, randomExpr, randomTrace } from './gen.ts';
import { ruleTrace } from './oracle.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const RULE_FILES = ['rules/occlusion_alarm.json', 'rules/occlusion_stop.json', 'rules/watchdog_alarm.json'];
const TRACES_PER_RULE = 100;
const RANDOM_FORMULAS = 300;
const TRACES_PER_FORMULA = 3;

interface Case {
  rule: Rule;
  tr: Trace;
  n: number;
}

function loadRule(rel: string): Rule {
  return lowerSpec(asRuleSpec(JSON.parse(readFileSync(join(ROOT, rel), 'utf8'))));
}

function genRule(name: string, body: Expr): Rule {
  const signals = GEN_SIGNALS.map((s) => ({ name: s, type: s === 'q' ? ('bool' as const) : ('real' as const), unit: '', description: '' }));
  return { name, period_us: 1000, signals, params: [], body, text: toRtamt(body) };
}

function windowEnds(e: Expr): number[] {
  const out: number[] = [];
  const walk = (x: Expr): void => {
    if ('hi' in x && typeof x.hi === 'number') out.push(x.hi);
    for (const c of Object.values(x)) if (c && typeof c === 'object' && 'k' in c) walk(c as Expr);
  };
  walk(e);
  return out;
}

// Formulas the random generator never makes: constants, and sums whose
// rounding depends on the order of the additions.
function handRules(): Rule[] {
  const frac: Expr = {
    k: 'cmp',
    terms: [
      { sig: 'x', coef: 0.1 },
      { sig: 'y', coef: 0.2 },
      { sig: 'x', coef: -0.3 },
    ],
    op: '>=',
    rhs: 0.1,
  };
  return [
    genRule('hand_true', { k: 'const', v: true }),
    genRule('hand_false_once', { k: 'once', lo: 2, hi: 5, a: { k: 'const', v: false } }),
    genRule('hand_fractions', { k: 'eventually', lo: 1, hi: 3, a: frac }),
    genRule('hand_nested_until', { k: 'until', lo: 2, hi: 9, a: { k: 'rise', a: { k: 'bool', sig: 'q' } }, b: { k: 'always', lo: 3, hi: 4, a: frac } }),
  ];
}

// Real values with fractions, so sums of products round.
function fractionTrace(r: () => number, n: number): Trace {
  const tr = randomTrace(r, n);
  for (let i = 0; i < n; i++) {
    tr.x![i] = Math.round(r() * 40 - 20) / 10;
    tr.y![i] = Math.round(r() * 40 - 20) / 10;
  }
  return tr;
}

function expected(c: Case): string {
  const m = new OnlineMonitor(c.rule.body);
  let out = '';
  for (let t = 0; t < c.n; t++) {
    const x: Record<string, number> = {};
    for (const s of c.rule.signals) x[s.name] = c.tr[s.name]![t]!;
    const v = m.step(x);
    out += v === null ? 'P' : v ? 'S' : 'V';
  }
  return out;
}

let dir = '';
let bin = '';
const cases: Case[] = [];
const rules: Rule[] = [];

before(() => {
  dir = mkdtempSync(join(tmpdir(), 'rulesmith-codegen-'));
  for (const rel of RULE_FILES) {
    const rule = loadRule(rel);
    rules.push(rule);
    const span = Math.max(analyzeRule(rule).delay, ...windowEnds(rule.body), 1);
    const n = 3 * span + 10;
    for (let i = 0; i < TRACES_PER_RULE; i++) cases.push({ rule, tr: ruleTrace(rule, rng(7000 + i), n, span), n });
  }
  const r = rng(424242);
  for (let i = 0; i < RANDOM_FORMULAS; i++) {
    const rule = genRule(`gen_${i}`, randomExpr(r, 4));
    rules.push(rule);
    for (let k = 0; k < TRACES_PER_FORMULA; k++) cases.push({ rule, tr: randomTrace(r, 60), n: 60 });
  }
  for (const rule of handRules()) {
    rules.push(rule);
    for (let k = 0; k < TRACES_PER_FORMULA; k++) cases.push({ rule, tr: fractionTrace(r, 60), n: 60 });
  }
  const sources = [];
  for (const rule of rules) {
    const f = emitRule(rule);
    writeFileSync(join(dir, f.name), f.text);
    sources.push(join(dir, f.name));
  }
  const table = emitTable(rules);
  writeFileSync(join(dir, table.name), table.text);
  bin = join(dir, 'replay');
  const cc = spawnSync(
    process.env.CC ?? 'cc',
    ['-std=c11', '-Wall', '-Wextra', '-Werror', '-O0', '-ffp-contract=off', `-I${join(ROOT, 'target/core')}`, join(ROOT, 'tests/c/replay_main.c'), join(dir, table.name), ...sources, '-o', bin],
    { encoding: 'utf8', timeout: 300_000 },
  );
  assert.equal(cc.status, 0, `generated C failed to compile:\n${(cc.stderr ?? '').slice(0, 4000)}`);
});

after(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

test('every generated monitor builds with -std=c11 -Wall -Wextra -Werror', () => {
  assert.ok(bin, 'the compile step did not run');
  assert.equal(rules.length, RULE_FILES.length + RANDOM_FORMULAS + handRules().length);
});

test('generated C matches the TypeScript streaming monitor at every tick', (t) => {
  // Input goes through a file, not a pipe, so neither side can stall on a
  // full pipe buffer.
  const input = join(dir, 'cases.txt');
  const parts: string[] = [];
  for (const c of cases) {
    parts.push(`case ${c.rule.name} ${c.n}\n`);
    const cols = c.rule.signals.map((s) => c.tr[s.name]!);
    for (let t = 0; t < c.n; t++) parts.push(`${cols.map((col) => String(col[t])).join(' ')}\n`);
  }
  writeFileSync(input, parts.join(''));
  const fd = openSync(input, 'r');
  let run;
  try {
    run = spawnSync(bin, [], { stdio: [fd, 'pipe', 'pipe'], encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: 300_000 });
  } finally {
    closeSync(fd);
  }
  assert.equal(run.status, 0, `replay failed: ${run.error?.message ?? run.stderr}`);
  const lines = run.stdout.split('\n');
  let ticks = 0;
  cases.forEach((c, i) => {
    const want = expected(c);
    const got = lines[i];
    if (got !== want) {
      const at = [...want].findIndex((ch, t) => got?.[t] !== ch);
      assert.fail(`${c.rule.name} (case ${i}): C says ${got?.[at]} at tick ${at}, TypeScript says ${want[at]} (${c.rule.text})`);
    }
    ticks += c.n;
  });
  assert.equal(lines.length, cases.length + 1, 'replay printed extra lines');
  // 100 traces per rule (the demo rule's are 6,010 ticks long) plus 912
  // traces of 60 ticks for the random and hand-written formulas.
  assert.ok(ticks > 700_000, `only ${ticks} ticks compared`);
  t.diagnostic(`${cases.length} traces, ${ticks} ticks, every one the same`);
});

test('emit is deterministic and names the rule table entries', () => {
  const rule = loadRule(RULE_FILES[0]!);
  assert.equal(emitRule(rule).text, emitRule(rule).text);
  const table = emitTable([rule]).text;
  assert.match(table, /&rs_rule_occlusion_alarm,/);
  assert.match(emitRule(rule).text, /const rs_monitor_desc_t rs_rule_occlusion_alarm = \{/);
});

test('emit refuses two rules with the same name', () => {
  const rule = loadRule(RULE_FILES[0]!);
  assert.throws(() => emitTable([rule, rule]), /two rules are named occlusion_alarm/);
});

test('the generated step has no heap, recursion or calls through pointers', () => {
  for (const rule of rules.slice(0, RULE_FILES.length + 20)) {
    const text = emitRule(rule).text;
    const step = text.slice(text.indexOf('static rs_verdict_t step('), text.indexOf('const rs_monitor_desc_t'));
    assert.doesNotMatch(step, /\b(malloc|calloc|realloc|free|printf)\b/, rule.name);
    assert.equal(step.match(/\bstep\s*\(/g)?.length, 1, `${rule.name}: step calls itself`);
    assert.doesNotMatch(step, /->\w+\s*\(|\(\*\w+\)\s*\(/, `${rule.name}: step calls through a pointer`);
    assert.doesNotMatch(step, /\bfor\s*\(/, `${rule.name}: step loops over the formula`);
  }
});
