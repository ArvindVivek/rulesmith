// The take: one continuous real screen recording of Rulesmith (footage/take.mp4, recorded by video/take/demo.sh),
// shown on the stage with motion drawn over it. Ported from the kit's demo.tsx (hackathon-kit/templates/video/
// motion/src/demo.tsx) and themed for "The margin" (qnx-hackathon docs/15-demo-take-films.md section 4):
//  - the stage is a fixed ink panel, 1536x864 at (40, 24), radius 8, on the paper page;
//  - the 344 px right margin (x 1576 to 1920; text inside 1596 to 1840) holds the margin notes, the timer, the speed badge and the diagram;
//  - the camera never glides: it moves to a target in four steps of three frames (motion.step), then holds.
// Scene lengths come from the voiced timeline: scripts/take.mjs fits footage/EDL.json and writes
// src/generated/take.json (never edit it).
// Usage in a scene (scene = its id in src/data.ts):
//   <DemoTake scene="p2">
//     <Camera shots={[{ at: 'ai-done', box: 'assumed' }]} />
//     <SpeedBadge />  <LatencyTimer from="ai-start" to="ai-done" label="live model call" />
//     <MarginNote at="assumed+0.3" line="assumed" text="assumed: one second" />
//   </DemoTake>
// <Camera> must be a direct child of <DemoTake>. Overlays work in take pixels and follow the camera.
import React, { createContext, useContext, useMemo } from 'react';
import { AbsoluteFill, Freeze, OffthreadVideo, Sequence, staticFile, useCurrentFrame } from 'remotion';
import raw from '../generated/take.json';
import { resolveTime } from './edl';
import type { Edl, Fit, Piece, TakeEvents } from './edl';
import { color, font, FPS, motion, term, type } from './theme';

export const DEMO = raw as unknown as { events: TakeEvents | null; edl: Edl | null; fits: Record<string, Fit> };
/** True when the scene with this id has footage from the take (an EDL entry that fit). */
export const hasTake = (id: string) => !!DEMO.events && !!DEMO.fits[id]?.ok;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** Stepped visibility: 0 before `start`, 1 from `start` to `end`, in whole steps of motion.step frames (no fades). */
const stepOn = (t: number, start: number, end: number) => {
  const q = (x: number) => Math.floor((x * FPS) / motion.step) * motion.step;
  const f = q(t);
  return f >= q(start) && f < q(end) ? 1 : 0;
};
/** 0 to 1 in four steps of motion.step frames from `start`. */
const stepGrow = (t: number, start: number, steps = 4) => clamp(Math.floor(((t - start) * FPS) / motion.step + 1) / steps, 0, 1);

type Rect = { x: number; y: number; w: number; h: number };
type Cam = { cx: number; cy: number; s: number; crop?: Rect };
type Box = [number, number, number, number];

// ---------- layout (doc 15 section 4.2) ----------
export const STAGE: Rect = { x: 40, y: 24, w: 1536, h: 864 };
export const STAGE_BOTTOM = STAGE.y + STAGE.h; // 888
// The right margin, inside x 1576 to 1920; text ends at 1840, the film's 80 px side margin (kit rule).
export const MARGIN = { x: 1596, w: 244 };
/** Fixed slots in the margin (film px): the badge at the top, then the speed badge and the timer; the chip at the bottom. */
export const SLOT = { badge: 24, speed: 132, timer: 204, notesTop: 300, chipBottom: STAGE.y + STAGE.h - 8 };
/** Notes stay above the stage bottom; scenes keep them clear of the chip, the timer and the diagram by timing. */
const NOTES_BOTTOM = STAGE.y + STAGE.h - 12;
const PAPER_INK = color.ink;

