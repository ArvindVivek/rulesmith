// Host-built against QNX-built generated C, verdict for verdict.
//
// The generated monitors are compiled twice from the same files: once with the
// host compiler and once with qcc for QNX 8.0 x86_64, both with -O2
// -ffp-contract=off (the flags `make test-c` and `make qnx` use). The same
// traces are replayed through tests/c/replay_main.c on this machine and on the
// QNX guest (over ssh), and the two verdict strings must be the same byte for
// byte: one letter per tick, P (pending), S (holds) or V (broken). The
// TypeScript streaming monitor, which `make diff-full` compares with RTAMT, is
// run on the same traces as a third opinion.
//
//   node tests/ts/qnx_equiv.ts            10,000 traces per rule, 100 per formula
//
// Trace sets:
//   - the three rule files, on the very traces `make diff-full` gives RTAMT
//     (same seeds: tests/ts/differential.ts caseRng);
//   - the rule drafted by the model from a real requirement (the pinned reply
//     for sentence t16 in evidence/translation-check-v2-replies);
//   - the 300 random formulas and 4 hand-written ones of codegen.test.ts.
//
// Settings (environment): RULESMITH_EQUIV_TRACES (10000),
// RULESMITH_EQUIV_FORMULA_TRACES (100), RULESMITH_EQUIV_OUT
// (evidence/qnx-equivalence.txt), RULESMITH_QNX_SSH (the ssh command that
// reaches the guest), RULESMITH_QNX_DIR (/data/rs, a writable folder there),
// QCC (qcc), CC (cc).

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, type Hash } from 'node:crypto';
import { appendFileSync, closeSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeRule } from '../../host/rulesmith/src/analyze.ts';
import { emitRule, emitTable } from '../../host/rulesmith/src/codegen.ts';
import type { Trace } from '../../host/rulesmith/src/evaluate.ts';
import type { Expr, Rule } from '../../host/rulesmith/src/ir.ts';
import { OnlineMonitor } from '../../host/rulesmith/src/online.ts';
import { toRtamt } from '../../host/rulesmith/src/rtamt.ts';
import { asRuleSpec, lowerSpec } from '../../host/rulesmith/src/spec.ts';
import { caseRng } from './differential.ts';
import { GEN_SIGNALS, randomExpr, randomTrace } from './gen.ts';
import { rng } from './helpers.ts';
import { ruleTrace } from './oracle.ts';

const SELF = fileURLToPath(import.meta.url);
const ROOT = resolve(dirname(SELF), '../..');
const WORK = join(ROOT, 'build', 'qnx-equiv');
const FLAGS = ['-Wall', '-Wextra', '-Werror', '-O2', '-ffp-contract=off', `-I${join(ROOT, 'target/core')}`];
const DRAFTED_REPLY = 'evidence/translation-check-v2-replies/translate.v2.0c2e7343c33747f3.json';

function envNumber(name: string, fallback: number): number {
  const v = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(v) || v <= 0) throw new Error(`${name} must be a positive whole number`);
  return v;
}

const TRACES = envNumber('RULESMITH_EQUIV_TRACES', 10000);
const FORMULA_TRACES = envNumber('RULESMITH_EQUIV_FORMULA_TRACES', 100);
const OUT = resolve(ROOT, process.env.RULESMITH_EQUIV_OUT ?? 'evidence/qnx-equivalence.txt');
const SSH = (
  process.env.RULESMITH_QNX_SSH ??
  `ssh -p 2304 -i ${homedir()}/.ssh/id_ed25519 -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o BatchMode=yes root@127.0.0.1`
).split(' ');
const QNX_DIR = process.env.RULESMITH_QNX_DIR ?? '/data/rs';
const CHUNK_TICKS = 3_000_000; // ticks per replay call; keeps one input file near 40 MB

interface Case {
  rule: Rule;
  tr: Trace;
  n: number;
}

// A set of cases made a chunk at a time, so memory stays near one chunk.
interface CaseSet {
  label: string;
  note: string;
  count: number;
  make: (i: number) => Case;
}

function loadRule(rel: string): Rule {
  return lowerSpec(asRuleSpec(JSON.parse(readFileSync(join(ROOT, rel), 'utf8'))));
}

function windowEnds(e: Expr): number[] {
  const out: number[] = [];
  const walk = (x: Expr): void => {
    if ('hi' in x && typeof x.hi === 'number') out.push(x.hi);
    for (const c of Object.values(x)) if (c && typeof c === 'object' && 'k' in c) walk(c as Expr);
  };
  walk(e);
  return out;
}

