import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeRule, BudgetError, delayOf, MAX_STATE_BYTES } from '../../host/rulesmith/src/analyze.ts';
import { rule } from './helpers.ts';

test('look-ahead: future windows add their end, past operators add nothing', () => {
  assert.equal(delayOf(rule('always (a > 1)').body), 0);
  assert.equal(delayOf(rule('always (eventually[2ms, 5ms] p)').body), 5);
  assert.equal(delayOf(rule('always (once[0ms, 50ms] p)').body), 0);
  assert.equal(delayOf(rule('always (historically p)').body), 0);
  assert.equal(delayOf(rule('always (p until[1ms, 4ms] a > 0)').body), 4);
  assert.equal(delayOf(rule('always (eventually[0ms, 3ms] always[1ms, 2ms] p)').body), 5);
  assert.equal(delayOf(rule('always (eventually[0ms, 3ms] p and rise(a > 1))').body), 3);
  assert.equal(delayOf(rule('always (once[0ms, 9ms] eventually[0ms, 2ms] p)').body), 2);
});

test('state size counts each queue, including the aligner for the shorter side', () => {
  // implies: left side has delay 0, right side 1000, so the left is delayed by 1000.
  const a = analyzeRule(rule('always (p implies eventually[0ms, 1000ms] a > 0)'));
  assert.equal(a.delay, 1000);
  const implies = a.nodes.find((n) => n.kind === 'implies');
  assert.ok(implies, 'expected an implies node');
  assert.equal(implies.stateBytes, 1000 + 8);
  assert.match(implies.note, /delay line of 1000 ticks/);
  assert.equal(a.stateBytes, 1008 + 8);
  // Pure past rules need almost nothing.
  assert.ok(analyzeRule(rule('always (once p)')).stateBytes <= 8);
});

test('rules over the memory budget are refused with a suggestion', () => {
  // until with a 1e6-tick window needs about 16 MB of queue.
  assert.throws(
    () => analyzeRule(rule('always (p until[0s, 1000s] a > 0)')),
    (e: unknown) => e instanceof BudgetError && /longer period/.test(e.message) && e.message.includes(`${MAX_STATE_BYTES}-byte limit`),
  );
  // The same window at a 100ms period fits.
  assert.doesNotThrow(() => analyzeRule(rule('always (p until[0s, 1000s] a > 0)', { period: '100ms' })));
});