// ---------- take time <-> scene time ----------
export function takeAt(pieces: Piece[], sec: number): { take: number; rate: number } {
  for (const p of pieces) if (sec < p.sceneTo) return { take: p.takeFrom + Math.max(0, sec - p.sceneFrom) * p.rate, rate: p.rate };
  const last = pieces[pieces.length - 1];
  return { take: last ? last.takeTo : 0, rate: 0 }; // the hold at the end
}
export function sceneOf(pieces: Piece[], t: number): number | null {
  for (const p of pieces) if (p.rate > 0 && t >= p.takeFrom - 1e-6 && t <= p.takeTo + 1e-6) return p.sceneFrom + (t - p.takeFrom) / p.rate;
  return null;
}

// ---------- camera ----------
/**
 * A shot: from take time or mark `at`, frame `box` (a mark id whose box is used, or take pixels; default the
 * box of the `at` mark) at scale `s` (default: the box fills about 90 % of the stage width, at most 1.8), or the
 * whole take with `full`. Each shot holds until the next one.
 * A shot frames one terminal pane: `pane` (a pane mark), else the pane mark the box names, else the smallest pane
 * mark (`pane-*`) that holds the box's centre. When the pane fits in the view, the view is centred on it, so its
 * lines start at column 0; otherwise the view starts at its left edge and the tail of long lines is cropped.
 * Outside the pane the take is masked (see `paneMask`), so no sliver of a neighbouring pane shows.
 */
export type Shot = { at: number | string; box?: string | Box; s?: number; full?: boolean; dx?: number; pane?: string };
export type CameraProps = { shots?: Shot[]; start?: Shot };
/** Renders nothing itself: <DemoTake> reads its props (keep it a direct child). */
export const Camera: React.FC<CameraProps> = () => null;

