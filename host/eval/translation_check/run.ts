// Day-1 kill check: can the model turn real pump requirements into rule files
// that are usable with at most one edit? Run it live on the Windows machine:
//
//   RULESMITH_AI=record ANTHROPIC_API_KEY=... node host/eval/translation_check/run.ts
//
// It drafts a rule from each of the 20 sentences in sentences.json, applies
// every automatic check, and then scores each draft with no human judgment.
// expected.json holds two or three hand-written example runs per sentence,
// each with the verdict a correct rule must give. They were committed before
// any live run and must not change after the model's output has been seen.
//
// A draft is usable with 0 edits when, for some one-to-one match of its signals
// to the expected ones (same type, same unit for number signals), it gives every
// expected verdict. It is usable with 1 edit when one small change to its
// formula (one of the changes mutate.ts tries: a window one tick longer, ">"
// for ">=", "or" for "and"...) gives every expected verdict. Anything else is
// not usable. The run prints which match and which change were used so a reader
// can check the claim.
//
// GO when at least 10 of the 20 are usable with at most one edit, STOP
// otherwise. STOP means the English-input half of the project is cut and rules
// are written by hand in the formula language.
//
// out/review.md and out/review.json are notes for a person who wants to read
// the drafts; they do not feed the score.
//
// Options, all optional; with none the run is the first check exactly as before:
//   --sentences FILE  --expected FILE   another sentence set (files in this folder)
//   --prompt FILE                       another prompt (file in host/rulesmith/prompts)
//   --fixtures DIR                      where replies are saved and replayed
//   --resume                            with RULESMITH_AI=record: replay the replies already
//                                       in DIR and call the model only for the missing ones,
//                                       so a dropped connection never costs a second full run
//   --only id,id   --out DIR
// The second attempt (2026-11-30) is:
//   RULESMITH_AI=record node host/eval/translation_check/run.ts --sentences sentences.v2.json //     --expected expected.v2.json --prompt translate.v2.md --fixtures evidence/translation-check-v2-replies --resume

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { aiMode, fixtureKey } from '../../rulesmith/src/ai/client.ts';
import type { ClientOptions } from '../../rulesmith/src/ai/client.ts';
import { analyzeExpr } from '../../rulesmith/src/analyze.ts';
import type { Rule } from '../../rulesmith/src/ir.ts';
import type { Trace } from '../../rulesmith/src/evaluate.ts';
import { checkRule } from '../../rulesmith/src/evaluate.ts';
import { mutants } from '../../rulesmith/src/mutate.ts';
import type { StepSpec, TimelineSpec } from '../../rulesmith/src/spec.ts';
import { timelineTrace } from '../../rulesmith/src/timeline.ts';
import { translate, TRANSLATE_PROMPT, translateRequest } from '../../rulesmith/src/translate.ts';
import type { Stage } from '../../rulesmith/src/translate.ts';

const HERE = dirname(fileURLToPath(import.meta.url));

// The bar from docs/build-plan.md: half the sentences usable with one edit or less.
export const PASS_COUNT = 10;
export const MAX_EDITS = 1;

export interface Sentence {
  id: string;
  corpus: string;
  ref: string;
  difficulty: string;
  text: string;
}

export function loadSentences(file: string = 'sentences.json'): Sentence[] {
  const raw = JSON.parse(readFileSync(join(HERE, file), 'utf8')) as { sentences: Sentence[] };
  return raw.sentences;
}

// What expected.json holds for one sentence.
export interface ExpectedSignal {
  name: string;
  type: 'bool' | 'real';
  unit: string;
}

export interface ExpectedTimeline {
  id: string;
  expect: 'pass' | 'fail';
  why: string;
  length: string;
  steps: StepSpec[];
}

export interface Expected {
  signals: ExpectedSignal[];
  // The finest time step the example runs use.
  period: string;
  timelines: ExpectedTimeline[];
}

export function loadExpected(file: string = 'expected.json'): Record<string, Expected> {
  const raw = JSON.parse(readFileSync(join(HERE, file), 'utf8')) as { sentences: Record<string, Expected> };
  return raw.sentences;
}

