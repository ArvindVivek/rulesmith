import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FormulaError, lex, parseDurationUs, parseFormula } from '../../host/rulesmith/src/parse.ts';

test('lexer splits numbers from units and keeps comparison symbols whole', () => {
  const toks = lex('x >= 15min').map((t) => `${t.kind}:${t.text}`);
  assert.deepEqual(toks, ['ident:x', 'sym:>=', 'number:15', 'ident:min', 'eof:']);
  assert.deepEqual(
    lex('1.5e-3*a').map((t) => t.text),
    ['1.5e-3', '*', 'a', ''],
  );
});

test('lexer rejects equality with a helpful message', () => {
  assert.throws(() => lex('a == 1'), (e: unknown) => e instanceof FormulaError && /range/.test(e.message) && e.at === 2);
});

test('precedence: not > until > and > or > implies, implies is right associative', () => {
  const f = parseFormula('a > 1 or p and not p implies p implies p');
  assert.equal(f.k, 'implies');
  if (f.k !== 'implies') return;
  assert.equal(f.a.k, 'or');
  assert.equal(f.b.k, 'implies');
  if (f.a.k !== 'or') return;
  assert.equal(f.a.b.k, 'and');
});

test('temporal operators take an optional window and bind tighter than and', () => {
  const f = parseFormula('always[0s, 2s] a > 1 and eventually[1ms, 5ms] p');
  assert.equal(f.k, 'and');
  if (f.k !== 'and') return;
  assert.equal(f.a.k, 'always');
  if (f.a.k !== 'always' || !f.a.iv) return assert.fail('window missing');
  assert.deepEqual(f.a.iv.lo, { kind: 'lit', value: 0, unit: 's', at: 7 });
  assert.equal(f.a.a.k, 'cmp');
  const g = parseFormula('once p');
  assert.equal(g.k, 'once');
  if (g.k === 'once') assert.equal(g.iv, null);
});

test('until needs a window and does not chain', () => {
  const f = parseFormula('p until[0s, 1s] a > 2');
  assert.equal(f.k, 'until');
  assert.throws(() => parseFormula('p until q'), /needs a time window/);
  assert.throws(() => parseFormula('p until[0s,1s] p until[0s,1s] p'), /chained "until"/);
});

test('linear expressions: signs, coefficients, constants on both sides', () => {
  const f = parseFormula('-a + 1.1 * b - 3 < 2 * a');
  assert.equal(f.k, 'cmp');
  if (f.k !== 'cmp') return;
  assert.deepEqual(
    f.lhs.map((t) => [t.coef, t.name]),
    [
      [-1, 'a'],
      [1.1, 'b'],
      [-3, null],
    ],
  );
  assert.deepEqual(
    f.rhs.map((t) => [t.coef, t.name]),
    [[2, 'a']],
  );
});

test('errors point at the right place', () => {
  const cases: [string, RegExp, number][] = [
    ['a >', /expected a signal name or a number/, 3],
    ['(a > 1', /expected "\)"/, 6],
    ['a > 1 b', /after the end/, 6],
    ['always[2, 3s] p', /needs a unit/, 8],
    ['a * 2 > 1', /number first/, 2],
    ['1 < a < 2', /chained comparisons/, 6],
    ['a > 1 $', /unexpected character/, 6],
    ['until', /cannot start/, 0],
    ['rise p', /expected "\("/, 5],
  ];
  for (const [src, re, at] of cases) {
    assert.throws(
      () => parseFormula(src),
      (e: unknown) => e instanceof FormulaError && re.test(e.message) && e.at === at,
      `${src} should fail with ${re} at ${at}`,
    );
  }
});

test('durations convert to microseconds', () => {
  assert.equal(parseDurationUs('1ms'), 1000);
  assert.equal(parseDurationUs('1.5s'), 1_500_000);
  assert.equal(parseDurationUs('15 min'), 900_000_000);
  assert.equal(parseDurationUs('6h'), 21_600_000_000);
  assert.throws(() => parseDurationUs('0.0001ms'), /finer than one microsecond/);
  assert.throws(() => parseDurationUs('10'), /not a time/);
});