const LEAD = 0.15; // the step starts just before the moment it shows
const markBox = (ev: TakeEvents, id: string): Box | undefined => {
  const m = ev.events.find((e) => e.kind === 'mark' && e.id === id.replace(/[+-]\d+(\.\d+)?$/, ''));
  return m && m.kind === 'mark' ? (m.box as Box | undefined) : undefined;
};
function clampCam(c: Cam, tw: number, th: number): Cam {
  const s = Math.max(1, c.s);
  const hw = tw / (2 * s);
  const hh = th / (2 * s);
  return { ...c, s, cx: clamp(c.cx, hw, tw - hw), cy: clamp(c.cy, hh, th - hh) };
}
/** The pane a shot frames (see Shot). */
function shotPane(sh: Shot, box: Box, ev: TakeEvents): Box | undefined {
  if (sh.pane) return markBox(ev, sh.pane);
  if (typeof sh.box === 'string' && sh.box.startsWith('pane-')) return markBox(ev, sh.box);
  const cx = box[0] + box[2] / 2;
  const cy = box[1] + box[3] / 2;
  let best: Box | undefined;
  for (const e of ev.events) {
    if (e.kind !== 'mark' || !e.id.startsWith('pane-') || !e.box) continue;
    const b = e.box as Box;
    if (cx >= b[0] && cx <= b[0] + b[2] && cy >= b[1] && cy <= b[1] + b[3] && (!best || b[2] * b[3] < best[2] * best[3])) best = b;
  }
  return best;
}
/** The take area a pane keeps visible: its cells and its title row above them (the border line), not the divider. */
const PANE_TITLE = 50; // one terminal row (video/take/lib.sh: 50 px rows)
const paneCrop = (p: Box): Rect => ({ x: p[0] - 5, y: p[1] - PANE_TITLE, w: p[2] + 10, h: p[3] + PANE_TITLE });
function shotCam(sh: Shot, ev: TakeEvents): Cam {
  const full: Cam = { cx: ev.width / 2, cy: ev.height / 2, s: 1 };
  if (sh.full) return full;
  const box = typeof sh.box === 'string' ? markBox(ev, sh.box) : sh.box ?? (typeof sh.at === 'string' ? markBox(ev, sh.at) : undefined);
  if (!box) return { ...full, s: sh.s ?? 1 };
  const s = sh.s ?? clamp(Math.min((0.9 * ev.width) / box[2], (0.8 * ev.height) / box[3]), 1, 1.8);
  const pane = shotPane(sh, box, ev);
  if (!pane) return clampCam({ cx: box[0] + box[2] / 2 + (sh.dx ?? 0), cy: box[1] + box[3] / 2, s }, ev.width, ev.height);
  // A framed pane is placed like a page: on each axis, a pane that fits the view is centred in it (the masked take
  // around it may run past the take's edge); a pane larger than the view keeps the view inside the pane, as near the
  // box as it can (horizontally, from the pane's left edge, moving right only as far as the box's line end needs).
  const c = paneCrop(pane);
  const hw = ev.width / (2 * s);
  const hh = ev.height / (2 * s);
  const fit = (c0: number, len: number, half: number, want: number) => (len <= 2 * half ? c0 + len / 2 : clamp(want, c0 + half, c0 + len - half));
  return { cx: fit(c.x, c.w, hw, box[0] + box[2] + 25 - hw) + (sh.dx ?? 0), cy: fit(c.y, c.h, hh, box[1] + box[3] / 2), s: Math.max(1, s), crop: c };
}
type Key = { at: number; cam: Cam };
function cameraKeys(props: CameraProps | null, pieces: Piece[], ev: TakeEvents): Key[] {
  const keys: Key[] = [{ at: -1, cam: props?.start ? shotCam(props.start, ev) : { cx: ev.width / 2, cy: ev.height / 2, s: 1 } }];
  for (const sh of props?.shots ?? []) {
    const t = sceneOf(pieces, resolveTime(sh.at, ev));
    if (t === null) continue;
    keys.push({ at: Math.max(0, t - LEAD), cam: shotCam(sh, ev) });
  }
  return keys.sort((a, b) => a.at - b.at);
}
function camAt(keys: Key[], t: number): Cam {
  let k = 0;
  while (k + 1 < keys.length && keys[k + 1].at <= t) k++;
  if (k === 0) return keys[0].cam;
  const a = keys[k - 1].cam;
  const b = keys[k].cam;
  // Where the previous move had got to when this one started (moves are short, so this is nearly always `a`).
  const p = stepGrow(t, keys[k].at);
  // While the camera moves between panes both stay visible; the new pane's crop applies once it has arrived.
  const crop = p >= 1 ? b.crop : a.crop && b.crop ? unionRect(a.crop, b.crop) : undefined;
  return { cx: a.cx + (b.cx - a.cx) * p, cy: a.cy + (b.cy - a.cy) * p, s: a.s * Math.pow(b.s / a.s, p), crop };
}
function unionRect(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

// ---------- the pane mask ----------
/** The take's terminal background, measured on the take (the mask matches it, so a masked area reads as empty terminal). */
const TAKE_BG = 'rgb(20, 30, 50)';
/**
 * Bands of the view outside the framed pane, in take px: a band narrower than a third of the view is a sliver
 * and is covered; a wider one is a neighbouring pane in view and is dimmed, so it reads as context.
 */
function paneMask(cam: Cam, tw: number, th: number): { r: Rect; o: number }[] {
  const c = cam.crop;
  if (!c) return [];
  const vw = tw / cam.s;
  const vh = th / cam.s;
  const v: Rect = { x: cam.cx - vw / 2, y: cam.cy - vh / 2, w: vw, h: vh };
  const pad = 40;
  const x0 = v.x - pad, x1 = v.x + v.w + pad, y0 = v.y - pad, y1 = v.y + v.h + pad;
  const op = (inView: number, of: number) => (inView < of / 3 ? 1 : 0.8);
  const bands: { r: Rect; o: number }[] = [];
  const cl = Math.max(c.x, x0), cr = Math.min(c.x + c.w, x1);
  if (c.x > x0) bands.push({ r: { x: x0, y: y0, w: c.x - x0, h: y1 - y0 }, o: op(c.x - v.x, v.w) });
  if (c.x + c.w < x1) bands.push({ r: { x: c.x + c.w, y: y0, w: x1 - c.x - c.w, h: y1 - y0 }, o: op(v.x + v.w - c.x - c.w, v.w) });
  if (c.y > y0) bands.push({ r: { x: cl, y: y0, w: cr - cl, h: c.y - y0 }, o: op(c.y - v.y, v.h) });
  if (c.y + c.h < y1) bands.push({ r: { x: cl, y: c.y + c.h, w: cr - cl, h: y1 - c.y - c.h }, o: op(v.y + v.h - c.y - c.h, v.h) });
  // A text row cut by the top or bottom edge of the view is covered, so the stage shows whole rows only.
  const ct = Math.max(c.y, y0), cb = Math.min(c.y + c.h, y1);
  const topIn = v.y - ROW_GRID;
  const topOff = ((topIn % ROW_PITCH) + ROW_PITCH) % ROW_PITCH; // how far the view's top edge is into a row
  if (v.y > c.y && topOff > ROW_EDGE_OK) bands.push({ r: { x: cl, y: ct, w: cr - cl, h: v.y - topOff + ROW_PITCH + ROW_SPILL - ct }, o: 1 });
  const vb = v.y + v.h;
  const botIn = ((vb - ROW_GRID) % ROW_PITCH + ROW_PITCH) % ROW_PITCH; // how much of the bottom row is in view
  if (vb < c.y + c.h && botIn > 0 && botIn < ROW_PITCH - 3) bands.push({ r: { x: cl, y: vb - botIn, w: cr - cl, h: cb - (vb - botIn) }, o: 1 });
  return bands;
}

/**
 * The take's text grid, measured on the take: rows are 50 px from y 24 (every pane's rows sit on it), glyph ink
 * from +10 to +49. A view edge at most ROW_EDGE_OK px into a row cuts no ink.
 */
const ROW_GRID = 24;
const ROW_PITCH = 50;
const ROW_EDGE_OK = 8;
/** Descender ink spills up to 2 px into the next row; masks at a row boundary reach this far past it (the video is scaled, so 2 px blur into 3). */
const ROW_SPILL = 3;

/**
 * Seams under each pane: the font's descenders reach 1 to 2 px below a 50 px cell, and the terminal never redraws
 * the row under a pane's last row (the unused strip under pane A, the title row under pane B), so ink from lines
 * that have since scrolled stays there. Measured on the take at y 1574-1575 under pane A and 924-925 under pane B.
 */
function paneSeams(ev: TakeEvents): Rect[] {
  return ['pane-a', 'pane-b', 'pane-c'].flatMap((id) => {
    const b = markBox(ev, id);
    return b ? [{ x: b[0], y: b[1] + b[3] - ROW_SPILL / 2, w: b[2], h: ROW_SPILL * 2 }] : [];
  });
}

// ---------- context ----------
type TakeCtx = {
  takeTime: number;
  rate: number;
  toScreen: (x: number, y: number) => [number, number];
  events: TakeEvents;
  sceneTime: number;
  /** Scene seconds when the take reached take time t, or null when that moment is not in this scene. */
  sceneOf: (t: number) => number | null;
  cam: Cam;
  /** Screen pixels per take pixel at the current zoom. */
  px: number;
  pieces: Piece[];
};
const Ctx = createContext<TakeCtx | null>(null);
export function useTake(): TakeCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useTake() must be used inside <DemoTake>');
  return c;
}
/** Scene seconds of a take time or mark, or null when it is not in this scene. */
export function useAt(at: number | string): number | null {
  const { events, sceneOf: so } = useTake();
  return so(resolveTime(at, events));
}

