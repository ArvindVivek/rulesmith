import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  loadExpected,
  loadSentences,
  MAX_EDITS,
  normalizeUnit,
  PASS_COUNT,
  runCheck,
  score,
  scoreDraft,
  toTimeline,
  type Expected,
  type Outcome,
  type ReviewItem,
} from '../../host/eval/translation_check/run.ts';
import type { Rule } from '../../host/rulesmith/src/ir.ts';
import { parseDurationUs } from '../../host/rulesmith/src/parse.ts';
import { lowerSpec, type RuleSpec, type SignalSpec } from '../../host/rulesmith/src/spec.ts';
import { timelineTrace } from '../../host/rulesmith/src/timeline.ts';
import { fixtureKey } from '../../host/rulesmith/src/ai/client.ts';
import { checkReply, loadPrompt, translate, TRANSLATE_PROMPT, TRANSLATE_PROMPT_V2, translateRequest } from '../../host/rulesmith/src/translate.ts';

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

test('fixture mode: the two saved drafts score from expected.json, the skipped ones are not usable', async () => {
  const items = await runCheck(loadSentences(), { mode: 'fixture' });
  for (const id of ['s04', 's09']) {
    const o = items.find((i) => i.id === id)!.outcome;
    assert.equal(o.usable, true, `${id}: ${o.detail}`);
    assert.equal(o.edits, 0, `${id}: ${o.detail}`);
  }
  for (const i of items.filter((x) => x.skipped)) assert.equal(i.outcome.usable, false);
  const s = score(items);
  assert.equal(s.usable, 2);
  assert.equal(s.go, false);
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

test('the go/stop score needs 10 drafts usable with at most one edit', () => {
  const none: Outcome = { usable: false, edits: null, mapping: null, mutant: null, detail: 'not usable' };
  const exact: Outcome = { usable: true, edits: 0, mapping: 'a=a', mutant: null, detail: 'ok' };
  const fixed: Outcome = { usable: true, edits: 1, mapping: 'a=a', mutant: 'a change', detail: 'ok' };
  const base: Omit<ReviewItem, 'id' | 'outcome'> = { text: '', stage: 'ok', problem: null, skipped: false, formula: 'f', assumptions: [], params: [], timelines: [] };
  const items: ReviewItem[] = [];
  for (let i = 0; i < 20; i++) items.push({ ...base, id: `s${i}`, outcome: i < 8 ? exact : i < 9 ? fixed : none });
  let s = score(items);
  assert.equal(s.usable, 9);
  assert.equal(s.go, false);
  items[9]!.outcome = fixed;
  s = score(items);
  assert.equal(s.usable, PASS_COUNT);
  assert.equal(s.zeroEdits, 8);
  assert.equal(s.oneEdit, 2);
  assert.equal(s.go, true);
  assert.equal(MAX_EDITS, 1);
});

// ---- mechanical scoring on small hand-made drafts ----

const bool = (name: string): SignalSpec => ({ name, type: 'bool', unit: '', description: '' });
const real = (name: string, unit: string): SignalSpec => ({ name, type: 'real', unit, description: '' });

function draft(period: string, signals: SignalSpec[], formula: string): Rule {
  const spec: RuleSpec = { name: 'draft', period, signals, params: [], formula, assumptions: [], timelines: [] };
  return lowerSpec(spec);
}

const set = (signal: string, value: number) => ({ signal, value });

// "When the trigger rises the alarm follows": expected runs on two yes/no signals.
const TRIGGER_ALARM: Expected = {
  signals: [
    { name: 'trigger', type: 'bool', unit: '' },
    { name: 'alarm', type: 'bool', unit: '' },
  ],
  period: '10ms',
  timelines: [
    {
      id: 'p1', expect: 'pass', length: '1s', why: 'The alarm comes 40 ms after the trigger.',
      steps: [
        { at: '0ms', set: [set('trigger', 0), set('alarm', 0)] },
        { at: '100ms', set: [set('trigger', 1)] },
        { at: '140ms', set: [set('alarm', 1)] },
      ],
    },
    {
      id: 'p2', expect: 'pass', length: '1s', why: 'Nothing happens.',
      steps: [{ at: '0ms', set: [set('trigger', 0), set('alarm', 0)] }],
    },
    {
      id: 'f1', expect: 'fail', length: '1s', why: 'The alarm comes 300 ms after the trigger.',
      steps: [
        { at: '0ms', set: [set('trigger', 0), set('alarm', 0)] },
        { at: '100ms', set: [set('trigger', 1)] },
        { at: '400ms', set: [set('alarm', 1)] },
      ],
    },
  ],
};

const EXACT = 'always (rise(trigger) implies eventually[0ms, 50ms] alarm)';

test('scoring: a draft that gives every expected verdict needs 0 edits', () => {
  const o = scoreDraft(draft('10ms', [bool('trigger'), bool('alarm')], EXACT), TRIGGER_ALARM);
  assert.equal(o.usable, true);
  assert.equal(o.edits, 0);
  assert.equal(o.mapping, 'trigger=trigger, alarm=alarm');
  assert.equal(o.mutant, null);
});

test('scoring: renamed signals are matched, in whichever order they were declared', () => {
  const rule = draft('10ms', [bool('siren'), bool('request')], 'always (rise(request) implies eventually[0ms, 50ms] siren)');
  const o = scoreDraft(rule, TRIGGER_ALARM);
  assert.equal(o.edits, 0);
  assert.equal(o.mapping, 'trigger=request, alarm=siren');
});

test('scoring: a window a little too short is fixed by one change', () => {
  const rule = draft('10ms', [bool('trigger'), bool('alarm')], 'always (rise(trigger) implies eventually[0ms, 30ms] alarm)');
  const o = scoreDraft(rule, TRIGGER_ALARM);
  assert.equal(o.usable, true);
  assert.equal(o.edits, 1);
  assert.match(o.mutant ?? '', /window/);
  assert.equal(o.mapping, 'trigger=trigger, alarm=alarm');
});

test('scoring: a draft that needs two changes is not usable', () => {
  // A one-tick window is three ticks too short, and no single change reaches 40 ms.
  const rule = draft('10ms', [bool('trigger'), bool('alarm')], 'always (rise(trigger) implies eventually[0ms, 10ms] alarm)');
  const o = scoreDraft(rule, TRIGGER_ALARM);
  assert.equal(o.usable, false);
  assert.equal(o.edits, null);
  assert.match(o.detail, /closest: 2 of 3/);
});

test('scoring: the wrong number of signals is not usable', () => {
  const o = scoreDraft(draft('10ms', [bool('trigger'), bool('alarm'), bool('extra')], EXACT), TRIGGER_ALARM);
  assert.equal(o.usable, false);
  assert.match(o.detail, /3 bool signals; the check needs exactly 2/);
  const o2 = scoreDraft(draft('10ms', [bool('trigger'), real('alarm', 'psi')], 'always (rise(trigger) implies eventually[0ms, 50ms] (alarm > 1))'), TRIGGER_ALARM);
  assert.equal(o2.usable, false);
  assert.match(o2.detail, /1 bool signal; the check needs exactly 2/);
});

const PRESSURE: Expected = {
  signals: [
    { name: 'pressure', type: 'real', unit: 'psi' },
    { name: 'alarm', type: 'bool', unit: '' },
  ],
  period: '10ms',
  timelines: [
    {
      id: 'p1', expect: 'pass', length: '1s', why: 'Pressure stays low.',
      steps: [{ at: '0ms', set: [set('pressure', 5), set('alarm', 0)] }],
    },
    {
      id: 'p2', expect: 'pass', length: '1s', why: 'Pressure goes high and the alarm follows 40 ms later.',
      steps: [
        { at: '0ms', set: [set('pressure', 5), set('alarm', 0)] },
        { at: '100ms', set: [set('pressure', 20)] },
        { at: '140ms', set: [set('alarm', 1)] },
      ],
    },
    {
      id: 'f1', expect: 'fail', length: '1s', why: 'Pressure goes high and no alarm comes.',
      steps: [
        { at: '0ms', set: [set('pressure', 5), set('alarm', 0)] },
        { at: '100ms', set: [set('pressure', 20)] },
      ],
    },
  ],
};

const PRESSURE_FORMULA = 'always ((pressure > 15) implies eventually[0ms, 50ms] alarm)';

test('scoring: a number signal must have the expected unit, with no conversion', () => {
  const same = scoreDraft(draft('10ms', [real('line_pressure', 'PSI'), bool('alarm')], PRESSURE_FORMULA.replace('pressure >', 'line_pressure >')), PRESSURE);
  assert.equal(same.edits, 0);
  assert.equal(same.mapping, 'pressure=line_pressure, alarm=alarm');
  const other = scoreDraft(draft('10ms', [real('pressure', 'bar'), bool('alarm')], PRESSURE_FORMULA), PRESSURE);
  assert.equal(other.usable, false);
  assert.match(other.detail, /expected unit/);
});

test('units: spelling variants match, different units do not', () => {
  assert.equal(normalizeUnit('ml/hr'), normalizeUnit(' mL/h '));
  assert.equal(normalizeUnit('Volts'), normalizeUnit('V'));
  assert.notEqual(normalizeUnit('ml/h'), normalizeUnit('l/h'));
  assert.notEqual(normalizeUnit('min'), normalizeUnit('s'));
});

test('scoring: a draft whose period cannot hold the expected runs is not usable', () => {
  // The runs change at 10 ms steps; a 1 s period cannot show that.
  const o = scoreDraft(draft('1s', [bool('trigger'), bool('alarm')], 'always (rise(trigger) implies eventually[0s, 1s] alarm)'), TRIGGER_ALARM);
  assert.equal(o.usable, false);
  assert.match(o.detail, /cannot be run/);
});

// ---- expected.json ----

// Both sets: the first check and the second attempt (sentences.v2.json).
const SETS: [string, string][] = [
  ['sentences.json', 'expected.json'],
  ['sentences.v2.json', 'expected.v2.json'],
];

for (const [sentenceFile, expectedFile] of SETS) test(`${expectedFile} covers every sentence, each with a passing and a failing run`, () => {
  const expected = loadExpected(expectedFile);
  const ids = loadSentences(sentenceFile).map((s) => s.id);
  assert.deepEqual(Object.keys(expected).sort(), [...ids].sort());
  for (const id of ids) {
    const e = expected[id]!;
    assert.ok(e.timelines.length >= 2 && e.timelines.length <= 3, `${id} has ${e.timelines.length} runs`);
    assert.ok(e.timelines.some((t) => t.expect === 'pass'), `${id} has no passing run`);
    assert.ok(e.timelines.some((t) => t.expect === 'fail'), `${id} has no failing run`);
    assert.equal(new Set(e.timelines.map((t) => t.id)).size, e.timelines.length, `${id} repeats a run id`);
    assert.equal(new Set(e.signals.map((s) => s.name)).size, e.signals.length, `${id} repeats a signal name`);
    for (const t of e.timelines) assert.ok(t.why.trim().length > 0, `${id} ${t.id} has no reason`);
  }
});

for (const [, expectedFile] of SETS) test(`${expectedFile}: every run is well formed and fits its stated period`, () => {
  const expected = loadExpected(expectedFile);
  for (const [id, e] of Object.entries(expected)) {
    // A rule that only declares the expected signals; building a trace checks the whole run.
    const rule: Rule = {
      name: id,
      period_us: parseDurationUs(e.period),
      signals: e.signals.map((s) => ({ ...s, description: '' })),
      params: [],
      body: { k: 'const', v: true },
      text: '',
    };
    for (const t of e.timelines) {
      const names = new Map(e.signals.map((s) => [s.name, s.name]));
      assert.doesNotThrow(() => timelineTrace(rule, toTimeline(t, names)), `${id} ${t.id}`);
      assert.ok(timelineTrace(rule, toTimeline(t, names))[e.signals[0]!.name]!.length <= 20_000, `${id} ${t.id} is long`);
    }
  }
});

// ---- the second attempt: 20 new sentences, prompt translate.v2 ----

test('the second set has 20 new sentences from the same two corpora', () => {
  const first = loadSentences();
  const second = loadSentences('sentences.v2.json');
  assert.equal(second.length, 20);
  assert.equal(new Set(second.map((x) => x.id)).size, 20);
  assert.deepEqual(new Set(second.map((x) => x.corpus)), new Set(first.map((x) => x.corpus)));
  const seen = new Set(first.flatMap((x) => [x.id, `${x.corpus} ${x.ref}`, x.text]));
  for (const x of second) {
    assert.ok(!seen.has(x.id) && !seen.has(`${x.corpus} ${x.ref}`) && !seen.has(x.text), `${x.id} is in the first set`);
  }
});

test('translate.v2 is a separate prompt and v1 is still the default', () => {
  const v1 = loadPrompt(TRANSLATE_PROMPT);
  const v2 = loadPrompt(TRANSLATE_PROMPT_V2);
  assert.deepEqual([v1.id, v1.version], ['translate', 1]);
  assert.deepEqual([v2.id, v2.version], ['translate', 2]);
  assert.notEqual(v1.text, v2.text);
  const s = loadSentences('sentences.v2.json')[0]!.text;
  assert.match(fixtureKey(translateRequest(s)), /^translate\.v1\./);
  assert.match(fixtureKey(translateRequest(s, TRANSLATE_PROMPT_V2)), /^translate\.v2\./);
});

// One hand-written rule per new sentence, in the expected file's own signals.
// It shows every set of expected verdicts can be met by a rule as written (0
// edits), so a draft is never asked for something impossible. These were
// written with the expected runs, before any translate.v2 output.
const REFERENCE_V2: Record<string, string> = {
  t01: 'always (not (alarming and bolus_active))',
  t02: 'always (((reservoir_volume < 10) and infusing) implies low_alert)',
  t03: 'always (fault_suspend implies pump_stopped)',
  t04: 'always ((historically[0s, 600s] paused) implies alert)',
  t05: 'always ((historically[0s, 300s] (idle and programming)) implies alert)',
  t06: 'always ((historically[0s, 60s] key_held) implies key_alarm)',
  t07: 'always (eventually[0s, 3600s] cpu_test)',
  t08: 'always (((historically[0s, 90s] (not responding)) or (historically[0s, 90s] (not normal_operation))) implies wd_interrupt)',
  t09: 'always ((battery_life < 15) implies low_battery_alarm)',
  t10: 'always (external_power implies (not low_battery_alarm))',
  t11: 'always ((historically[0s, 3600s] (((not infusing) and (not alarm_active)) and (not key_press))) implies sleep_mode)',
  t12: 'always ((patient_bolus implies (not ccb_delivering)) and ((ccb_in_progress and (not patient_bolus)) implies ccb_delivering))',
  t13: 'always (((historically[0s, 301s] (basal_flow - basal_rate_setting < -0.5)) or (basal_flow <= 0)) implies warning)',
  t14: 'always (pump_stopped implies (not stroke_active))',
  t15: 'always ((pump_temp > 55) implies overheat_alarm)',
  t16: 'always ((downstream_pressure > 10) implies occlusion_alarm)',
  t17: 'always ((door_open and (not pump_stopped)) implies door_alarm)',
  t18: 'always (((reservoir_volume < 0.5) and infusing) implies (empty_alarm and pump_stopped))',
  t19: 'always ((not ice_connected) implies (not alarms_inactivated))',
  t20: 'always (stop_pressed implies ((not alarm_sounding) and (not inactivation_active)))',
};

test('expected.v2.json: a hand-written rule meets every expected verdict for each sentence', () => {
  const expected = loadExpected('expected.v2.json');
  assert.deepEqual(Object.keys(REFERENCE_V2).sort(), Object.keys(expected).sort());
  for (const [id, e] of Object.entries(expected)) {
    const rule = draft(e.period, e.signals.map((x) => ({ ...x, description: '' })), REFERENCE_V2[id]!);
    const o = scoreDraft(rule, e);
    assert.equal(o.edits, 0, `${id}: ${o.detail}`);
  }
});

// The 20 live replies of the second attempt (2026-11-30, prompt translate.v2)
// are committed, so its score can be recomputed with no key and no network.
test('second attempt: replaying the saved live replies gives 15 of 20 (11 as written, 4 with one edit)', async () => {
  const dir = fileURLToPath(new URL('../../evidence/translation-check-v2-replies', import.meta.url));
  const items = await runCheck(loadSentences('sentences.v2.json'), { mode: 'fixture', fixtureDir: dir }, loadExpected('expected.v2.json'), TRANSLATE_PROMPT_V2);
  assert.equal(items.filter((i) => i.skipped).length, 0);
  assert.equal(items.filter((i) => i.stage === 'ok').length, 20);
  const s = score(items);
  assert.deepEqual([s.usable, s.zeroEdits, s.oneEdit, s.go], [15, 11, 4, true]);
  assert.deepEqual(items.filter((i) => !i.outcome.usable).map((i) => i.id), ['t07', 't08', 't13', 't17', 't19']);
});
