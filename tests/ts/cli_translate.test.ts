// `rulesmith translate` with --prompt, --fixtures and --out: the demo rule is
// drafted from the saved live reply for sentence t16 of the second
// translation check, with no model call (docs/windows-runbook.md step 9).

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { analyzeRule } from '../../host/rulesmith/src/analyze.ts';
import { asRuleSpec, lowerSpec } from '../../host/rulesmith/src/spec.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CLI = join(ROOT, 'host/rulesmith/src/cli.ts');
const SENTENCE = 'A downstream occlusion alarm shall be triggered if the pump senses a downstream (patient side) occlusion exceeding Pdo = 10 psi.';

function cli(args: string[]) {
  return spawnSync(process.execPath, [...process.execArgv, '--no-warnings', CLI, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, RULESMITH_AI: 'fixture', ANTHROPIC_API_KEY: '' },
  });
}

test('translate replays the saved reply for the demo sentence and writes the rule file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rulesmith-cli-'));
  try {
    const out = join(dir, 'rule.json');
    const res = cli(['translate', SENTENCE, '--prompt', 'translate.v2.md', '--fixtures', 'evidence/translation-check-v2-replies', '--out', out]);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /saved reply replayed, no model call/);
    assert.match(res.stdout, /^rule {4}downstream_occlusion_alarm, period 10ms$/m);
    assert.match(res.stdout, /^limit {3}alarm_latency = 1s \(assumed\)$/m);
    assert.match(res.stdout, /looks ahead 100 ticks, monitor state 116 bytes, 6 of 6 example timelines/);
    const rule = lowerSpec(asRuleSpec(JSON.parse(readFileSync(out, 'utf8'))));
    assert.equal(rule.name, 'downstream_occlusion_alarm');
    assert.deepEqual(rule.signals.map((s) => s.name), ['downstream_pressure', 'occlusion_alarm']);
    assert.equal(analyzeRule(rule).delay, 100);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('translate with the default prompt has no saved reply for that sentence and says so', () => {
  const res = cli(['translate', SENTENCE]);
  assert.equal(res.status, 1);
  assert.match(res.stderr, /no saved reply for translate\.v1\./);
});