// ---------- DemoTake ----------
export const DemoTake: React.FC<{ scene?: string; fit?: Fit; children?: React.ReactNode }> = ({ scene, fit: fitProp, children }) => {
  const f = useCurrentFrame();
  const ev = DEMO.events;
  const fit = fitProp ?? (scene ? DEMO.fits[scene] : undefined);
  const camProps = useMemo(() => {
    const el = React.Children.toArray(children).find((c) => React.isValidElement(c) && c.type === Camera);
    return el ? ((el as React.ReactElement<CameraProps>).props ?? {}) : null;
  }, [children]);
  const keys = useMemo(() => (ev && fit?.ok ? cameraKeys(camProps, fit.pieces, ev) : []), [camProps, ev, fit]);
  if (!ev || !fit?.ok) return null;
  const sceneTime = f / FPS;
  const { take, rate } = takeAt(fit.pieces, sceneTime);
  const cam = camAt(keys, sceneTime);
  const k = STAGE.w / ev.width;
  const px = k * cam.s;
  const toScreen = (x: number, y: number): [number, number] => [STAGE.x + STAGE.w / 2 + (x - cam.cx) * px, STAGE.y + STAGE.h / 2 + (y - cam.cy) * px];
  const value: TakeCtx = { takeTime: take, rate, toScreen, events: ev, sceneTime, sceneOf: (t) => sceneOf(fit.pieces, t), cam, px, pieces: fit.pieces };
  const src = staticFile(`footage/${ev.take}`);
  const last = fit.pieces[fit.pieces.length - 1];
  const holdFrom = Math.round(last.sceneTo * FPS);
  const still = (t: number) => (
    <Freeze frame={0}>
      <OffthreadVideo src={src} trimBefore={Math.max(0, Math.round(t * FPS) - 1)} muted style={{ width: '100%', height: '100%', display: 'block' }} />
    </Freeze>
  );
  const video = (p: Piece) => (p.rate === 0 ? still(p.takeFrom) : (
    <OffthreadVideo src={src} trimBefore={Math.round(p.takeFrom * FPS)} playbackRate={p.rate} muted style={{ width: '100%', height: '100%', display: 'block' }} />
  ));
  return (
    <Ctx.Provider value={value}>
      <AbsoluteFill data-audit="take">
        <div style={{ position: 'absolute', left: STAGE.x, top: STAGE.y, width: STAGE.w, height: STAGE.h, overflow: 'hidden', background: term.panel, borderRadius: 8 }}>
          <div style={{ position: 'absolute', left: STAGE.w / 2 - cam.cx * px, top: STAGE.h / 2 - cam.cy * px, width: ev.width * px, height: ev.height * px }}>
            {fit.pieces.map((p, n) => {
              const from = Math.round(p.sceneFrom * FPS);
              const dur = Math.round(p.sceneTo * FPS) - from;
              return dur > 0 ? (
                <Sequence key={n} from={from} durationInFrames={dur} layout="none">
                  {video(p)}
                </Sequence>
              ) : null;
            })}
            {fit.holdSeconds > 0 ? (
              <Sequence from={holdFrom} layout="none">
                {still(last.takeTo)}
              </Sequence>
            ) : null}
            {paneSeams(ev).map((r, i) => (
              <div key={`s${i}`} style={{ position: 'absolute', left: r.x * px, top: r.y * px, width: r.w * px, height: r.h * px, background: TAKE_BG }} />
            ))}
            {paneMask(cam, ev.width, ev.height).map((m, i) => (
              <div key={`m${i}`} style={{ position: 'absolute', left: m.r.x * px, top: m.r.y * px, width: m.r.w * px, height: m.r.h * px, background: TAKE_BG, opacity: m.o }} />
            ))}
          </div>
        </div>
        {children}
      </AbsoluteFill>
    </Ctx.Provider>
  );
};