// The same shapes as tests/ts/codegen.test.ts.
function genRule(name: string, body: Expr): Rule {
  const signals = GEN_SIGNALS.map((s) => ({ name: s, type: s === 'q' ? ('bool' as const) : ('real' as const), unit: '', description: '' }));
  return { name, period_us: 1000, signals, params: [], body, text: toRtamt(body) };
}

function handRules(): Rule[] {
  const frac: Expr = {
    k: 'cmp',
    terms: [
      { sig: 'x', coef: 0.1 },
      { sig: 'y', coef: 0.2 },
      { sig: 'x', coef: -0.3 },
    ],
    op: '>=',
    rhs: 0.1,
  };
  return [
    genRule('hand_true', { k: 'const', v: true }),
    genRule('hand_false_once', { k: 'once', lo: 2, hi: 5, a: { k: 'const', v: false } }),
    genRule('hand_fractions', { k: 'eventually', lo: 1, hi: 3, a: frac }),
    genRule('hand_nested_until', { k: 'until', lo: 2, hi: 9, a: { k: 'rise', a: { k: 'bool', sig: 'q' } }, b: { k: 'always', lo: 3, hi: 4, a: frac } }),
  ];
}

// Real values with fractions, so sums of products round.
function fractionTrace(r: () => number, n: number): Trace {
  const tr = randomTrace(r, n);
  for (let i = 0; i < n; i++) {
    tr.x![i] = Math.round(r() * 40 - 20) / 10;
    tr.y![i] = Math.round(r() * 40 - 20) / 10;
  }
  return tr;
}

function ruleSet(label: string, seedName: string, rule: Rule, note: string): CaseSet {
  const span = Math.max(analyzeRule(rule).delay, ...windowEnds(rule.body), 1);
  const n = 3 * span + 10;
  return { label, note, count: TRACES, make: (i) => ({ rule, tr: ruleTrace(rule, caseRng(seedName, i), n, span), n }) };
}

function expected(c: Case): string {
  const m = new OnlineMonitor(c.rule.body);
  const names = c.rule.signals.map((s) => s.name);
  const cols = names.map((s) => c.tr[s]!);
  const x: Record<string, number> = {};
  const out = new Array<string>(c.n);
  for (let t = 0; t < c.n; t++) {
    for (let k = 0; k < names.length; k++) x[names[k]!] = cols[k]![t]!;
    const v = m.step(x);
    out[t] = v === null ? 'P' : v ? 'S' : 'V';
  }
  return out.join('');
}

