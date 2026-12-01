#!/usr/bin/env node
// rulesmith check <rule.json>      check a rule file and its example timelines
// rulesmith mutate <rule.json>     test whether the timelines pin the formula down
// rulesmith rtamt <rule.json>      print the formula in RTAMT syntax
// rulesmith translate "<sentence>" [--prompt FILE] [--fixtures DIR] [--out FILE]
//                                  draft a rule file from English. By default it
//                                  replays a saved model reply (RULESMITH_AI=fixture);
//                                  --prompt and --fixtures pick the prompt version and
//                                  the folder of saved replies; --out writes the rule
//                                  file and prints a short summary instead of the JSON
// rulesmith emit <rule.json>... --out <dir>
//                                  write the C monitors and the rule table

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { analyzeRule } from './analyze.ts';
import { emitRule, emitTable } from './codegen.ts';
import { mutationCheck } from './mutate.ts';
import { toRtamt } from './rtamt.ts';
import { asRuleSpec, lowerSpec } from './spec.ts';
import { checkTimelines } from './timeline.ts';
import { translate, TRANSLATE_PROMPT } from './translate.ts';

function load(path: string) {
  const spec = asRuleSpec(JSON.parse(readFileSync(path, 'utf8')));
  return { spec, rule: lowerSpec(spec) };
}

async function main(argv: string[]): Promise<number> {
  const [cmd, arg] = argv;
  if (!cmd || !arg) {
    console.error('usage: rulesmith check|mutate|rtamt <rule.json>  or  rulesmith translate "<sentence>" [--prompt FILE] [--fixtures DIR] [--out FILE]  or  rulesmith emit <rule.json>... --out <dir>');
    return 2;
  }
  const option = (name: string): string | undefined => {
    const at = argv.indexOf(name);
    return at > 0 ? argv[at + 1] : undefined;
  };
  switch (cmd) {
    case 'emit': {
      const at = argv.indexOf('--out');
      const out = at > 0 ? argv[at + 1] : undefined;
      const paths = argv.slice(1).filter((_, i) => i + 1 !== at && i + 1 !== at + 1);
      if (!out || paths.length === 0) {
        console.error('usage: rulesmith emit <rule.json>... --out <dir>');
        return 2;
      }
      mkdirSync(out, { recursive: true });
      const rules = paths.map((p) => ({ p, rule: load(p).rule }));
      for (const { p, rule } of rules) {
        // Forward slashes on every host, so Windows and Linux emit the same bytes.
        const f = emitRule(rule, relative(process.cwd(), p).split(sep).join('/'));
        writeFileSync(join(out, f.name), f.text);
        console.log(`wrote ${join(out, f.name)}`);
      }
      const table = emitTable(rules.map((r) => r.rule));
      writeFileSync(join(out, table.name), table.text);
      console.log(`wrote ${join(out, table.name)}`);
      return 0;
    }
    case 'check': {
      const { spec, rule } = load(arg);
      const a = analyzeRule(rule);
      console.log(`${rule.name}: looks ahead ${a.delay} ticks (${(a.delay * rule.period_us) / 1000} ms), monitor state ${a.stateBytes} bytes`);
      let ok = true;
      for (const r of checkTimelines(rule, spec.timelines)) {
        ok &&= r.agrees;
        const where = r.verdict.firstViolation === null ? '' : ` (first broken at tick ${r.verdict.firstViolation})`;
        console.log(`  ${r.agrees ? 'ok  ' : 'BAD '} ${r.id}: expected ${r.expect}, got ${r.got}${where}${r.warning ? ` - ${r.warning}` : ''}`);
      }
      return ok ? 0 : 1;
    }
    case 'mutate': {
      const { spec, rule } = load(arg);
      const m = mutationCheck(rule, spec.timelines);
      console.log(`${m.caught} of ${m.total} small changes to the formula are caught by the timelines`);
      for (const s of m.survivors) console.log(`  not caught: ${s}`);
      return 0;
    }
    case 'rtamt': {
      console.log(toRtamt(load(arg).rule.body));
      return 0;
    }
    case 'translate': {
      const fixtures = option('--fixtures');
      const out = option('--out');
      const t = await translate(arg, fixtures ? { fixtureDir: fixtures } : {}, option('--prompt') ?? TRANSLATE_PROMPT);
      if (t.spec && !out) console.log(JSON.stringify(t.spec, null, 2));
      if (t.stage !== 'ok') {
        console.error(`stopped at ${t.stage}: ${t.problem}`);
        return 1;
      }
      if (out && t.spec && t.reply && t.analysis) {
        mkdirSync(dirname(out), { recursive: true });
        writeFileSync(out, JSON.stringify(t.spec, null, 2) + '\n');
        const how = t.reply.mode === 'fixture' ? 'saved reply replayed, no model call' : `model call, mode ${t.reply.mode}`;
        console.log(`reply   ${t.reply.fixtureKey} from ${t.reply.model} (${how})`);
        console.log(`rule    ${t.spec.name}, period ${t.spec.period}`);
        for (const s of t.spec.signals) console.log(`signal  ${s.name} (${s.type}${s.unit && s.unit !== 'none' ? `, ${s.unit}` : ''})`);
        for (const p of t.spec.params) console.log(`limit   ${p.name} = ${p.value} (${p.source})`);
        console.log(`formula ${t.spec.formula}`);
        t.spec.assumptions.forEach((a, i) => console.log(`assumption ${i + 1}: ${a}`));
        console.log(`checks  reply is valid JSON, formula parses, looks ahead ${t.analysis.delay} ticks, monitor state ${t.analysis.stateBytes} bytes, ${t.timelines.length} of ${t.timelines.length} example timelines get the verdict the draft gave them`);
        console.log(`wrote   ${out}`);
      }
      return 0;
    }
    default:
      console.error(`unknown command ${cmd}`);
      return 2;
  }
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (e: unknown) => {
    console.error((e as Error).message);
    process.exit(1);
  },
);