/** Clips overlays drawn on the take to the stage. */
const OnStage: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div style={{ position: 'absolute', left: STAGE.x, top: STAGE.y, width: STAGE.w, height: STAGE.h, overflow: 'hidden', borderRadius: 8 }}>
    <div style={{ position: 'absolute', left: -STAGE.x, top: -STAGE.y }}>{children}</div>
  </div>
);

/**
 * A mark box trimmed to the ink of its rows. A box is whole terminal rows (50 px); a row's glyphs sit in its lower
 * 40 px (measured on the take: ink from 10 px below the row top to its bottom), so a box is drawn from 6 px into
 * its first row to 2 px past its last: its top edge never touches the descenders of the row above.
 */
const ROW_INK_TOP = 6;
const ROW_INK_BOTTOM = 2;
/** Take px from a trimmed box's bottom (row top + 52) up to its margin-note underline (row top + 44). */
const UNDERLINE_RISE = 8;
const trimRows = (b: Box): Box => [b[0], b[1] + ROW_INK_TOP, b[2], b[3] - ROW_INK_TOP + ROW_INK_BOTTOM];
/** Screen rect of a mark box (or take-pixel box) at the current camera, trimmed to its rows' ink. */
function useScreenBox(box: string | Box | undefined, fallbackMark?: string): Rect | null {
  const { events, toScreen, px } = useTake();
  const raw = typeof box === 'string' ? markBox(events, box) : box ?? (fallbackMark ? markBox(events, fallbackMark) : undefined);
  if (!raw) return null;
  const b = trimRows(raw);
  const [x, y] = toScreen(b[0], b[1]);
  return { x, y, w: b[2] * px, h: b[3] * px };
}

