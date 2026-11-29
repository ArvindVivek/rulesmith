// Small builders shared by the tests.

import type { Rule } from '../../host/rulesmith/src/ir.ts';
import { lowerSpec } from '../../host/rulesmith/src/spec.ts';
import type { ParamSpec, RuleSpec, SignalSpec } from '../../host/rulesmith/src/spec.ts';

export function spec(formula: string, opts: { signals?: Partial<SignalSpec>[]; params?: Partial<ParamSpec>[]; period?: string } = {}): RuleSpec {
  const signals = (opts.signals ?? [{ name: 'a', type: 'real' }, { name: 'b', type: 'real' }, { name: 'p', type: 'bool' }]).map((s) => ({
    name: s.name!,
    type: s.type ?? 'real',
    unit: s.unit ?? '',
    description: s.description ?? '',
  }));
  const params = (opts.params ?? []).map((p) => ({ name: p.name!, value: p.value!, source: p.source ?? 'assumed', note: p.note ?? '' }));
  return { name: 'test_rule', period: opts.period ?? '1ms', signals, params, formula, assumptions: [], timelines: [] };
}

export function rule(formula: string, opts: Parameters<typeof spec>[1] = {}): Rule {
  return lowerSpec(spec(formula, opts));
}

// Deterministic pseudo-random numbers (mulberry32), so failures can be replayed.
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
