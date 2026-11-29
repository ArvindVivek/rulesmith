import assert from 'node:assert/strict';
import { test } from 'node:test';
import { delayOf } from '../../host/rulesmith/src/analyze.ts';
import { evaluate } from '../../host/rulesmith/src/evaluate.ts';
import { OnlineMonitor } from '../../host/rulesmith/src/online.ts';
import { rng } from './helpers.ts';
import { randomExpr, randomTrace } from './gen.ts';

const FORMULAS = 400;
const TRACE_LEN = 60;

test(`streaming monitor matches the whole-trace evaluator on ${FORMULAS} random formulas`, () => {
  const r = rng(20261128);
  let compared = 0;
  for (let i = 0; i < FORMULAS; i++) {
    const e = randomExpr(r, 4);
    const tr = randomTrace(r, TRACE_LEN);
    const want = evaluate(e, tr, TRACE_LEN);
    const m = new OnlineMonitor(e);
    const d = delayOf(e);
    assert.equal(m.delay, d);
    for (let t = 0; t < TRACE_LEN; t++) {
      const got = m.step({ x: tr.x![t]!, y: tr.y![t]!, q: tr.q![t]! });
      if (t < d) {
        assert.equal(got, null, `formula ${i}: tick ${t} should still be pending`);
        continue;
      }
      // Only instants whose window lies inside the trace are compared;
      // the offline evaluator clips windows at the end, the stream never does.
      const tau = t - d;
      assert.equal(got, want[tau] === 1, `formula ${i} (${JSON.stringify(e)}) differs at instant ${tau}`);
      compared++;
    }
    for (const q of m.reports()) {
      assert.ok(q.peak <= q.capacity, `formula ${i}: ${q.kind} ${q.queue} peak ${q.peak} > capacity ${q.capacity}`);
      assert.ok(q.peakPopsPerTick <= q.capacity, `formula ${i}: ${q.kind} ${q.queue} pops more than it holds`);
    }
  }
  assert.ok(compared > FORMULAS * 10, `too few instants compared (${compared})`);
});

test('queues stay within the sizes the analysis reserves on long windows', () => {
  const e = randomExpr(rng(7), 0);
  const body = { k: 'until' as const, lo: 3, hi: 40, a: e, b: { k: 'bool' as const, sig: 'q' } };
  const m = new OnlineMonitor(body);
  const tr = randomTrace(rng(8), 500);
  for (let t = 0; t < 500; t++) m.step({ x: tr.x![t]!, y: tr.y![t]!, q: tr.q![t]! });
  const qs = m.reports().filter((q) => q.kind === 'until');
  assert.equal(qs.length, 2);
  for (const q of qs) assert.ok(q.peak <= q.capacity);
  const qa = qs.find((q) => q.capacity === 41);
  const qb = qs.find((q) => q.capacity === 38);
  assert.ok(qa && qb, `until queue capacities were ${qs.map((q) => q.capacity).join(', ')}`);
});