// ---------- margin pieces (paper style: ink on paper, thin rules, no shadows) ----------
const marginCard: React.CSSProperties = { position: 'absolute', left: MARGIN.x, width: MARGIN.w, boxSizing: 'border-box', color: PAPER_INK, fontFamily: font.sans };

/**
 * A margin note: Source Serif italic, 30 px, level with the line it annotates, joined to it by a thin rule that
 * underlines the boxed text and runs out to the margin. Shown from `at` for `hold` seconds (at least 1.8).
 */
export const MarginNote: React.FC<{ at: number | string; text: string; line?: string | Box; lineUntil?: string; hold?: number; tone?: string; y?: number }> = ({ at, text, line, lineUntil, hold = 3, tone = color.accent, y }) => {
  const { sceneTime, px } = useTake();
  const s = useAt(at);
  // A mark's box is where its line was printed; once later output scrolls the pane (the mark `lineUntil`), the rule is dropped.
  const until = useAt(lineUntil ?? at);
  const b = useScreenBox(line, typeof at === 'string' ? at : undefined);
  if (s === null) return null;
  if (!stepOn(sceneTime, s, s + Math.max(1.8, hold))) return null;
  const words = text.split(/\s+/).length;
  if (words > 5) throw new Error(`margin note "${text}" has ${words} words; five at most`);
  const noteH = 72; // up to two lines of 36 px
  // The underline sits just under the text's baseline (take row: ink from +10 to +49, baseline at about +38), well clear of the next row's ink.
  const lineY = b ? b.y + b.h - UNDERLINE_RISE * px : null;
  const top = clamp(y ?? (lineY !== null ? lineY - noteH / 2 : SLOT.notesTop), SLOT.notesTop - 40, NOTES_BOTTOM - noteH);
  const g = stepGrow(sceneTime, s);
  // The rule is drawn only while its line is on the stage: a box the camera has moved off (left, right, above or below) gets the note alone.
  const scrolled = lineUntil !== undefined && until !== null && sceneTime >= until;
  const visible = !scrolled && b && lineY !== null && lineY > STAGE.y && lineY < STAGE_BOTTOM && b.x + b.w > STAGE.x && b.x < STAGE.x + STAGE.w;
  const ux1 = b ? Math.min(b.x + b.w, STAGE.x + STAGE.w) : 0;
  return (
    <>
      {visible && b ? (
        <svg width={1920} height={STAGE_BOTTOM} style={{ position: 'absolute', left: 0, top: 0 }}>
          <line x1={Math.max(b.x, STAGE.x)} y1={lineY!} x2={Math.max(b.x, STAGE.x) + (ux1 - Math.max(b.x, STAGE.x)) * g} y2={lineY!} stroke={tone} strokeWidth={4} />
          {g >= 1 ? <polyline points={`${ux1},${lineY} ${STAGE.x + STAGE.w + 6},${lineY} ${MARGIN.x - 8},${top + noteH / 2}`} fill="none" stroke={tone} strokeWidth={1.5} /> : null}
        </svg>
      ) : null}
      <div style={{ ...marginCard, top, height: noteH, display: 'flex', alignItems: 'center', fontFamily: font.title, fontStyle: 'italic', fontSize: 30, lineHeight: '36px', color: PAPER_INK, textWrap: 'balance' } as React.CSSProperties}>{text}</div>
    </>
  );
};

