// The full RTAMT comparison: 10,000 cases per check, run as chunks in child
// processes, each under a hard time limit, with the whole run under another.
// Results go to evidence/diff-full.txt one chunk at a time, so a run that is
// stopped still leaves a record of how far it got.
//
//   node tests/ts/diff_full.ts                      run every check
//   node tests/ts/diff_full.ts --chunk CHECK FROM TO  run one chunk, print its tally as JSON
//
// Settings (environment): RULESMITH_DIFF_TRACES (10000), RULESMITH_DIFF_CHUNK
// (1000), RULESMITH_DIFF_CHUNK_MIN (20), RULESMITH_DIFF_CAP_MIN (150),
// RULESMITH_DIFF_OUT (evidence/diff-full.txt).

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addTally, CHECKS, emptyTally, RANDOM, runCheck, type Tally } from './differential.ts';
import { ORACLE_TIMEOUT_MS, PYTHON } from './oracle.ts';

const SELF = fileURLToPath(import.meta.url);
const ROOT = resolve(dirname(SELF), '../..');

function chunkMain(check: string, from: number, to: number): void {
  const tally = runCheck(check, from, to, (line) => process.stderr.write(`[diff] ${line}\n`));
  process.stdout.write(`${JSON.stringify(tally)}\n`);
}

function envNumber(name: string, fallback: number): number {
  const v = Number(process.env[name] ?? fallback);
  if (!Number.isFinite(v) || v <= 0) throw new Error(`${name} must be a positive number`);
  return v;
}

function versions(): string {
  const py = spawnSync(PYTHON, ['-I', '-c', 'import importlib.metadata as m, platform; print(platform.python_version(), m.version("rtamt"))'], { encoding: 'utf8' });
  const [pyv, rtv] = (py.stdout ?? '').trim().split(' ');
  const git = spawnSync('git', ['-C', ROOT, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' });
  const dirty = spawnSync('git', ['-C', ROOT, 'status', '--porcelain', '--untracked-files=no'], { encoding: 'utf8' });
  return `node ${process.version}, python ${pyv}, rtamt ${rtv}, commit ${git.stdout.trim()}${dirty.stdout.trim() ? ' (with uncommitted changes)' : ''}`;
}

function driverMain(): number {
  const total = envNumber('RULESMITH_DIFF_TRACES', 10000);
  const chunk = envNumber('RULESMITH_DIFF_CHUNK', 1000);
  const chunkMs = envNumber('RULESMITH_DIFF_CHUNK_MIN', 20) * 60_000;
  const capMs = envNumber('RULESMITH_DIFF_CAP_MIN', 150) * 60_000;
  const out = resolve(ROOT, process.env.RULESMITH_DIFF_OUT ?? 'evidence/diff-full.txt');
  mkdirSync(dirname(out), { recursive: true });
  const start = Date.now();
  const say = (line: string): void => {
    appendFileSync(out, `${line}\n`);
    process.stdout.write(`${line}\n`);
  };
  writeFileSync(out, '');
  say(`Rulesmith differential check against RTAMT, started ${new Date(start).toISOString()}`);
  say(`${total} cases per check, chunks of ${chunk}; limits: ${ORACLE_TIMEOUT_MS / 1000} s per oracle call, ${chunkMs / 60_000} min per chunk, ${capMs / 60_000} min in all`);
  say(versions());
  say('');
  const totals = new Map<string, Tally>();
  let failed = '';
  outer: for (const check of CHECKS) {
    let sum = emptyTally();
    for (let from = 0; from < total; from += chunk) {
      const to = Math.min(total, from + chunk);
      const left = capMs - (Date.now() - start);
      if (left <= 0) {
        failed = `stopped: the ${capMs / 60_000} min limit for the whole run was reached before ${check} ${from}..${to - 1}`;
        break outer;
      }
      const t0 = Date.now();
      const res = spawnSync(process.execPath, ['--no-warnings', SELF, '--chunk', check, String(from), String(to)], {
        cwd: ROOT,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'inherit'],
        timeout: Math.min(chunkMs, left),
        killSignal: 'SIGKILL',
      });
      const secs = ((Date.now() - t0) / 1000).toFixed(1);
      if (res.error && (res.error as NodeJS.ErrnoException).code === 'ETIMEDOUT') {
        failed = `FAILED: ${check} ${from}..${to - 1} passed its time limit after ${secs} s`;
        break outer;
      }
      if (res.status !== 0) {
        failed = `FAILED: ${check} ${from}..${to - 1} exited with ${res.status ?? res.signal} after ${secs} s (the error is printed above)`;
        break outer;
      }
      const t = JSON.parse(res.stdout.trim().split('\n').at(-1)!) as Tally;
      assert.equal(t.cases, to - from, `${check} ${from}..${to - 1}: chunk reported ${t.cases} cases`);
      sum = addTally(sum, t);
      say(`${check} ${from}..${to - 1}: ${t.instants} instants agree, ${t.ties} ties skipped${check === RANDOM ? '' : `, ${t.passing} pass / ${t.failing} fail`} (${secs} s)`);
    }
    totals.set(check, sum);
  }
  say('');
  for (const [check, t] of totals) {
    const kind = check === RANDOM ? 'formulas' : 'traces';
    say(`TOTAL ${check}: ${t.cases} ${kind}, ${t.instants} instants agree, 0 disagree, ${t.ties} ties skipped${check === RANDOM ? '' : `; ${t.passing} traces satisfy the rule, ${t.failing} break it`}`);
  }
  const mins = ((Date.now() - start) / 60_000).toFixed(1);
  if (failed) {
    say(`${failed} (${mins} min)`);
    return 1;
  }
  for (const check of CHECKS) {
    const t = totals.get(check)!;
    if (check !== RANDOM && (t.failing <= total * 0.05 || t.passing <= total * 0.05)) {
      say(`FAILED: ${check} has too few passing or failing traces for a strong check (${mins} min)`);
      return 1;
    }
  }
  say(`DONE: every check agreed with RTAMT on ${total} cases (${mins} min)`);
  return 0;
}

const args = process.argv.slice(2);
if (args[0] === '--chunk') {
  const [, check, from, to] = args;
  chunkMain(check!, Number(from), Number(to));
} else {
  process.exitCode = driverMain();
}
