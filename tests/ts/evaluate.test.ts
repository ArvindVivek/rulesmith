import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkRule, evaluate, type Trace } from '../../host/rulesmith/src/evaluate.ts';
import { rule } from './helpers.ts';

// Hand-checked vectors. The expected signs were also produced by RTAMT 0.4.10
// during the design probe; a sign of 0 (robustness exactly 0) is false here
// because the comparisons are strict.
const a = [1, 2, 0, 1, 0, 0.5];
const b = [0, 1, 1, 0, 0, 1];
const trace: Trace = { a: Float64Array.from(a), b: Float64Array.from(b), p: new Float64Array(6) };

function bits(formula: string): number[] {
  return Array.from(evaluate(rule(formula).body, trace));
}

test('until with a window that starts at 0', () => {
  assert.deepEqual(bits('always ((a > 0.5) until[0ms, 2ms] (b > 0.5))'), [1, 1, 1, 0, 0, 1]);
});

test('until with a window that starts later', () => {
  assert.deepEqual(bits('always ((a > 0.5) until[1ms, 2ms] (b > 0.5))'), [1, 1, 0, 0, 0, 0]);
});

test('always over a clipped window: the empty window at the end is true', () => {
  // RTAMT signs [-,-,-,-,0,+]: instant 4 sees only a = 0.5, which is not > 0.5.
  assert.deepEqual(bits('always (always[1ms, 3ms] (a > 0.5))'), [0, 0, 0, 0, 0, 1]);
});

test('historically over a window before the start of the trace is true', () => {
  assert.deepEqual(bits('always (historically[2ms, 3ms] (a > 0.5))'), [1, 1, 1, 1, 0, 0]);
});

test('eventually, once, rise and fall', () => {
  assert.deepEqual(bits('always (eventually[1ms, 1ms] (b > 0.5))'), [1, 1, 0, 0, 1, 0]);
  assert.deepEqual(bits('always (once (b > 0.5))'), [0, 1, 1, 1, 1, 1]);
  assert.deepEqual(bits('always (once[1ms, 2ms] (b > 0.5))'), [0, 0, 1, 1, 1, 0]);
  // rise at instant 0 is the value itself, as in RTAMT.
  assert.deepEqual(bits('always (rise(a > 0.5))'), [1, 0, 0, 1, 0, 0]);
  assert.deepEqual(bits('always (fall(a > 0.5))'), [0, 0, 1, 0, 1, 0]);
});

test('linear comparisons use every term', () => {
  // a - b: [1, 1, -1, 1, 0, -0.5]
  assert.deepEqual(bits('always (a - b >= 0)'), [1, 1, 0, 1, 1, 0]);
  assert.deepEqual(bits('always (2 * b > a)'), [0, 0, 1, 0, 0, 1]);
});

test('checkRule only decides instants whose window is complete', () => {
  const r = rule('always (eventually[0ms, 2ms] (b > 0.5))');
  const v = checkRule(r, trace, 2);
  // Instants 0..3 are decided; instant 3 holds because b is 1 at instant 5.
  assert.deepEqual(v, { decided: 4, holds: true, firstViolation: null, violations: 0 });
  // A one-tick window breaks at instant 3 (b is 0 at 3 and 4).
  const s = rule('always (eventually[0ms, 1ms] (b > 0.5))');
  const w = checkRule(s, trace, 1);
  assert.equal(w.decided, 5);
  assert.equal(w.firstViolation, 3);
  assert.equal(w.violations, 1);
});
