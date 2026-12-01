// English sentence -> draft rule file, via the model, then every check that
// does not need a person: the reply is valid JSON, the formula parses and
// type-checks, the monitor fits its memory budget, and each example timeline
// gets the verdict the model said it would.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { complete } from './ai/client.ts';
import type { AiReply, AiRequest, ClientOptions } from './ai/client.ts';
import { analyzeRule } from './analyze.ts';
import type { Analysis } from './analyze.ts';
import type { Rule } from './ir.ts';
import { asRuleSpec, lowerSpec, RULE_SPEC_SCHEMA } from './spec.ts';
import type { RuleSpec } from './spec.ts';
import { checkTimelines } from './timeline.ts';
import type { TimelineResult } from './timeline.ts';

const PROMPT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'prompts');

export interface Prompt {
  id: string;
  version: number;
  text: string;
}

export function loadPrompt(file: string): Prompt {
  // A Windows checkout with core.autocrlf=true hands back CRLF; the prompt text
  // (and so the saved-reply key) must not depend on that.
  const raw = readFileSync(join(PROMPT_DIR, file), 'utf8').replace(/\r\n/g, '\n');
  const sep = raw.indexOf('\n---\n');
  if (sep < 0) throw new Error(`${file} has no header`);
  const head = raw.slice(0, sep);
  const id = /^id:\s*(\S+)$/m.exec(head)?.[1];
  const version = Number(/^version:\s*(\d+)$/m.exec(head)?.[1]);
  if (!id || !Number.isInteger(version)) throw new Error(`${file} header needs id and version`);
  return { id, version, text: raw.slice(sep + 5).trim() };
}

// v1 is the default so the saved replies the tests replay keep their keys.
// v2 states three surface rules the first live check tripped over (name
// length, number-first arithmetic, a unit on every time); see
// evidence/translation-check-v2.txt.
export const TRANSLATE_PROMPT = 'translate.v1.md';
export const TRANSLATE_PROMPT_V2 = 'translate.v2.md';

export function translateUserMessage(sentence: string): string {
  return `Requirement:\n${sentence.trim()}\n`;
}

export type Stage = 'reply' | 'json' | 'shape' | 'formula' | 'budget' | 'timelines' | 'ok';

export interface Translation {
  sentence: string;
  reply: AiReply | null;
  spec: RuleSpec | null;
  rule: Rule | null;
  analysis: Analysis | null;
  timelines: TimelineResult[];
  // The first stage that failed, or 'ok'.
  stage: Stage;
  problem: string | null;
}

// The request for one sentence; also used to find its saved reply.
export function translateRequest(sentence: string, promptFile: string = TRANSLATE_PROMPT): AiRequest {
  const prompt = loadPrompt(promptFile);
  return { promptId: prompt.id, promptVersion: prompt.version, system: prompt.text, user: translateUserMessage(sentence), schema: RULE_SPEC_SCHEMA };
}

export async function translate(sentence: string, opts: ClientOptions = {}, promptFile: string = TRANSLATE_PROMPT): Promise<Translation> {
  const t: Translation = { sentence, reply: null, spec: null, rule: null, analysis: null, timelines: [], stage: 'reply', problem: null };
  try {
    t.reply = await complete(translateRequest(sentence, promptFile), opts);
  } catch (e) {
    t.problem = (e as Error).message;
    return t;
  }
  return checkReply(t, t.reply.text);
}

// Runs the automatic checks on a reply text. Split out so tests can feed replies directly.
export function checkReply(t: Translation, text: string): Translation {
  let json: unknown;
  t.stage = 'json';
  try {
    json = JSON.parse(text);
  } catch (e) {
    t.problem = `reply is not JSON: ${(e as Error).message}`;
    return t;
  }
  t.stage = 'shape';
  try {
    t.spec = asRuleSpec(json);
  } catch (e) {
    t.problem = (e as Error).message;
    return t;
  }
  t.stage = 'formula';
  try {
    t.rule = lowerSpec(t.spec);
  } catch (e) {
    t.problem = (e as Error).message;
    return t;
  }
  t.stage = 'budget';
  try {
    t.analysis = analyzeRule(t.rule);
  } catch (e) {
    t.problem = (e as Error).message;
    return t;
  }
  t.stage = 'timelines';
  try {
    t.timelines = checkTimelines(t.rule, t.spec.timelines);
  } catch (e) {
    t.problem = (e as Error).message;
    return t;
  }
  const pass = t.spec.timelines.filter((x) => x.expect === 'pass').length;
  const fail = t.spec.timelines.length - pass;
  const bad = t.timelines.filter((x) => !x.agrees);
  if (pass < 3 || fail < 3) {
    t.problem = `expected 3 passing and 3 failing timelines, got ${pass} and ${fail}`;
    return t;
  }
  if (bad.length > 0) {
    t.problem = bad
      .map((x) => x.warning ?? `timeline ${x.id} was labeled ${x.expect} but the rule says ${x.got}`)
      .join('; ');
    return t;
  }
  t.stage = 'ok';
  return t;
}
