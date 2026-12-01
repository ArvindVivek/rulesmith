#!/usr/bin/env node
// rulesmith check <rule.json>      check a rule file and its example timelines
// rulesmith mutate <rule.json>     test whether the timelines pin the formula down
// rulesmith rtamt <rule.json>      print the formula in RTAMT syntax
// rulesmith translate "<sentence>" draft a rule file from English (model needed)
// rulesmith emit <rule.json>... --out <dir>
//                                  write the C monitors and the rule table

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { analyzeRule } from './analyze.ts';
import { emitRule, emitTable } from './codegen.ts';
import { mutationCheck } from './mutate.ts';
import { toRtamt } from './rtamt.ts';
import { asRuleSpec, lowerSpec } from './spec.ts';
import { checkTimelines } from './timeline.ts';
import { translate } from './translate.ts';

function load(path: string) {
  const spec = asRuleSpec(JSON.parse(readFileSync(path, 'utf8')));
  return { spec, rule: lowerSpec(spec) };
}

async function main(argv: string[]): Promise<number> {
  const [cmd, arg] = argv;
  if (!cmd || !arg) {
    console.error('usage: rulesmith check|mutate|rtamt <rule.json>  or  rulesmith translate "<sentence>"  or  rulesmith emit <rule.json>... --out <dir>');
    return 2;
  }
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
      const t = await translate(arg);
      if (t.spec) console.log(JSON.stringify(t.spec, null, 2));
      if (t.stage !== 'ok') {
        console.error(`stopped at ${t.stage}: ${t.problem}`);
        return 1;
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
