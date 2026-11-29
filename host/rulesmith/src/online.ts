// Streaming monitor in TypeScript: the same algorithm the generated C code
// uses, one sample per tick, fixed state per node (docs/design.md section 4).
// It exists so the algorithm can be tested against the offline evaluator on
// the Mac, and so the memory bounds claimed by analyze.ts are measured, not
// just asserted: every queue records its high-water mark.

import type { Expr } from './ir.ts';
import { delayOf } from './analyze.ts';
import { compare } from './spec.ts';

export type Sample = Record<string, number>;

// A FIFO that records the most entries it ever held.
class Fifo<T> {
  private items: T[] = [];
  private head = 0;
  peakLength = 0;
  push(x: T): void {
    this.items.push(x);
    this.peakLength = Math.max(this.peakLength, this.length);
  }
  get length(): number {
    return this.items.length - this.head;
  }
  front(): T | undefined {
    return this.length > 0 ? this.items[this.head] : undefined;
  }
  shift(): T | undefined {
    if (this.length === 0) return undefined;
    const x = this.items[this.head++];
    if (this.head > 1024 && this.head * 2 > this.items.length) {
      this.items = this.items.slice(this.head);
      this.head = 0;
    }
    return x;
  }
}

export interface QueueReport {
  kind: Expr['k'];
  queue: string;
  capacity: number;
  peak: number;
  // Most entries removed in any single tick.
  peakPopsPerTick: number;
}

// Each node consumes the sample at tick t and returns its own value for the
// instant t - delay, or null while it is still warming up.
interface Node {
  readonly delay: number;
  step(t: number, x: Sample): boolean | null;
  reports(out: QueueReport[]): void;
}

// Lines up two children with different delays: holds the faster child's
// outputs until the slower one catches up. Pop first, then push, so it never
// holds more than the delay gap.
class Aligner {
  private q = new Fifo<boolean>();
  readonly a: Node;
  readonly b: Node;
  private kind: Expr['k'];
  constructor(a: Node, b: Node, kind: Expr['k']) {
    this.a = a;
    this.b = b;
    this.kind = kind;
  }
  get delay(): number {
    return Math.max(this.a.delay, this.b.delay);
  }
  step(t: number, x: Sample): [boolean, boolean] | null {
    const va = this.a.step(t, x);
    const vb = this.b.step(t, x);
    if (this.a.delay === this.b.delay) return va === null || vb === null ? null : [va, vb];
    const aFaster = this.a.delay < this.b.delay;
    const fast = aFaster ? va : vb;
    const slow = aFaster ? vb : va;
    let pair: [boolean, boolean] | null = null;
    if (slow !== null) {
      const f = this.q.shift();
      if (f === undefined) throw new Error('aligner underflow');
      pair = aFaster ? [f, slow] : [slow, f];
    }
    if (fast !== null) this.q.push(fast);
    return pair;
  }
  reports(out: QueueReport[]): void {
    this.a.reports(out);
    this.b.reports(out);
    const gap = Math.abs(this.a.delay - this.b.delay);
    if (gap > 0) out.push({ kind: this.kind, queue: 'align', capacity: gap, peak: this.q.peakLength, peakPopsPerTick: 1 });
  }
}

