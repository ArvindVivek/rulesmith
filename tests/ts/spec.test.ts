import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { asRuleSpec, lowerSpec, SpecError } from '../../host/rulesmith/src/spec.ts';
import { rule, spec } from './helpers.ts';

test('the top level must be an unbounded always', () => {
  assert.throws(() => rule('a > 1'), /must start with "always \("/);
  assert.throws(() => rule('always[0s, 1s] (a > 1)'), /must start with "always \("/);
  assert.equal(rule('always (a > 1)').body.k, 'cmp');
});

test('durations become ticks of the period and must divide evenly', () => {
  const r = rule('always (eventually[10ms, 2s] p)', { period: '10ms' });
  assert.deepEqual(r.body, { k: 'eventually', lo: 1, hi: 200, a: { k: 'bool', sig: 'p' } });
  assert.throws(() => rule('always (eventually[0ms, 15ms] p)', { period: '10ms' }), /not a whole number of periods/);
  assert.throws(() => rule('always (eventually[2s, 1s] p)'), /start is after its end/);
  assert.throws(() => rule('always (eventually p)'), /needs a time window/);
});

test('past operators may be unbounded', () => {
  assert.deepEqual(rule('always (once p)').body, { k: 'once', lo: 0, hi: null, a: { k: 'bool', sig: 'p' } });
  assert.deepEqual(rule('always (historically[1ms, 3ms] p)').body, { k: 'historically', lo: 1, hi: 3, a: { k: 'bool', sig: 'p' } });
});

test('comparisons move everything left and fold number parameters', () => {
  const r = rule('always (a - 2 > 1.1 * b + limit)', { params: [{ name: 'limit', value: '3' }] });
  assert.deepEqual(r.body, {
    k: 'cmp',
    terms: [
      { sig: 'a', coef: 1 },
      { sig: 'b', coef: -1.1 },
    ],
    op: '>',
    rhs: 5,
  });
  // Terms that cancel leave a constant.
  assert.deepEqual(rule('always (a + 1 > a)').body, { k: 'const', v: true });
});

test('time parameters work in windows, number parameters do not', () => {
  const r = rule('always (eventually[0s, deadline] p)', { params: [{ name: 'deadline', value: '2s' }] });
  assert.deepEqual(r.body, { k: 'eventually', lo: 0, hi: 2000, a: { k: 'bool', sig: 'p' } });
  assert.throws(() => rule('always (eventually[0s, k] p)', { params: [{ name: 'k', value: '2' }] }), /is a number, not a time/);
  assert.throws(() => rule('always (a > d)', { params: [{ name: 'd', value: '2s' }] }), /is a time/);
  assert.throws(() => rule('always (eventually[0s, nope] p)'), /not a declared parameter/);
});

test('signal type errors', () => {
  assert.throws(() => rule('always (a)'), /is a number signal/);
  assert.throws(() => rule('always (p > 1)'), /yes\/no signal/);
  assert.throws(() => rule('always (zz > 1)'), /not a declared signal or parameter/);
  assert.throws(() => rule('always (zz)'), /not a declared signal/);
});

test('declaration errors', () => {
  assert.throws(() => lowerSpec({ ...spec('always (p)'), name: 'Bad Name' }), SpecError);
  assert.throws(() => lowerSpec({ ...spec('always (p)'), period: '100us' }), /not a time/);
  assert.throws(() => lowerSpec({ ...spec('always (p)'), period: '0.5ms' }), /at least 1ms/);
  assert.throws(() => rule('always (p)', { signals: [{ name: 'p', type: 'bool' }, { name: 'p', type: 'bool' }] }), /declared twice/);
  assert.throws(() => rule('always (p)', { signals: [{ name: 'and', type: 'bool' }] }), /reserved/);
  assert.throws(() => rule('always (p)', { signals: [{ name: 'p', type: 'bool' }], params: [{ name: 'p', value: '1' }] }), /clashes/);
});

test('formula errors keep the position for the editor', () => {
  try {
    rule('always (a >)');
    assert.fail('should throw');
  } catch (e) {
    assert.ok(e instanceof SpecError);
    assert.equal(e.field, 'formula');
    assert.equal(e.at, 11);
  }
});

test('the example rule file loads', () => {
  const url = new URL('../../rules/occlusion_alarm.json', import.meta.url);
  const s = asRuleSpec(JSON.parse(readFileSync(url, 'utf8')));
  const r = lowerSpec(s);
  assert.equal(r.name, 'occlusion_alarm');
  assert.equal(r.period_us, 1000);
  assert.equal(s.timelines.length, 6);
});

test('asRuleSpec rejects malformed replies', () => {
  assert.throws(() => asRuleSpec([]), /expected an object/);
  assert.throws(() => asRuleSpec({ name: 'x', period: '1ms', signals: 'a', formula: 'f' }), /expected a list/);
  const bad = { ...spec('always (p)'), timelines: [{ id: 't', expect: 'maybe', length: '1s', steps: [] }] };
  assert.throws(() => asRuleSpec(bad), /pass or fail/);
});
