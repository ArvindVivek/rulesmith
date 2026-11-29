// Day-1 kill check: can the model turn real pump requirements into rule files
// a person accepts with at most one edit? Run it live on the Windows machine:
//
//   RULESMITH_AI=record ANTHROPIC_API_KEY=... node host/eval/translation_check/run.ts
//
// It runs the 20 sentences in sentences.json, applies every automatic check,
// and writes out/review.json and out/review.md. The owner then reads each
// draft and writes into review.json, for each sentence, how many edits it
// needed ("edits": 0, 1, 2 ...). Finally:
//
//   node host/eval/translation_check/run.ts --score out/review.json
//
// prints GO when at least 10 of the 20 pass every automatic check and need at
// most one edit, and STOP otherwise. STOP means the English-input half of the
// project is cut and rules are written by hand in the formula language.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ClientOptions } from '../../rulesmith/src/ai/client.ts';
import { translate } from '../../rulesmith/src/translate.ts';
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

export interface ReviewItem {
  id: string;
  text: string;
  stage: Stage;
  problem: string | null;
  // Saved reply missing (fixture mode only); not counted as a model failure.
  skipped: boolean;
  formula: string | null;
  assumptions: string[];
  params: { name: string; value: string; source: string }[];
  timelines: { id: string; expect: string; got: string; agrees: boolean; note: string }[];
  // Filled in by the owner after reading the draft.
  edits: number | null;
}

export function loadSentences(): Sentence[] {
  const raw = JSON.parse(readFileSync(join(HERE, 'sentences.json'), 'utf8')) as { sentences: Sentence[] };
  return raw.sentences;
}

export async function runCheck(sentences: Sentence[], opts: ClientOptions = {}): Promise<ReviewItem[]> {
  const items: ReviewItem[] = [];
  for (const s of sentences) {
    const t = await translate(s.text, opts);
    items.push({
      id: s.id,
      text: s.text,
      stage: t.stage,
      problem: t.problem,
      skipped: t.stage === 'reply' && (t.problem ?? '').startsWith('no saved reply'),
      formula: t.spec?.formula ?? null,
      assumptions: t.spec?.assumptions ?? [],
      params: (t.spec?.params ?? []).map((p) => ({ name: p.name, value: p.value, source: p.source })),
      timelines: t.timelines.map((r) => {
        const tl = t.spec!.timelines.find((x) => x.id === r.id)!;
        return { id: r.id, expect: r.expect, got: r.got, agrees: r.agrees, note: tl.note };
      }),
      edits: null,
    });
  }
  return items;
}

export function reviewMarkdown(items: ReviewItem[]): string {
  const lines = ['# Translation check: review sheet', '', 'For each sentence, read the draft and record in review.json how many edits it needed.', ''];
  for (const it of items) {
    lines.push(`## ${it.id}`, '', `> ${it.text}`, '');
    if (it.skipped) {
      lines.push('No saved reply; run live to fill this in.', '');
      continue;
    }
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
  reviewed: number;
  total: number;
  go: boolean;
  unreviewed: string[];
}

export function score(items: ReviewItem[]): Score {
  const unreviewed = items.filter((i) => !i.skipped && i.stage === 'ok' && i.edits === null).map((i) => i.id);
  const usable = items.filter((i) => i.stage === 'ok' && i.edits !== null && i.edits <= MAX_EDITS).length;
  const reviewed = items.filter((i) => i.edits !== null).length;
  return { usable, reviewed, total: items.length, go: usable >= PASS_COUNT, unreviewed };
}

async function main(argv: string[]): Promise<number> {
  const scoreAt = argv.indexOf('--score');
  if (scoreAt >= 0) {
    const file = argv[scoreAt + 1];
    if (!file) throw new Error('--score needs the path to review.json');
    const s = score(JSON.parse(readFileSync(file, 'utf8')) as ReviewItem[]);
    if (s.unreviewed.length > 0) console.log(`not yet reviewed: ${s.unreviewed.join(', ')}`);
    console.log(`${s.usable} of ${s.total} usable with at most ${MAX_EDITS} edit (need ${PASS_COUNT}): ${s.go ? 'GO' : 'STOP'}`);
    return s.go ? 0 : 1;
  }
  const onlyAt = argv.indexOf('--only');
  const only = onlyAt >= 0 ? new Set((argv[onlyAt + 1] ?? '').split(',')) : null;
  const outAt = argv.indexOf('--out');
  const outDir = outAt >= 0 ? argv[outAt + 1]! : join(HERE, 'out');
  const sentences = loadSentences().filter((s) => only === null || only.has(s.id));
  const items = await runCheck(sentences);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'review.json'), JSON.stringify(items, null, 2) + '\n');
  writeFileSync(join(outDir, 'review.md'), reviewMarkdown(items));
  const ok = items.filter((i) => i.stage === 'ok').length;
  const skipped = items.filter((i) => i.skipped).length;
  console.log(`${ok} of ${items.length} passed every automatic check; ${skipped} had no saved reply. Review sheet: ${join(outDir, 'review.md')}`);
  return 0;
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