// An expected run in the rule-file timeline format, with its signals renamed
// to the draft's names.
export function toTimeline(tl: ExpectedTimeline, rename: ReadonlyMap<string, string>): TimelineSpec {
  return {
    id: tl.id,
    expect: tl.expect,
    boundary: false,
    note: tl.why,
    length: tl.length,
    steps: tl.steps.map((st) => ({
      at: st.at,
      set: st.set.map((kv) => ({ signal: rename.get(kv.signal) ?? kv.signal, value: kv.value })),
    })),
  };
}

export interface Outcome {
  usable: boolean;
  // 0: the draft as written; 1: after one small change; null: not usable.
  edits: 0 | 1 | null;
  // Which draft signal stood for which expected one, as "expected=draft, ...".
  mapping: string | null;
  // The one change that made it usable, when edits is 1.
  mutant: string | null;
  detail: string;
}

const NOT_USABLE = (detail: string): Outcome => ({ usable: false, edits: null, mapping: null, mutant: null, detail });

// Spelling variants only; there is no conversion between units (ml/h is not l/h).
const UNIT_WORDS: Record<string, string> = {
  hr: 'h', hour: 'h', hours: 'h',
  sec: 's', second: 's', seconds: 's',
  minute: 'min', minutes: 'min',
  volt: 'v', volts: 'v',
};

export function normalizeUnit(unit: string): string {
  return unit
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .split('/')
    .map((part) => UNIT_WORDS[part] ?? part)
    .join('/');
}

function label(map: ReadonlyMap<string, string>): string {
  return [...map].map(([e, d]) => `${e}=${d}`).join(', ');
}

// Every one-to-one match of the expected signals to the draft's that respects
// type, and unit for number signals (yes/no signals have no unit). A string
// means no match exists, and says why.
function findMappings(rule: Rule, expected: Expected): Map<string, string>[] | string {
  for (const type of ['bool', 'real'] as const) {
    const want = expected.signals.filter((s) => s.type === type).length;
    const have = rule.signals.filter((s) => s.type === type).length;
    if (want !== have) {
      return `the draft has ${have} ${type} signal${have === 1 ? '' : 's'}; the check needs exactly ${want}`;
    }
  }
  const out: Map<string, string>[] = [];
  const used = new Set<string>();
  const current = new Map<string, string>();
  const assign = (i: number): void => {
    if (i === expected.signals.length) {
      out.push(new Map(current));
      return;
    }
    const e = expected.signals[i]!;
    for (const d of rule.signals) {
      if (d.type !== e.type || used.has(d.name)) continue;
      if (e.type === 'real' && normalizeUnit(d.unit) !== normalizeUnit(e.unit)) continue;
      used.add(d.name);
      current.set(e.name, d.name);
      assign(i + 1);
      current.delete(e.name);
      used.delete(d.name);
    }
  };
  assign(0);
  if (out.length === 0) {
    const reals = rule.signals.filter((s) => s.type === 'real').map((s) => `${s.name} in "${s.unit}"`);
    const want = expected.signals.filter((s) => s.type === 'real').map((s) => `${s.name} in "${s.unit}"`);
    return `no draft number signal has the expected unit (draft: ${reals.join(', ')}; expected: ${want.join(', ')})`;
  }
  return out;
}

// The expected runs as traces of the draft's signals; a string when one cannot be built.
function buildTraces(rule: Rule, expected: Expected, map: ReadonlyMap<string, string>): Trace[] | string {
  try {
    return expected.timelines.map((tl) => timelineTrace(rule, toTimeline(tl, map)));
  } catch (e) {
    return (e as Error).message;
  }
}

// How many expected runs get the expected verdict from this formula body. A run
// too short for the formula's look-ahead decides nothing, so it never agrees.
function agreeing(rule: Rule, body: Rule['body'], traces: Trace[], expected: Expected, stopAtMiss: boolean): number {
  const delay = analyzeExpr(body).delay;
  const r: Rule = { ...rule, body };
  let ok = 0;
  for (let i = 0; i < traces.length; i++) {
    const v = checkRule(r, traces[i]!, delay);
    const got = v.holds ? 'pass' : 'fail';
    if (v.decided > 0 && got === expected.timelines[i]!.expect) ok++;
    else if (stopAtMiss) return ok;
  }
  return ok;
}

