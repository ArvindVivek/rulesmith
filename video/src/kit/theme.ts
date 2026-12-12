// One place for the look: colors, type scale, spacing and motion. Entries share this file unchanged.
import { Easing, interpolate } from 'remotion';

export const FPS = 30;
export const W = 1920;
export const H = 1080;

export const color = {
  bg: '#f6f4ee', // paper
  panel: '#ffffff',
  panelHi: '#ebe7dc',
  line: '#cdc6b3',
  ink: '#161f33',
  muted: '#5c6578', // 5.6:1 on bg
  faint: '#5c6578',
  accent: '#0e6f6a', // teal: the rule, SAT
  accentInk: '#ffffff',
  accent2: '#b4530a', // burnt orange: the assumption and the alarm limit
  accent2Ink: '#ffffff',
  wait: '#b4530a', // alias of accent2, for kit components that say "wait"
  pass: '#1f7a3a',
  fail: '#b42318',
};

/** Terminal panels stay dark inside the light page, as the real guest does. */
export const term = {
  panel: '#161f33',
  panelHi: '#1f2b47',
  line: '#2a3550',
  ink: '#eef1f6',
  muted: '#9aa6bd',
  accent: '#5fc9c2',
  accent2: '#e08a45',
  pass: '#6fcf8e',
  fail: '#f08a80',
  tagInk: '#0b1220',
};

export const font = {
  sans: '"Inter", system-ui, sans-serif',
  title: '"Source Serif 4", Georgia, serif',
  mono: '"IBM Plex Mono", ui-monospace, Menlo, Consolas, monospace',
};

// The motif is stepped time: nothing glides. Every tween below advances in whole steps of `motion.step` frames (a 10 ms tick drawn as 3 frames).
// The motif is three numbers: how fast things enter, how fast a camera or zoom moves, how long a
// moved thing must then hold (frames). Titles never use negative tracking.
export const motion = { enter: 14, move: 24, hold: 54, wipe: 14, tracking: 0, step: 3 };

// Nothing on screen goes below `small`.
export const type = { small: 28, body: 34, lead: 44, title: 68, hero: 132 };

export const space = { margin: 80, gap: 28, radius: 18 };

// Layout bands: header, content, captions.
export const band = {
  headerY: 30,
  headerH: 60,
  contentTop: 116,
  contentBottom: 900,
  captionTop: 916,
  captionBottom: 1056,
  stageBottom: 888, // on the take, the stage (x 40, y 24, 1536x864) ends here; the margin notes stay above it too
};
export const contentH = band.contentBottom - band.contentTop;
export const contentW = W - 2 * space.margin;

export const brand = {
  // Official art supplied by the owner lives in video/assets/brand/ and is copied to public/brand/ by prep.
  qnxLogo: 'qnx-logo.png',
  // The file is a 460 px square with transparent padding; this is the box the wordmark occupies.
  qnxLogoBox: { size: 460, x: 8, y: 153, w: 444, h: 154 },
};

export const linear = Easing.linear;
export const easeOut = Easing.out(Easing.cubic);
export const easeInOut = Easing.inOut(Easing.cubic);

/** 0 to 1 over `dur` frames starting at `start`, ease-out. */
export const stepped = (frame: number) => Math.floor(frame / motion.step) * motion.step;
export const tw = (frame: number, start: number, dur = motion.enter, easing: (n: number) => number = easeOut) =>
  interpolate(stepped(frame), [start, start + dur], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing });

/** Visible between `from` and `to`, fading over `d` frames at each end. */
export const fade = (frame: number, from: number, to: number, d = 12) => Math.min(tw(frame, from, d), 1 - tw(frame, to - d, d));

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const sec = (s: number) => Math.round(s * FPS);