/** "N× speed" while the current piece plays faster than real time: every sped stretch is labelled. */
export const SpeedBadge: React.FC = () => {
  const { rate } = useTake();
  if (!(rate > 1.05)) return null;
  const label = rate < 2 ? rate.toFixed(1) : String(Math.round(rate));
  return (
    <div style={{ ...marginCard, top: SLOT.speed, height: 52, display: 'flex', alignItems: 'center', gap: 12, padding: '0 16px', border: `2px solid ${color.accent2}`, borderRadius: 8, fontFamily: font.mono, fontSize: type.small, fontWeight: 600, color: color.accent2, width: 'auto' }}>
      <svg width={24} height={24} viewBox="0 0 24 24"><path d="M4 5l8 7-8 7V5zm8 0l8 7-8 7V5z" fill={color.accent2} /></svg>
      {label}× speed
    </div>
  );
};

/**
 * Real elapsed take time between two marks, ticking in take time so it stays true when the footage is sped up.
 * With `ruler`, a one-second ruler under the number fills in steps of 0.1 s (the P6 instrument).
 * With `show`, the timer appears earlier, at 0, and waits for `from` (the narration introduces it first).
 */
export const LatencyTimer: React.FC<{ from: string; to: string; label: string; hide?: number | string; ruler?: number; show?: string }> = ({ from, to, label, hide, ruler, show }) => {
  const { takeTime, events, sceneOf: so, sceneTime } = useTake();
  const t0 = resolveTime(from, events);
  const t1 = resolveTime(to, events);
  const start = so(resolveTime(show ?? from, events));
  if (start === null) return null;
  const hs = hide === undefined ? null : so(resolveTime(hide, events));
  if (!stepOn(sceneTime, start, hs === null ? 1e9 : hs)) return null;
  const done = takeTime >= t1;
  const v = clamp(takeTime - t0, 0, t1 - t0);
  const tone = done ? color.accent : PAPER_INK;
  const rw = MARGIN.w - 32;
  return (
    <div style={{ ...marginCard, top: SLOT.timer, padding: '10px 16px 12px', borderLeft: `4px solid ${tone}`, fontVariantNumeric: 'tabular-nums' }}>
      <div style={{ fontSize: type.small, fontWeight: 500, lineHeight: '34px', color: color.muted }}>{label}</div>
      <div style={{ fontFamily: font.mono, fontSize: 52, fontWeight: 600, lineHeight: '64px', color: tone }}>{v.toFixed(ruler ? 2 : 1)} s</div>
      {ruler ? (
        <svg width={rw} height={34} style={{ display: 'block', marginTop: 4 }}>
          {Array.from({ length: Math.round(ruler * 10) + 1 }, (_, i) => {
            const x = 2 + (i / (ruler * 10)) * (rw - 4);
            return <line key={i} x1={x} y1={i % 10 === 0 ? 4 : 14} x2={x} y2={26} stroke={color.muted} strokeWidth={i % 10 === 0 ? 2 : 1} />;
          })}
          <rect x={2} y={14} width={(Math.floor(v * 10) / 10 / ruler) * (rw - 4)} height={12} fill={done ? color.fail : color.accent2} />
        </svg>
      ) : null}
    </div>
  );
};