// The mechanical score for one draft. Pure: the same draft and expectations
// always give the same answer.
export function scoreDraft(rule: Rule, expected: Expected): Outcome {
  const total = expected.timelines.length;
  const found = findMappings(rule, expected);
  if (typeof found === 'string') return NOT_USABLE(found);

  let best: { count: number; map: string } | null = null;
  let runProblem: string | null = null;
  for (const map of found) {
    const traces = buildTraces(rule, expected, map);
    if (typeof traces === 'string') {
      runProblem ??= traces;
      continue;
    }
    const n = agreeing(rule, rule.body, traces, expected, false);
    if (n === total) {
      return { usable: true, edits: 0, mapping: label(map), mutant: null, detail: `all ${total} expected verdicts match as written` };
    }
    if (best === null || n > best.count) best = { count: n, map: label(map) };
  }
  if (best === null) return NOT_USABLE(`the example runs cannot be run on this draft: ${runProblem}`);

  const tries = mutants(rule);
  for (const map of found) {
    const traces = buildTraces(rule, expected, map);
    if (typeof traces === 'string') continue;
    for (const m of tries) {
      if (agreeing(rule, m.body, traces, expected, true) === total) {
        return { usable: true, edits: 1, mapping: label(map), mutant: m.description, detail: `all ${total} expected verdicts match after one change: ${m.description}` };
      }
    }
  }
  return NOT_USABLE(
    `no signal match gives all ${total} expected verdicts (closest: ${best.count} of ${total} with ${best.map}); none of ${tries.length} one-change variants does either`,
  );
}

export interface ReviewItem {
  id: string;
  text: string;
  stage: Stage;
  problem: string | null;
  // Saved reply missing (fixture mode only); not counted as a model failure, but not usable either.
  skipped: boolean;
  formula: string | null;
  assumptions: string[];
  params: { name: string; value: string; source: string }[];
  // The model's own example runs and what its rule says about them (notes for a reader).
  timelines: { id: string; expect: string; got: string; agrees: boolean; note: string }[];
  outcome: Outcome;
}

// optsFor, when given, picks the client options sentence by sentence (used by --resume).
export async function runCheck(
  sentences: Sentence[],
  opts: ClientOptions = {},
  expected: Record<string, Expected> = loadExpected(),
  promptFile: string = TRANSLATE_PROMPT,
  optsFor?: (s: Sentence) => ClientOptions,
): Promise<ReviewItem[]> {
  const items: ReviewItem[] = [];
  for (const s of sentences) {
    const exp = expected[s.id];
    if (!exp) throw new Error(`the expected file has no entry for ${s.id}`);
    const t = await translate(s.text, optsFor ? optsFor(s) : opts, promptFile);
    const skipped = t.stage === 'reply' && (t.problem ?? '').startsWith('no saved reply');
    let outcome: Outcome;
    if (skipped) outcome = NOT_USABLE('no saved reply (fixture mode)');
    else if (t.stage !== 'ok' || !t.rule) outcome = NOT_USABLE(`stopped at the ${t.stage} check: ${t.problem}`);
    else outcome = scoreDraft(t.rule, exp);
    items.push({
      id: s.id,
      text: s.text,
      stage: t.stage,
      problem: t.problem,
      skipped,
      formula: t.spec?.formula ?? null,
      assumptions: t.spec?.assumptions ?? [],
      params: (t.spec?.params ?? []).map((p) => ({ name: p.name, value: p.value, source: p.source })),
      timelines: t.timelines.map((r) => {
        const tl = t.spec!.timelines.find((x) => x.id === r.id)!;
        return { id: r.id, expect: r.expect, got: r.got, agrees: r.agrees, note: tl.note };
      }),
      outcome,
    });
  }
  return items;
}

export function outcomeText(o: Outcome): string {
  if (!o.usable) return `not usable: ${o.detail}`;
  const how = o.edits === 0 ? 'usable with 0 edits' : `usable with 1 edit (${o.mutant})`;
  return `${how}; signals ${o.mapping}`;
}

