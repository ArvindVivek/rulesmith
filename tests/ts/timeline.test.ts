import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { mutants, mutationCheck } from '../../host/rulesmith/src/mutate.ts';
import { asRuleSpec, lowerSpec, type TimelineSpec } from '../../host/rulesmith/src/spec.ts';
import { checkTimeline, checkTimelines, timelineTrace } from '../../host/rulesmith/src/timeline.ts';
import { rule } from './helpers.ts';

const demo = asRuleSpec(JSON.parse(readFileSync(new URL('../../rules/occlusion_alarm.json', import.meta.url), 'utf8')));
const demoRule = lowerSpec(demo);

function tl(steps: TimelineSpec['steps'], length = '5ms', expect: 'pass' | 'fail' = 'pass'): TimelineSpec {
  return { id: 't', expect, boundary: false, note: '', length, steps };
}

test('timelines hold each value until the next step', () => {
  const r = rule('always (p implies a > 0)');
  const tr = timelineTrace(r, tl([
    { at: '0ms', set: [{ signal: 'a', value: 1 }, { signal: 'b', value: 0 }, { signal: 'p', value: 0 }] },
    { at: '2ms', set: [{ signal: 'p', value: 1 }] },
    { at: '4ms', set: [{ signal: 'a', value: -1 }] },
  ]));
  assert.deepEqual(Array.from(tr.p!), [0, 0, 1, 1, 1]);
  assert.deepEqual(Array.from(tr.a!), [1, 1, 1, 1, -1]);
});

test('timeline mistakes are reported, not guessed around', () => {
  const r = rule('always (p)');
  const full = [{ signal: 'a', value: 0 }, { signal: 'b', value: 0 }, { signal: 'p', value: 1 }];
  assert.throws(() => timelineTrace(r, tl([{ at: '1ms', set: full }])), /first step must be at 0ms/);
  assert.throws(() => timelineTrace(r, tl([{ at: '0ms', set: full.slice(0, 2) }])), /must set every signal \(missing p\)/);
  assert.throws(() => timelineTrace(r, tl([{ at: '0ms', set: full }, { at: '9ms', set: full }])), /past the end/);
  assert.throws(() => timelineTrace(r, tl([{ at: '0ms', set: [...full.slice(0, 2), { signal: 'p', value: 2 }] }])), /use 0 or 1/);
  assert.throws(() => timelineTrace(r, tl([{ at: '0ms', set: full }], '0ms')), /out of range/);
});

test('a timeline too short to decide anything does not count as agreeing', () => {
  const r = rule('always (eventually[0ms, 10ms] p)');
  const res = checkTimeline(r, tl([{ at: '0ms', set: [{ signal: 'a', value: 0 }, { signal: 'b', value: 0 }, { signal: 'p', value: 1 }] }]));
  assert.equal(res.agrees, false);
  assert.ok(res.warning);
});

test('the demo rule agrees with all six of its timelines', () => {
  const results = checkTimelines(demoRule, demo.timelines);
  assert.equal(results.length, 6);
  for (const r of results) assert.ok(r.agrees, `${r.id}: expected ${r.expect}, got ${r.got}`);
  const fails = results.filter((r) => r.expect === 'fail');
  assert.equal(fails.length, 3);
  for (const f of fails) assert.equal(f.verdict.firstViolation, 3000, `${f.id} should first break at tick 3000`);
});

test('mutation check on the demo rule catches 19 of 20 changes', () => {
  assert.equal(mutants(demoRule).length, 20);
  const m = mutationCheck(demoRule, demo.timelines);
  assert.equal(m.total, 20);
  assert.equal(m.caught, 19);
  // The alarm stays on once raised, so starting the alarm window one tick
  // later changes nothing any timeline can see.
  assert.deepEqual(m.survivors, ['the "eventually" window starts one tick later']);
});