/** An outline around a mark box (or take-pixel box), stepped on at `at`. */
export const Outline: React.FC<{ at: number | string; box?: string | Box; tone?: string; hold?: number }> = ({ at, box, tone = term.accent, hold = 3 }) => {
  const { sceneTime } = useTake();
  const s = useAt(at);
  const b = useScreenBox(box, typeof at === 'string' ? at : undefined);
  if (s === null || !b || !stepOn(sceneTime, s, s + hold)) return null;
  return (
    <OnStage>
      <div style={{ position: 'absolute', left: b.x - 8, top: b.y - 3, width: b.w + 16, height: b.h + 6, border: `3px solid ${tone}`, borderRadius: 6, boxSizing: 'border-box' }} />
    </OnStage>
  );
};

/** A band that sweeps across a line of the take in four stepped moves and stays for `hold` seconds. */
export const Sweep: React.FC<{ at: number | string; box?: string | Box; tone?: string; hold?: number }> = ({ at, box, tone = term.fail, hold = 2.5 }) => {
  const { sceneTime } = useTake();
  const s = useAt(at);
  const b = useScreenBox(box, typeof at === 'string' ? at : undefined);
  if (s === null || !b || !stepOn(sceneTime, s, s + hold)) return null;
  const g = stepGrow(sceneTime, s);
  return (
    <OnStage>
      <div style={{ position: 'absolute', left: b.x - 8, top: b.y - 3, width: (b.w + 16) * g, height: b.h + 6, background: tone, opacity: 0.28, borderRadius: 4 }} />
      <div style={{ position: 'absolute', left: b.x - 8, top: b.y - 3, width: b.w + 16, height: b.h + 6, border: `3px solid ${tone}`, borderRadius: 4, boxSizing: 'border-box', opacity: g >= 1 ? 1 : 0 }} />
    </OnStage>
  );
};

/** The disclosure chip, in the margin above its bottom edge (counts as one overlay). */
export const TakeChip: React.FC<{ at: number | string; dur: number; text: string }> = ({ at, dur, text }) => {
  const { sceneTime } = useTake();
  const s = useAt(at);
  if (s === null || !stepOn(sceneTime, s, s + dur)) return null;
  return (
    <div style={{ ...marginCard, top: undefined, bottom: 1080 - SLOT.chipBottom, padding: '10px 14px', border: `2px solid ${color.line}`, borderRadius: 8, background: '#fffdf8', fontSize: type.small, lineHeight: '34px', fontWeight: 500, textWrap: 'balance' } as React.CSSProperties}>
      {text}
    </div>
  );
};

// ---------- architecture diagram in the margin ----------
export type ArchStep = { id: string; label: string; at: number | string };
/** A small stacked diagram in the margin; the step whose time most recently passed is filled teal. */
export const ArchPip: React.FC<{ steps: ArchStep[]; from: number | string; to?: number | string; top?: number }> = ({ steps, from, to, top = 470 }) => {
  const { takeTime, events, sceneTime, sceneOf: so } = useTake();
  const s = so(resolveTime(from, events));
  const e = to === undefined ? 1e9 : so(resolveTime(to, events)) ?? 1e9;
  if (s === null || !stepOn(sceneTime, s, e)) return null;
  const times = steps.map((x) => resolveTime(x.at, events));
  let active = -1;
  times.forEach((t, i) => {
    if (t <= takeTime && (active < 0 || t >= times[active])) active = i;
  });
  const nodeH = 50;
  const gap = 22;
  return (
    <div style={{ ...marginCard, top }}>
      {steps.map((st, i) => {
        const on = i === active;
        return (
          <React.Fragment key={st.id}>
            {i > 0 ? <div style={{ width: 2, height: gap, marginLeft: 24, background: color.line }} /> : null}
            <div style={{ minHeight: nodeH, display: 'flex', alignItems: 'center', padding: '6px 14px', borderRadius: 6, border: `2px solid ${on ? color.accent : color.line}`, background: on ? color.accent : 'transparent', color: on ? color.accentInk : PAPER_INK, fontFamily: font.sans, fontSize: type.small, lineHeight: '34px', fontWeight: on ? 600 : 500, boxSizing: 'border-box', textWrap: 'balance' } as React.CSSProperties}>{st.label}</div>
          </React.Fragment>
        );
      })}
    </div>
  );
};
