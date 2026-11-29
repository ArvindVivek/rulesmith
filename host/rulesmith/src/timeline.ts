// Example timelines: short made-up runs of the signals that a person reads to
// confirm the rule means what they meant. Each step sets some signals at a
// time; a signal keeps its value until the next step that sets it.

import type { Rule } from './ir.ts';
import { analyzeRule } from './analyze.ts';
import { checkRule } from './evaluate.ts';
import type { RuleVerdict, Trace } from './evaluate.ts';
import { parseDurationUs } from './parse.ts';
import { SpecError } from './spec.ts';
import type { TimelineSpec } from './spec.ts';

// Timelines are for people to read; anything longer than this is a mistake.
export const MAX_TIMELINE_TICKS = 2_000_000;

export function timelineTrace(rule: Rule, tl: TimelineSpec): Trace {
  const field = `timeline ${tl.id}`;
  const ticks = (text: string): number => {
    const us = parseDurationUs(text);
    if (us % rule.period_us !== 0) throw new SpecError(field, `${text} is not a whole number of periods`);
    return us / rule.period_us;
  };
  const n = ticks(tl.length);
  if (n < 1 || n > MAX_TIMELINE_TICKS) throw new SpecError(field, `length ${tl.length} is out of range`);
  const trace: Trace = {};
  for (const s of rule.signals) trace[s.name] = new Float64Array(n);
  const steps = tl.steps.map((st) => ({ t: ticks(st.at), set: st.set }));
  for (let i = 1; i < steps.length; i++) {
    if (steps[i]!.t < steps[i - 1]!.t) throw new SpecError(field, 'steps must be in time order');
  }
  if (steps.length === 0 || steps[0]!.t !== 0) throw new SpecError(field, 'the first step must be at 0ms');
  const first = new Set(steps[0]!.set.map((kv) => kv.signal));
  for (const s of rule.signals) {
    if (!first.has(s.name)) throw new SpecError(field, `the first step must set every signal (missing ${s.name})`);
  }
  for (let i = 0; i < steps.length; i++) {
    const st = steps[i]!;
    if (st.t >= n) throw new SpecError(field, `a step at tick ${st.t} is past the end`);
    for (const { signal, value } of st.set) {
      const x = trace[signal];
      if (!x) throw new SpecError(field, `"${signal}" is not a declared signal`);
      const sig = rule.signals.find((s) => s.name === signal)!;
      if (sig.type === 'bool' && value !== 0 && value !== 1) throw new SpecError(field, `"${signal}" is yes/no; use 0 or 1`);
      x.fill(value, st.t);
    }
  }
  return trace;
}

export interface TimelineResult {
  id: string;
  expect: 'pass' | 'fail';
  got: 'pass' | 'fail';
  agrees: boolean;
  verdict: RuleVerdict;
  // Set when the timeline is too short to decide anything.
  warning: string | null;
}

export function checkTimeline(rule: Rule, tl: TimelineSpec, delay: number = analyzeRule(rule).delay): TimelineResult {
  const verdict = checkRule(rule, timelineTrace(rule, tl), delay);
  const got = verdict.holds ? 'pass' : 'fail';
  const warning =
    verdict.decided === 0
      ? `timeline ${tl.id} is shorter than the rule's look-ahead of ${delay} ticks, so nothing in it is decided`
      : null;
  return { id: tl.id, expect: tl.expect, got, agrees: got === tl.expect && warning === null, verdict, warning };
}

export function checkTimelines(rule: Rule, tls: TimelineSpec[]): TimelineResult[] {
  const delay = analyzeRule(rule).delay;
  return tls.map((tl) => checkTimeline(rule, tl, delay));
}