export function reviewMarkdown(items: ReviewItem[]): string {
  const lines = [
    '# Translation check: drafts',
    '',
    'Notes for reading the drafts. The score does not come from this sheet; it comes from expected.json (see run.ts).',
    '',
  ];
  for (const it of items) {
    lines.push(`## ${it.id}`, '', `> ${it.text}`, '', `Score: ${outcomeText(it.outcome)}`, '');
    if (it.skipped) continue;
    lines.push(`Automatic checks: ${it.stage === 'ok' ? 'all passed' : `stopped at ${it.stage}: ${it.problem}`}`, '');
    if (it.formula) lines.push('```', it.formula, '```', '');
    for (const p of it.params) lines.push(`- ${p.name} = ${p.value} (${p.source})`);
    for (const a of it.assumptions) lines.push(`- Assumes: ${a}`);
    for (const tl of it.timelines) lines.push(`- Timeline ${tl.id} (${tl.expect}${tl.agrees ? '' : `, rule says ${tl.got}`}): ${tl.note}`);
    lines.push('');
  }
  return lines.join('\n');
}

export interface Score {
  usable: number;
  zeroEdits: number;
  oneEdit: number;
  total: number;
  go: boolean;
}

export function score(items: ReviewItem[]): Score {
  const usable = items.filter((i) => i.outcome.usable && i.outcome.edits !== null && i.outcome.edits <= MAX_EDITS);
  return {
    usable: usable.length,
    zeroEdits: usable.filter((i) => i.outcome.edits === 0).length,
    oneEdit: usable.filter((i) => i.outcome.edits === 1).length,
    total: items.length,
    go: usable.length >= PASS_COUNT,
  };
}

async function main(argv: string[]): Promise<number> {
  const onlyAt = argv.indexOf('--only');
  const only = onlyAt >= 0 ? new Set((argv[onlyAt + 1] ?? '').split(',')) : null;
  const outAt = argv.indexOf('--out');
  const outDir = outAt >= 0 ? argv[outAt + 1]! : join(HERE, 'out');
  const flag = (name: string): string | undefined => {
    const at = argv.indexOf(name);
    return at >= 0 ? argv[at + 1] : undefined;
  };
  const promptFile = flag('--prompt') ?? TRANSLATE_PROMPT;
  const fixtures = flag('--fixtures');
  const opts: ClientOptions = fixtures ? { fixtureDir: resolve(fixtures) } : {};
  const sentences = loadSentences(flag('--sentences')).filter((s) => only === null || only.has(s.id));
  // --resume: a reply already on disk is replayed, never asked for again.
  let calls = 0;
  let optsFor: ((s: Sentence) => ClientOptions) | undefined;
  if (argv.includes('--resume')) {
    if (!fixtures) throw new Error('--resume needs --fixtures');
    const mode = aiMode();
    optsFor = (s) => {
      const saved = existsSync(join(opts.fixtureDir!, `${fixtureKey(translateRequest(s.text, promptFile))}.json`));
      if (!saved && mode !== 'fixture') calls++;
      return { ...opts, mode: saved ? 'fixture' : mode };
    };
  }
  const items = await runCheck(sentences, opts, loadExpected(flag('--expected')), promptFile, optsFor);
  if (optsFor) console.log(`model calls made in this run: ${calls}; replies replayed from disk: ${items.length - calls}`);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'review.json'), JSON.stringify(items, null, 2) + '\n');
  writeFileSync(join(outDir, 'review.md'), reviewMarkdown(items));
  for (const it of items) console.log(`${it.id}  ${outcomeText(it.outcome)}`);
  const ok = items.filter((i) => i.stage === 'ok').length;
  const skipped = items.filter((i) => i.skipped).length;
  const s = score(items);
  console.log(`${ok} of ${items.length} passed every automatic check; ${skipped} had no saved reply. Drafts: ${join(outDir, 'review.md')}`);
  console.log(
    `${s.usable} of ${s.total} usable with at most ${MAX_EDITS} edit (${s.zeroEdits} with none, ${s.oneEdit} with one; need ${PASS_COUNT}): ${s.go ? 'GO' : 'STOP'}`,
  );
  return s.go ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e: unknown) => {
      console.error((e as Error).message);
      process.exit(1);
    },
  );
}