function build(e: Expr): Node {
  switch (e.k) {
    case 'const':
      return leaf(() => e.v);
    case 'bool':
      return leaf((x) => need(x, e.sig) > 0.5);
    case 'cmp':
      return leaf((x) => {
        let sum = 0;
        for (const term of e.terms) sum += term.coef * need(x, term.sig);
        return compare(sum, e.op, e.rhs);
      });
    case 'not': {
      const a = build(e.a);
      return {
        delay: a.delay,
        step: (t, x) => {
          const v = a.step(t, x);
          return v === null ? null : !v;
        },
        reports: (out) => a.reports(out),
      };
    }
    case 'and':
    case 'or':
    case 'implies': {
      const al = new Aligner(build(e.a), build(e.b), e.k);
      return {
        delay: al.delay,
        step: (t, x) => {
          const p = al.step(t, x);
          if (p === null) return null;
          const [va, vb] = p;
          return e.k === 'and' ? va && vb : e.k === 'or' ? va || vb : !va || vb;
        },
        reports: (out) => al.reports(out),
      };
    }
    case 'eventually':
    case 'always': {
      // Child value for instant s arrives; the node answers for s - hi, whose
      // window [s - hi + lo, s] has now been fully seen.
      const a = build(e.a);
      const witness = e.k === 'eventually';
      let last = Number.MIN_SAFE_INTEGER;
      let s = -1;
      return {
        delay: a.delay + e.hi,
        step: (t, x) => {
          const v = a.step(t, x);
          if (v === null) return null;
          s++;
          if (v === witness) last = s;
          if (s < e.hi) return null;
          const found = last >= s - (e.hi - e.lo);
          return witness ? found : !found;
        },
        reports: (out) => a.reports(out),
      };
    }
    case 'once':
    case 'historically': {
      const a = build(e.a);
      const witness = e.k === 'once';
      if (e.hi === null) {
        let seen = false;
        return {
          delay: a.delay,
          step: (t, x) => {
            const v = a.step(t, x);
            if (v === null) return null;
            if (v === witness) seen = true;
            return witness ? seen : !seen;
          },
          reports: (out) => a.reports(out),
        };
      }
      const hi = e.hi;
      const lo = e.lo;
      // Delay the child by lo ticks, then keep the last witness position.
      const line = new Fifo<boolean>();
      let last = Number.MIN_SAFE_INTEGER;
      let s = -1;
      return {
        delay: a.delay,
        step: (t, x) => {
          const v = a.step(t, x);
          if (v === null) return null;
          s++;
          if (lo > 0) {
            line.push(v);
            if (s >= lo) {
              const old = line.shift()!;
              if (old === witness) last = s - lo;
            }
          } else if (v === witness) {
            last = s;
          }
          const found = s >= lo && last >= s - hi;
          return witness ? found : !found;
        },
        reports: (out) => {
          a.reports(out);
          // The C ring reads the old slot before writing the new one, so it
          // needs lo slots; this FIFO pushes first and so peaks at lo + 1.
          if (lo > 0) out.push({ kind: e.k, queue: 'delay', capacity: lo + 1, peak: line.peakLength, peakPopsPerTick: 1 });
        },
      };
    }
    case 'until': {
      const al = new Aligner(build(e.a), build(e.b), 'until');
      const { lo, hi } = e;
      const qa = new Fifo<number>(); // positions where the left side is false
      const qb = new Fifo<number>(); // positions where the right side is true
      let popsA = 0;
      let popsB = 0;
      let s = -1;
      return {
        delay: al.delay + hi,
        step: (t, x) => {
          const p = al.step(t, x);
          if (p === null) return null;
          s++;
          const [va, vb] = p;
          const tau = s - hi;
          // Pop before push, so neither queue ever holds more than the
          // window it serves: qa keeps tau .. s, qb keeps tau+lo .. s.
          if (tau >= 0) {
            let n = 0;
            while (qa.length > 0 && qa.front()! < tau) {
              qa.shift();
              n++;
            }
            popsA = Math.max(popsA, n);
            n = 0;
            while (qb.length > 0 && qb.front()! < tau + lo) {
              qb.shift();
              n++;
            }
            popsB = Math.max(popsB, n);
          }
          if (!va) qa.push(s);
          // Position s can only serve instants s-hi .. s-lo; none exist before lo.
          if (vb && s >= lo) qb.push(s);
          if (tau < 0) return null;
          const fb = qb.front();
          const fa = qa.front();
          return fb !== undefined && (fa === undefined || fb <= fa);
        },
        reports: (out) => {
          al.reports(out);
          out.push({ kind: 'until', queue: 'left-false', capacity: hi + 1, peak: qa.peakLength, peakPopsPerTick: popsA });
          out.push({ kind: 'until', queue: 'right-true', capacity: hi - lo + 1, peak: qb.peakLength, peakPopsPerTick: popsB });
        },
      };
    }
    case 'rise':
    case 'fall': {
      const a = build(e.a);
      let prev = e.k === 'fall';
      return {
        delay: a.delay,
        step: (t, x) => {
          const v = a.step(t, x);
          if (v === null) return null;
          const r = e.k === 'rise' ? v && !prev : !v && prev;
          prev = v;
          return r;
        },
        reports: (out) => a.reports(out),
      };
    }
  }
}

function leaf(f: (x: Sample) => boolean): Node {
  return { delay: 0, step: (_t, x) => f(x), reports: () => {} };
}

function need(x: Sample, name: string): number {
  const v = x[name];
  if (v === undefined) throw new Error(`sample is missing signal ${name}`);
  return v;
}

export class OnlineMonitor {
  private root: Node;
  private t = 0;
  readonly delay: number;
  constructor(body: Expr) {
    this.root = build(body);
    this.delay = this.root.delay;
    if (this.delay !== delayOf(body)) throw new Error('delay mismatch between online monitor and analysis');
  }
  // Feed the sample for the next tick; get the body's value for instant tick - delay.
  step(x: Sample): boolean | null {
    return this.root.step(this.t++, x);
  }
  reports(): QueueReport[] {
    const out: QueueReport[] = [];
    this.root.reports(out);
    return out;
  }
}
