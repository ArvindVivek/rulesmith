// The four graphic scenes of "The margin" (doc 15, section 4.4): the sentence (P1), what QNX supplies (P8), three
// checks (P9) and the close (P10). The look is the page: ink on paper, serif text, thin rules, and stepped motion
// (everything moves in whole steps of motion.step frames; nothing glides). Numbers here come from evidence/
// (numbers in data.ts); the take's own numbers appear only over the take.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { captions, numbers, product, requirement, scene } from '../data';
import { BarChart, fmt } from '../kit/Charts';
import { STAGE } from '../kit/demo';
import { Passage } from '../kit/Passage';
import { StepTrace } from '../kit/StepTrace';
import { color, font, motion, space, term, tw, type } from '../kit/theme';
import { cue, sceneFrames } from '../kit/timing';
import { Chip, QnxLogo, Rise } from '../kit/UI';

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** 0 to 1 in four steps of motion.step frames from `start` (the camera's step, used for every move here). */
const step4 = (frame: number, start: number) => clamp(Math.floor((frame - start) / motion.step + 1) / 4, 0, 1);
/** Stepped on/off: visible from `from` to `to` (frames), no fades. */
const on = (frame: number, from: number, to = 1e9) => frame >= from && frame < to;

/** The disclosure chip on a graphic page, lower left inside the content band. */
const Disclosure: React.FC<{ from: number; to?: number }> = ({ from, to }) => {
  const frame = useCurrentFrame();
  if (!on(frame, from, to)) return null;
  return (
    <div style={{ position: 'absolute', left: space.margin, top: 832, height: 56, padding: '0 24px', display: 'flex', alignItems: 'center', border: `2px solid ${color.line}`, borderRadius: 8, background: '#fffdf8', fontFamily: font.sans, fontSize: type.small, fontWeight: 500, color: color.ink, whiteSpace: 'nowrap', boxSizing: 'border-box' }}>
      {captions.target}
    </div>
  );
};

// ---------- P1: the sentence ----------
const sP = scene('problem');
const durP = sceneFrames(sP);
const cLimit = cue(sP, 'ten psi');
const cSilent = cue(sP, 'does not say how quickly');
// The card types from frame 0 (about 14 characters a second) and has finished before "ten psi" is said.
const typeFpw = Math.max(4, Math.min(11, Math.floor((cLimit - 12) / requirement.text.split(/\s+/).length)));
const CARD = { x: space.margin, y: 170, w: 1760, h: 460 };
const SETTLE = durP - 4 * motion.step - 6; // the card steps into the stage, then the page turns to the take
/** The frame of the film at which the sentence card starts to step into the stage (the header leaves then). */
export const problemSettle = SETTLE;

/** P1: the requirement types onto a paper card; the limit turns teal, the gap is marked, and the card steps into the stage. */
export const Problem: React.FC = () => {
  const frame = useCurrentFrame();
  const p = step4(frame, SETTLE);
  const box = { x: CARD.x + (STAGE.x - CARD.x) * p, y: CARD.y + (STAGE.y - CARD.y) * p, w: CARD.w + (STAGE.w - CARD.w) * p, h: CARD.h + (STAGE.h - CARD.h) * p };
  const ink = p >= 0.75;
  return (
    <AbsoluteFill>
      <div style={{ position: 'absolute', left: box.x, top: box.y, width: box.w, height: box.h, boxSizing: 'border-box', padding: '36px 44px', background: ink ? term.panel : '#fffdf8', border: `2px solid ${ink ? term.line : color.line}`, borderRadius: p > 0 ? 8 : space.radius, overflow: 'hidden' }}>
        {p < 0.5 ? (
          <>
            <div style={{ fontFamily: font.title, fontSize: type.small + 4, fontVariant: 'small-caps', letterSpacing: 2, color: color.muted, marginBottom: 18, whiteSpace: 'nowrap' }}>
              open infusion pump requirement {requirement.id}
            </div>
            <Passage
              text={requirement.text}
              size={60}
              lineHeight={84}
              width={1660}
              typeIn={{ start: 0, framesPerWord: typeFpw }}
              spans={[{ match: 'Pdo = 10 psi', tone: 'accent', start: cLimit }]}
              gap={{ label: 'how quickly?', start: cSilent }}
            />
          </>
        ) : null}
      </div>
    </AbsoluteFill>
  );
};

// ---------- P8: what QNX supplies ----------
const sQ = scene('qnx');
const cPath = cue(sQ, 'the path namespace');
const cTimer = cue(sQ, 'timer pulses');
const cWatch = cue(sQ, 'ionotify');
const cLog = cue(sQ, 'slogger2');
const cTick = cue(sQ, 'Timers fire');
const cLate = cue(sQ, 'counts every late step');
const NODES = [
  { label: '/dev/rulesmith', mono: true, at: cPath },
  { label: 'timer pulse, priority 30', at: cTimer },
  { label: 'monitor step', at: cTimer + 9 },
  { label: 'ionotify watcher', at: cWatch },
  { label: 'slogger2 log', mono: true, at: cLog },
];
const TICKS = 10;
const LATE = 6; // the seventh step runs late

/** P8: the same five pieces the take showed, as a page; under them ten clock ticks, one step late and counted. */
export const Qnx: React.FC = () => {
  const frame = useCurrentFrame();
  const nw = 316;
  const gap = (1760 - 5 * nw) / 4;
  const ax = { x: space.margin + 60, y: 560, w: 1640, h: 200 };
  const dx = ax.w / TICKS;
  const perTick = 9; // frames per tick drawn
  const shown = clamp(Math.floor((frame - cTick) / perTick) + 1, 0, TICKS);
  const lateOn = frame >= cLate - 6 && shown > LATE;
  return (
    <AbsoluteFill>
      <div style={{ position: 'absolute', left: space.margin, top: 190, width: 1760, height: 150 }}>
        {NODES.map((n, i) => {
          const x = i * (nw + gap);
          const v = frame >= n.at;
          return (
            <React.Fragment key={n.label}>
              {i > 0 ? <div style={{ position: 'absolute', left: x - gap, top: 74, width: gap, height: 2, background: color.ink, opacity: v ? 1 : 0 }} /> : null}
              <div style={{ position: 'absolute', left: x, top: 0, width: nw, height: 150, boxSizing: 'border-box', padding: '0 22px', display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', border: `2px solid ${i === 2 ? color.accent : color.ink}`, borderRadius: 8, background: '#fffdf8', fontFamily: n.mono ? font.mono : font.title, fontSize: n.mono ? 30 : 36, lineHeight: '44px', fontWeight: 600, color: i === 2 ? color.accent : color.ink, opacity: v ? 1 : 0, textWrap: 'balance' } as React.CSSProperties}>
                {n.label}
              </div>
            </React.Fragment>
          );
        })}
      </div>
      {/* ten clock ticks; the monitor steps on each, and the seventh step is late */}
      <svg width={1920} height={1080} style={{ position: 'absolute', left: 0, top: 0 }}>
        {frame >= cTick ? <line x1={ax.x} y1={ax.y + ax.h} x2={ax.x + ax.w} y2={ax.y + ax.h} stroke={color.ink} strokeWidth={2} /> : null}
        {Array.from({ length: shown }, (_, i) => {
          const x = ax.x + i * dx;
          const late = i === LATE;
          const sx = late ? x + dx * 0.55 : x;
          return (
            <g key={i}>
              <line x1={x} y1={ax.y + ax.h - 18} x2={x} y2={ax.y + ax.h + 18} stroke={color.ink} strokeWidth={2} />
              <path d={`M ${sx} ${ax.y + ax.h} V ${ax.y + 40} H ${sx + 22}`} fill="none" stroke={late && lateOn ? color.fail : color.accent} strokeWidth={5} />
            </g>
          );
        })}
      </svg>
      {lateOn ? (
        <div style={{ position: 'absolute', left: ax.x + LATE * dx + dx * 0.55 - 40, top: ax.y - 46, height: 48, padding: '0 16px', display: 'flex', alignItems: 'center', border: `2px solid ${color.fail}`, borderRadius: 24, background: '#fffdf8', fontFamily: font.title, fontStyle: 'italic', fontSize: 32, color: color.fail, whiteSpace: 'nowrap' }}>late step, counted</div>
      ) : null}
    </AbsoluteFill>
  );
};

// ---------- P9: three checks ----------
const sC = scene('checks');
const durC = sceneFrames(sC);
const cEq = cue(sC, 'Seventy thousand');
const cNo = cue(sC, 'no verdict differed');
const cMin = cue(sC, 'In one minute');
const cHost = cue(sC, 'the same gaps');
const cTwenty = cue(sC, 'Of twenty real');
const B2 = cMin - 6; // beat 2 replaces beat 1
const B3 = cTwenty - 6; // beat 3 replaces beat 2

/** A beat that turns in like a page (stepped, four steps) and turns out when the next one comes. */
const Beat: React.FC<{ from: number; to: number; children: React.ReactNode }> = ({ from, to, children }) => {
  const frame = useCurrentFrame();
  if (!on(frame, from, to)) return null;
  const p = step4(frame, from);
  return <div style={{ position: 'absolute', inset: 0, opacity: p, transform: `translateY(${(1 - p) * 8}px)` }}>{children}</div>;
};

const Big: React.FC<{ value: string; label: string; tone?: string; at: number; w: number }> = ({ value, label, tone = color.ink, at, w }) => {
  const frame = useCurrentFrame();
  if (frame < at) return null;
  return (
    <div style={{ width: w }}>
      <div style={{ fontFamily: font.mono, fontSize: 92, fontWeight: 600, lineHeight: '126px', color: tone, whiteSpace: 'nowrap' }}>{value}</div>
      <div style={{ fontFamily: font.title, fontSize: 40, lineHeight: '52px', color: color.ink, whiteSpace: 'nowrap' }}>{label}</div>
    </div>
  );
};

/** P9: the verdicts agree between builds; the late steps and where they come from; the usable drafts, both bars together. */
export const Checks: React.FC = () => {
  const frame = useCurrentFrame();
  const q = numbers.equivalence;
  return (
    <AbsoluteFill>
      <Beat from={0} to={B2}>
        <div style={{ position: 'absolute', left: space.margin, top: 190, fontFamily: font.title, fontStyle: 'italic', fontSize: 44, lineHeight: '56px', color: color.muted }}>host build and QNX build, every tick</div>
        <div style={{ position: 'absolute', left: space.margin, top: 330, display: 'flex', gap: 80 }}>
          <Big value={fmt(q.traces)} label="traces" at={cEq - 3} w={460} />
          <Big value={fmt(q.ticks)} label="ticks" at={cEq + 12} w={620} />
          <Big value={String(q.differ)} label="verdicts differ" tone={color.pass} at={cNo - 3} w={420} />
        </div>
      </Beat>
      <Beat from={B2} to={B3}>
        <div style={{ position: 'absolute', left: space.margin, top: 210, display: 'flex', alignItems: 'baseline', gap: 36 }}>
          <span style={{ fontFamily: font.mono, fontSize: 180, fontWeight: 600, lineHeight: '200px', color: color.accent2 }}>{numbers.late.late}</span>
          <span style={{ fontFamily: font.title, fontSize: 52, lineHeight: '64px' }}>late steps of {fmt(numbers.late.steps)}</span>
        </div>
        {frame >= cHost ? (
          <div style={{ position: 'absolute', left: space.margin, top: 470, fontFamily: font.title, fontStyle: 'italic', fontSize: 48, lineHeight: '60px', color: color.ink, borderLeft: `4px solid ${color.accent2}`, paddingLeft: 24 }}>the same gaps on the host alone</div>
        ) : null}
      </Beat>
      <Beat from={B3} to={durC + 30}>
        <div style={{ position: 'absolute', left: space.margin, top: 180, fontFamily: font.title, fontSize: 52, fontWeight: 600, lineHeight: '64px' }}>Usable drafts from 20 real sentences</div>
        <div style={{ position: 'absolute', left: space.margin, top: 300 }}>
          <BarChart
            width={1760}
            labelW={440}
            valueW={360}
            max={20}
            rowH={170}
            start={B3 + 6}
            starts={[B3 + 6, B3 + 6]}
            instant
            rows={numbers.translations.map((t, i) => ({ label: t.label, value: t.usable, tone: i === 0 ? color.muted : color.accent, text: `${t.usable} of ${t.of}` }))}
          />
        </div>
      </Beat>
      <Disclosure from={B2} />
    </AbsoluteFill>
  );
};

// ---------- P10: the close ----------
const sE = scene('close');
const durE = sceneFrames(sE);
const cOpen = cue(sE, 'Rulesmith is open source');
const END = cOpen - 8;
const N = 24;
const pressure = Array.from({ length: N }, (_, i) => (i < 5 ? 4 : 18));
const alarmLine = Array.from({ length: N }, (_, i) => (i < 16 ? 0 : 1));

/** P10: the sentence returns above one stepped timeline whose late alarm is red; the page turns to the end card. */
export const Close: React.FC = () => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill>
      {frame < END + 16 ? (
        // Under the end card's opaque page once it starts turning in: the audit ignores it.
        <div data-audit={frame >= END ? 'skip' : undefined}>
          <div style={{ position: 'absolute', left: space.margin, top: 150 }}>
            <Passage text={requirement.text} size={50} lineHeight={70} width={1700} spans={[{ match: 'Pdo = 10 psi', tone: 'accent', start: 0 }]} gap={{ label: 'how quickly?', start: 0 }} />
          </div>
          <svg width={1920} height={1080} style={{ position: 'absolute', left: 0, top: 0 }}>
            <line x1={space.margin} y1={760} x2={1840} y2={760} stroke={color.line} strokeWidth={2} />
            <StepTrace values={pressure} lo={0} hi={20} x={space.margin} y={470} w={1760} h={180} start={4} perStep={3} tone={color.accent} />
            <StepTrace values={alarmLine} lo={0} hi={1} x={space.margin} y={680} w={1760} h={70} start={4} perStep={3} tone={color.ink} lateFrom={15} />
          </svg>
        </div>
      ) : null}
      <EndCard start={END} />
    </AbsoluteFill>
  );
};

/** The end card: name, tagline, repo, license and category, the QNX logo, "every number comes from a real run". */
export const EndCard: React.FC<{ start: number }> = ({ start }) => {
  const frame = useCurrentFrame();
  if (frame < start) return null;
  const p = step4(frame, start);
  return (
    <AbsoluteFill style={{ opacity: p }}>
      <div style={{ position: 'absolute', inset: 0, background: color.bg }} />
      <div style={{ position: 'absolute', left: space.margin, top: 150, width: 1760 }}>
        <div style={{ fontFamily: font.mono, fontSize: 176, fontWeight: 700, color: color.accent, lineHeight: '190px' }}>{product.name}</div>
        <div style={{ fontFamily: font.title, fontSize: 56, fontWeight: 600, lineHeight: '68px', marginTop: 40 }}>{product.tagline}</div>
        <Rise start={start + 10} style={{ fontFamily: font.mono, fontSize: 54, fontWeight: 700, lineHeight: '64px', marginTop: 48 }}>
          {product.repo}
        </Rise>
        <div style={{ display: 'flex', gap: 18, marginTop: 36 }}>
          <Chip start={start + 18}>{product.license}</Chip>
          <Chip start={start + 24}>{product.category}</Chip>
        </div>
        <Rise start={start + 30} style={{ display: 'flex', alignItems: 'center', gap: 22, marginTop: 40, fontSize: type.lead, fontWeight: 600, color: color.muted }}>
          <span>built for and measured on</span>
          <QnxLogo height={60} />
          <span style={{ color: color.ink }}>8.0</span>
        </Rise>
      </div>
    </AbsoluteFill>
  );
};

export const closeEnd = durE;