function run(cmd: string, args: string[], opts: { stdinFile?: string; timeoutMs?: number } = {}): string {
  const fd = opts.stdinFile ? openSync(opts.stdinFile, 'r') : undefined;
  try {
    const res = spawnSync(cmd, args, {
      stdio: [fd ?? 'ignore', 'pipe', 'pipe'],
      encoding: 'utf8',
      maxBuffer: 512 * 1024 * 1024,
      timeout: opts.timeoutMs ?? 600_000,
      killSignal: 'SIGKILL',
    });
    if (res.status !== 0) throw new Error(`${cmd} ${args.slice(0, 6).join(' ')} failed (${res.status ?? res.signal ?? res.error?.message}): ${(res.stderr ?? '').slice(0, 2000)}`);
    return res.stdout;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

const qnx = (command: string, stdinFile?: string): string => run(SSH[0]!, [...SSH.slice(1), command], { stdinFile });

function main(): number {
  const start = Date.now();
  rmSync(WORK, { recursive: true, force: true });
  mkdirSync(join(WORK, 'gen'), { recursive: true });
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, '');
  const say = (line: string): void => {
    appendFileSync(OUT, `${line}\n`);
    process.stdout.write(`${line}\n`);
  };

  // ---- the rules and their trace sets
  const rules: Rule[] = [];
  const sets: CaseSet[] = [];
  for (const [seedName, rel] of [
    ['occlusion_alarm', 'rules/occlusion_alarm.json'],
    ['s04 occlusion_stop', 'rules/occlusion_stop.json'],
    ['s09 watchdog_alarm', 'rules/watchdog_alarm.json'],
  ] as const) {
    const rule = loadRule(rel);
    rules.push(rule);
    sets.push(ruleSet(rule.name, seedName, rule, `${rel}; the traces of the diff-full check "${seedName}"`));
  }
  const reply = JSON.parse(readFileSync(join(ROOT, DRAFTED_REPLY), 'utf8')) as { response_text: string; model: string };
  const drafted = lowerSpec(asRuleSpec(JSON.parse(reply.response_text)));
  rules.push(drafted);
  sets.push(ruleSet(drafted.name, drafted.name, drafted, `drafted by ${reply.model} from sentence t16 (${DRAFTED_REPLY}); random traces, not in diff-full`));

  // The formulas of codegen.test.ts: the generator is advanced exactly as
  // there, so gen_0..gen_299 are the same formulas.
  const r = rng(424242);
  const formulas: Rule[] = [];
  for (let i = 0; i < 300; i++) {
    formulas.push(genRule(`gen_${i}`, randomExpr(r, 4)));
    for (let k = 0; k < 3; k++) randomTrace(r, 60);
  }
  const hands = handRules();
  rules.push(...formulas, ...hands);
  sets.push({
    label: 'random formulas',
    note: `300 random formulas (gen_0..gen_299 of tests/ts/codegen.test.ts), ${FORMULA_TRACES} traces of 60 ticks each`,
    count: formulas.length * FORMULA_TRACES,
    make: (i) => {
      const rule = formulas[Math.floor(i / FORMULA_TRACES)]!;
      return { rule, tr: randomTrace(caseRng(rule.name, i % FORMULA_TRACES), 60), n: 60 };
    },
  });
  sets.push({
    label: 'hand-written formulas',
    note: `4 formulas with constants and sums whose rounding depends on the order of additions, ${FORMULA_TRACES} traces of 60 ticks each`,
    count: hands.length * FORMULA_TRACES,
    make: (i) => {
      const rule = hands[Math.floor(i / FORMULA_TRACES)]!;
      return { rule, tr: fractionTrace(caseRng(rule.name, i % FORMULA_TRACES), 60), n: 60 };
    },
  });

  // ---- emit once, compile twice
  const sources: string[] = [];
  for (const rule of rules) {
    const f = emitRule(rule);
    writeFileSync(join(WORK, 'gen', f.name), f.text);
    sources.push(join(WORK, 'gen', f.name));
  }
  const table = emitTable(rules);
  writeFileSync(join(WORK, 'gen', table.name), table.text);
  const inputs = [join(ROOT, 'tests/c/replay_main.c'), join(WORK, 'gen', table.name), ...sources];
  const cc = process.env.CC ?? 'cc';
  const qcc = process.env.QCC ?? 'qcc';
  const hostBin = join(WORK, 'replay_host');
  const qnxBin = join(WORK, 'replay_qnx');
  run(cc, ['-std=c11', ...FLAGS, ...inputs, '-o', hostBin]);
  run(qcc, ['-Vgcc_ntox86_64', '-std=gnu11', ...FLAGS, ...inputs, '-o', qnxBin]);
  qnx(`mkdir -p ${QNX_DIR} && cat > ${QNX_DIR}/replay && chmod +x ${QNX_DIR}/replay`, qnxBin);

  const git = spawnSync('git', ['-C', ROOT, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  const dirty = spawnSync('git', ['-C', ROOT, 'status', '--porcelain', '--untracked-files=no'], { encoding: 'utf8' }).stdout.trim();
  say(`Rulesmith: host-built against QNX-built generated C, started ${new Date(start).toISOString()}`);
  say(`commit ${git}${dirty ? ' (with uncommitted changes)' : ''}; node ${process.version}`);
  say(`host    ${run('uname', ['-srm']).trim()}; ${run(cc, ['--version']).split('\n')[0]}; flags -std=c11 ${FLAGS.slice(0, 5).join(' ')}`);
  say(`target  ${qnx('uname -a').trim()}; qcc -Vgcc_ntox86_64 (QNX SDP 8.0, GCC 12.2.0); flags -std=gnu11 ${FLAGS.slice(0, 5).join(' ')}`);
  say('        a QEMU 10.2 guest with KVM inside WSL2 on Windows 11 (nested under Hyper-V), 2 vCPUs, 1 GB');
  say(`method  ${rules.length} generated monitors (rs_<rule>.c) are compiled twice from the same files and linked with tests/c/replay_main.c.`);
  say('        Each trace is replayed on the host and on the guest (stdin over ssh); the output is one letter per tick,');
  say('        P pending, S holds, V broken. The two outputs must be the same bytes. The TypeScript streaming monitor');
  say('        (the one make diff-full compares with RTAMT) is stepped on the same traces as a third opinion.');
  say('');

  // ---- replay
  const casesFile = join(WORK, 'cases.txt');
  let allTraces = 0;
  let allTicks = 0;
  let failed = '';
  outer: for (const set of sets) {
    const t0 = Date.now();
    const hostHash: Hash = createHash('sha256');
    const qnxHash: Hash = createHash('sha256');
    const tally = { traces: 0, ticks: 0, P: 0, S: 0, V: 0, broken: 0 };
    let i = 0;
    while (i < set.count) {
      const batch: Case[] = [];
      const fd = openSync(casesFile, 'w');
      let ticks = 0;
      while (i < set.count && ticks < CHUNK_TICKS) {
        const c = set.make(i++);
        batch.push(c);
        ticks += c.n;
        const cols = c.rule.signals.map((s) => c.tr[s.name]!);
        const lines = new Array<string>(c.n + 1);
        lines[0] = `case ${c.rule.name} ${c.n}`;
        for (let t = 0; t < c.n; t++) lines[t + 1] = cols.map((col) => String(col[t])).join(' ');
        writeSync(fd, `${lines.join('\n')}\n`);
      }
      closeSync(fd);
      const host = run(hostBin, [], { stdinFile: casesFile });
      const target = qnx(`${QNX_DIR}/replay`, casesFile);
      hostHash.update(host);
      qnxHash.update(target);
      const hostLines = host.split('\n');
      const qnxLines = target.split('\n');
      for (let k = 0; k < batch.length; k++) {
        const c = batch[k]!;
        const h = hostLines[k];
        const q = qnxLines[k];
        const where = `${set.label}, trace ${i - batch.length + k} (${c.rule.name})`;
        if (h === undefined || h.length !== c.n) {
          failed = `FAILED: ${where}: the host replay printed ${h?.length ?? 0} verdicts, expected ${c.n}`;
          break outer;
        }
        if (q !== h) {
          const at = [...h].findIndex((ch, t) => q?.[t] !== ch);
          failed = `FAILED: ${where}: at tick ${at} the host build says ${h[at]} and the QNX build says ${q?.[at] ?? 'nothing'}`;
          break outer;
        }
        const want = expected(c);
        if (want !== h) {
          const at = [...want].findIndex((ch, t) => h[t] !== ch);
          failed = `FAILED: ${where}: at tick ${at} the C says ${h[at]} and the TypeScript streaming monitor says ${want[at]}`;
          break outer;
        }
        let v = 0;
        let p = 0;
        for (let t = 0; t < c.n; t++) {
          const ch = h.charCodeAt(t);
          if (ch === 86) v++;
          else if (ch === 80) p++;
        }
        tally.V += v;
        tally.P += p;
        tally.S += c.n - v - p;
        if (v > 0) tally.broken++;
        tally.traces++;
        tally.ticks += c.n;
      }
      if (host.length !== target.length) {
        failed = `FAILED: ${set.label}: the host printed ${host.length} bytes and the QNX build ${target.length}`;
        break outer;
      }
      process.stderr.write(`[equiv] ${set.label}: ${tally.traces} of ${set.count} traces, ${((Date.now() - t0) / 1000).toFixed(0)} s\n`);
    }
    const hh = hostHash.digest('hex');
    const qh = qnxHash.digest('hex');
    assert.equal(hh, qh, `${set.label}: outputs compared equal but their sha256 differ`);
    say(`${set.label}: ${tally.traces} traces, ${tally.ticks} ticks, host and QNX verdicts identical at every tick, 0 differ`);
    say(`    ${set.note}`);
    say(`    verdicts: ${tally.S} holds, ${tally.V} broken, ${tally.P} pending; ${tally.broken} traces break the rule, ${tally.traces - tally.broken} do not`);
    say(`    TypeScript streaming monitor: identical on all ${tally.ticks} ticks`);
    say(`    sha256 of the verdict output, host: ${hh}`);
    say(`    sha256 of the verdict output, QNX:  ${qh}  (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    allTraces += tally.traces;
    allTicks += tally.ticks;
  }
  rmSync(casesFile, { force: true });
  say('');
  const mins = ((Date.now() - start) / 60_000).toFixed(1);
  if (failed) {
    say(`${failed} (${mins} min)`);
    return 1;
  }
  say(`TOTAL: ${allTraces} traces, ${allTicks} ticks, ${rules.length} generated monitors: the QNX-built C, the host-built C and the`);
  say('       TypeScript streaming monitor give the same verdict at every tick; 0 differ');
  say(`DONE (${mins} min)`);
  return 0;
}

process.exitCode = main();
