// The only place Rulesmith talks to a language model. The model is used at
// authoring time only, to draft a rule file from an English sentence; the
// generated monitor never calls it.
//
// Modes (RULESMITH_AI):
//   fixture  (default) replay a saved reply from fixtures/ai; fail if none exists.
//   live     call the API; needs ANTHROPIC_API_KEY.
//   record   call the API and save the reply as a fixture.
// Tests always run in fixture mode, so they need no key and no network.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_MODEL = 'claude-opus-5-5';
const FIXTURE_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'fixtures', 'ai');

export type AiMode = 'fixture' | 'live' | 'record';

export interface AiRequest {
  promptId: string;
  promptVersion: number;
  system: string;
  user: string;
  // JSON Schema the reply must follow (structured output).
  schema?: Record<string, unknown>;
  maxTokens?: number;
}

export interface AiReply {
  text: string;
  model: string;
  mode: AiMode;
  fixtureKey: string;
}

export interface Fixture {
  key: string;
  promptId: string;
  promptVersion: number;
  model: string;
  // True for hand-written fixtures that stand in for a real reply.
  synthetic: boolean;
  recorded_at: string;
  user: string;
  response_text: string;
}

export class AiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AiError';
  }
}

export function aiMode(env: NodeJS.ProcessEnv = process.env): AiMode {
  const m = env.RULESMITH_AI ?? 'fixture';
  if (m !== 'fixture' && m !== 'live' && m !== 'record') throw new AiError(`RULESMITH_AI must be fixture, live or record (got ${m})`);
  return m;
}

// Same prompt version and same text give the same key, so a changed prompt
// can never silently reuse an old reply.
export function fixtureKey(req: AiRequest): string {
  const h = createHash('sha256').update(req.system).update('\u0000').update(req.user).digest('hex').slice(0, 16);
  return `${req.promptId}.v${req.promptVersion}.${h}`;
}

export interface ClientOptions {
  mode?: AiMode;
  fixtureDir?: string;
  model?: string;
  env?: NodeJS.ProcessEnv;
}

export async function complete(req: AiRequest, opts: ClientOptions = {}): Promise<AiReply> {
  const env = opts.env ?? process.env;
  const mode = opts.mode ?? aiMode(env);
  const dir = opts.fixtureDir ?? FIXTURE_DIR;
  const key = fixtureKey(req);
  const path = join(dir, `${key}.json`);

  if (mode === 'fixture') {
    if (!existsSync(path)) throw new AiError(`no saved reply for ${key}; run with RULESMITH_AI=record and an API key to make one`);
    const f = JSON.parse(readFileSync(path, 'utf8')) as Fixture;
    if (f.key !== key) throw new AiError(`fixture ${path} has key ${f.key}, expected ${key}`);
    return { text: f.response_text, model: f.model, mode, fixtureKey: key };
  }

  const apiKey = env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new AiError('live mode needs ANTHROPIC_API_KEY');
  const model = opts.model ?? env.RULESMITH_MODEL ?? DEFAULT_MODEL;
  const text = await callApi(req, model, apiKey);
  if (mode === 'record') {
    const f: Fixture = {
      key,
      promptId: req.promptId,
      promptVersion: req.promptVersion,
      model,
      synthetic: false,
      recorded_at: new Date().toISOString(),
      user: req.user,
      response_text: text,
    };
    mkdirSync(dir, { recursive: true });
    writeFileSync(path, JSON.stringify(f, null, 2) + '\n');
  }
  return { text, model, mode, fixtureKey: key };
}

async function callApi(req: AiRequest, model: string, apiKey: string): Promise<string> {
  // Loaded on demand so fixture mode never touches the SDK.
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic({ apiKey });
  const stream = client.beta.messages.stream({
    model,
    max_tokens: req.maxTokens ?? 16000,
    // If the main model declines a request, the server retries it on its
    // default fallback model instead of returning a refusal.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    thinking: { type: 'adaptive' },
    output_config: req.schema ? { effort: 'high', format: { type: 'json_schema', schema: req.schema } } : { effort: 'high' },
    system: req.system,
    messages: [{ role: 'user', content: req.user }],
  });
  const msg = await stream.finalMessage();
  if (msg.stop_reason === 'refusal') throw new AiError('the model declined this request');
  if (msg.stop_reason === 'max_tokens') throw new AiError('the reply was cut off at the token limit');
  const text = msg.content
    .filter((b) => b.type === 'text')
    .map((b) => (b as { text: string }).text)
    .join('');
  if (!text) throw new AiError('the reply had no text');
  return text;
}
