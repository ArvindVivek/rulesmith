import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadSentences, MAX_EDITS, PASS_COUNT, runCheck, score, type ReviewItem } from '../../host/eval/translation_check/run.ts';
import { checkReply, translate } from '../../host/rulesmith/src/translate.ts';

test('the check set has 20 sentences from two corpora', () => {
  const s = loadSentences();
  assert.equal(s.length, 20);
  assert.equal(new Set(s.map((x) => x.id)).size, 20);
  assert.deepEqual(new Set(s.map((x) => x.corpus)).size, 2);
});

test('fixture mode: the two saved replies pass every automatic check, the rest are skipped', async () => {
  const items = await runCheck(loadSentences(), { mode: 'fixture' });
  const ok = items.filter((i) => i.stage === 'ok').map((i) => i.id);
  assert.deepEqual(ok, ['s04', 's09']);
  assert.equal(items.filter((i) => i.skipped).length, 18);
  for (const i of items.filter((x) => x.stage === 'ok')) {
    assert.equal(i.timelines.length, 6);
    assert.ok(i.timelines.every((t) => t.agrees));
  }
});

test('a translation whose timeline disagrees is stopped at the timelines stage', async () => {
  const s04 = loadSentences().find((s) => s.id === 's04')!;
  const t = await translate(s04.text, { mode: 'fixture' });
  assert.equal(t.stage, 'ok');
  const spec = structuredClone(t.spec!);
  // Swap one pass and one fail label, keeping three of each.
  const p = spec.timelines.find((x) => x.expect === 'pass')!;
  const f = spec.timelines.find((x) => x.expect === 'fail')!;
  p.expect = 'fail';
  f.expect = 'pass';
  const bad = checkReply({ ...t, stage: 'reply', problem: null }, JSON.stringify(spec));
  assert.equal(bad.stage, 'timelines');
  assert.match(bad.problem ?? '', new RegExp(p.id));
});

test('replies that are not JSON or break the grammar are stopped early', async () => {
  const s04 = loadSentences().find((s) => s.id === 's04')!;
  const t = await translate(s04.text, { mode: 'fixture' });
  assert.equal(checkReply({ ...t, stage: 'reply', problem: null }, 'Sure! Here is the rule.').stage, 'json');
  const spec = structuredClone(t.spec!);
  spec.formula = 'always (occlusion ==';
  assert.equal(checkReply({ ...t, stage: 'reply', problem: null }, JSON.stringify(spec)).stage, 'formula');
});

test('the go/stop score needs 10 usable sentences with at most one edit', () => {
  const base = { text: '', problem: null, skipped: false, formula: 'f', assumptions: [], params: [], timelines: [] } as const;
  const items: ReviewItem[] = [];
  for (let i = 0; i < 20; i++) {
    items.push({ ...base, id: `s${i}`, stage: i < 15 ? 'ok' : 'timelines', edits: i < 9 ? 0 : i < 11 ? MAX_EDITS + 1 : null, assumptions: [], params: [], timelines: [] });
  }
  let s = score(items);
  assert.equal(s.usable, 9);
  assert.equal(s.go, false);
  assert.deepEqual(s.unreviewed, ['s11', 's12', 's13', 's14']);
  items[11]!.edits = MAX_EDITS;
  s = score(items);
  assert.equal(s.usable, PASS_COUNT);
  assert.equal(s.go, true);
});
