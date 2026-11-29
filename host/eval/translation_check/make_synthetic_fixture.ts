// Turns a hand-written rule file into a saved model reply for one sentence,
// marked synthetic, so the translation check can run on the Mac without an
// API key. Synthetic fixtures test the plumbing only; they say nothing about
// how well the model translates. Real fixtures come from RULESMITH_AI=record.
//
//   node host/eval/translation_check/make_synthetic_fixture.ts s04 host/eval/translation_check/synthetic/s04.json

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixtureKey } from '../../rulesmith/src/ai/client.ts';
import type { Fixture } from '../../rulesmith/src/ai/client.ts';
import { RULE_SPEC_SCHEMA } from '../../rulesmith/src/spec.ts';
import { loadPrompt, TRANSLATE_PROMPT, translateUserMessage } from '../../rulesmith/src/translate.ts';
import { loadSentences } from './run.ts';

const FIXTURE_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'rulesmith', 'fixtures', 'ai');

const [id, rulePath] = process.argv.slice(2);
if (!id || !rulePath) {
  console.error('usage: make_synthetic_fixture.ts <sentence id> <rule.json>');
  process.exit(2);
}
const sentence = loadSentences().find((s) => s.id === id);
if (!sentence) {
  console.error(`no sentence ${id}`);
  process.exit(2);
}
const prompt = loadPrompt(TRANSLATE_PROMPT);
const user = translateUserMessage(sentence.text);
const key = fixtureKey({ promptId: prompt.id, promptVersion: prompt.version, system: prompt.text, user, schema: RULE_SPEC_SCHEMA });
const fixture: Fixture = {
  key,
  promptId: prompt.id,
  promptVersion: prompt.version,
  model: 'synthetic',
  synthetic: true,
  recorded_at: new Date().toISOString().slice(0, 10),
  user,
  response_text: JSON.stringify(JSON.parse(readFileSync(rulePath, 'utf8'))),
};
mkdirSync(FIXTURE_DIR, { recursive: true });
writeFileSync(join(FIXTURE_DIR, `${key}.json`), JSON.stringify(fixture, null, 2) + '\n');
console.log(`wrote ${key}.json`);
