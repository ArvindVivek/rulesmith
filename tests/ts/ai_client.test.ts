import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { AiError, aiMode, complete, DEFAULT_MODEL, fixtureKey, type AiRequest, type Fixture } from '../../host/rulesmith/src/ai/client.ts';

const req: AiRequest = { promptId: 'demo', promptVersion: 3, system: 'You answer in JSON.', user: 'Requirement:\nhello\n' };

test('the default model and mode', () => {
  assert.equal(DEFAULT_MODEL, 'claude-opus-5-5');
  assert.equal(aiMode({}), 'fixture');
  assert.equal(aiMode({ RULESMITH_AI: 'live' }), 'live');
  assert.throws(() => aiMode({ RULESMITH_AI: 'sometimes' }), AiError);
});

test('fixture keys change with the prompt version and text, and nothing else', () => {
  const k = fixtureKey(req);
  assert.match(k, /^demo\.v3\.[0-9a-f]{16}$/);
  assert.equal(fixtureKey({ ...req, maxTokens: 5 }), k);
  assert.notEqual(fixtureKey({ ...req, promptVersion: 4 }), k);
  assert.notEqual(fixtureKey({ ...req, user: req.user + ' ' }), k);
  assert.notEqual(fixtureKey({ ...req, system: req.system + ' ' }), k);
  // Moving text between system and user changes the key too.
  assert.notEqual(fixtureKey({ ...req, system: 'a', user: 'b' }), fixtureKey({ ...req, system: 'a\u0000', user: 'b'.slice(1) }));
});

test('fixture mode replays the saved reply and never needs a key', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rulesmith-fx-'));
  const key = fixtureKey(req);
  const f: Fixture = {
    key,
    promptId: 'demo',
    promptVersion: 3,
    model: 'synthetic',
    synthetic: true,
    recorded_at: '2026-11-28T00:00:00Z',
    user: req.user,
    response_text: '{"ok":true}',
  };
  writeFileSync(join(dir, `${key}.json`), JSON.stringify(f));
  const reply = await complete(req, { mode: 'fixture', fixtureDir: dir, env: {} });
  assert.deepEqual(reply, { text: '{"ok":true}', model: 'synthetic', mode: 'fixture', fixtureKey: key });
});

test('a missing fixture is a clear error', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rulesmith-fx-'));
  await assert.rejects(complete(req, { mode: 'fixture', fixtureDir: dir, env: {} }), /no saved reply for demo\.v3\./);
});

test('a fixture saved under the wrong name is refused', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rulesmith-fx-'));
  writeFileSync(join(dir, `${fixtureKey(req)}.json`), JSON.stringify({ key: 'demo.v3.0000000000000000', response_text: 'x', model: 'm' }));
  await assert.rejects(complete(req, { mode: 'fixture', fixtureDir: dir, env: {} }), /expected demo\.v3\./);
});

test('live mode without a key fails before any network call', async () => {
  await assert.rejects(complete(req, { mode: 'live', env: {} }), /needs ANTHROPIC_API_KEY/);
  await assert.rejects(complete(req, { mode: 'record', env: {} }), /needs ANTHROPIC_API_KEY/);
});
