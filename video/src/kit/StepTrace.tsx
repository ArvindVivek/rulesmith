// StepTrace: a signal drawn as a staircase, one sample per step, left to right. The pen advances in whole
// steps (the motif of this video: time moves in ticks, nothing glides).
import React from 'react';
import { useCurrentFrame } from 'remotion';
import { color } from './theme';

export const StepTrace: React.FC<{
  values: number[];
  lo: number;
  hi: number;
  /** Pixel box of the plot. */
  x: number;
  y: number;
  w: number;
  h: number;
  start: number;
  /** Frames per sample. */
  perStep?: number;
  tone?: string;
  stroke?: number;
  /** Samples from this index on are drawn in `lateTone`. */
  lateFrom?: number;
  lateTone?: string;
}> = ({ values, lo, hi, x, y, w, h, start, perStep = 2, tone = color.accent, stroke = 5, lateFrom, lateTone = color.fail }) => {
  const frame = useCurrentFrame();
  const n = values.length;
  const dx = w / n;
  const yy = (v: number) => y + h - ((v - lo) / (hi - lo)) * h;
  const shown = Math.max(0, Math.min(n, Math.floor((frame - start) / perStep) + 1));
  const seg = (a: number, b: number) => {
    if (b <= a) return '';
    let d = `M ${x + a * dx} ${yy(values[a])}`;
    for (let i = a; i < b; i++) {
      if (i > a) d += ` V ${yy(values[i])}`;
      d += ` H ${x + (i + 1) * dx}`;
    }
    return d;
  };
  const cut = lateFrom === undefined ? shown : Math.min(shown, lateFrom);
  const head = seg(0, cut);
  // The late part starts with the vertical edge from the last on-time sample.
  const tail = lateFrom !== undefined && shown > lateFrom ? `M ${x + lateFrom * dx} ${yy(values[lateFrom - 1])} V ${yy(values[lateFrom])}` + seg(lateFrom, shown).replace(/^M [\d.]+ [\d.]+/, '') : '';
  return (
    <>
      <path d={head} fill="none" stroke={tone} strokeWidth={stroke} strokeLinejoin="miter" strokeLinecap="butt" />
      {tail ? <path d={tail} fill="none" stroke={lateTone} strokeWidth={stroke} strokeLinejoin="miter" strokeLinecap="butt" /> : null}
    </>
  );
};
