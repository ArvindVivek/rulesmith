// Scene 2: from the sentence to C. The recording of the draft (host side), then the six timelines an engineer approves,
// the one that must fail drawn in red, then the generated C with its fixed 116 bytes of state.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { captions, clips, numbers, scene } from '../data';
import { Counter, StatCard } from '../kit/Charts';
import { StepTrace } from '../kit/StepTrace';
import { Terminal } from '../kit/Terminal';
import { color, font, space, tw, type } from '../kit/theme';
import { cue, sceneFrames } from '../kit/timing';
import { SlotChip } from './parts';
import { TERM_FONT } from './layout';

const s = scene('sentence');
const dur = sceneFrames(s);
const cDraft = cue(s, 'A model drafts');
const cLatency = cue(s, 'here it chose');
const cSix = cue(s, 'Rulesmith then draws');
const cLate = cue(s, 'including one');
const cGen = cue(s, 'A plain generator');
const cBytes = cue(s, 'which needs 116');
const cBytesLand = cue(s, '116'); // the count has reached 116 when the word is spoken
const cAssume = cue(s, 'records an assumption');
const cReplay = cue(s, 'This demonstration replays');
const T1 = cSix - 6; // the draft recording gives way to the timelines
const T2 = cGen - 6; // the timelines give way to the generated C

export const S2Sentence: React.FC = () => {
  const frame = useCurrentFrame();
  const a1 = 1 - tw(frame, T1 + 4, 12);
  const a2 = Math.min(tw(frame, T1, 12), 1 - tw(frame, T2 + 4, 12));
  const a3 = tw(frame, T2, 12);
  return (
    <AbsoluteFill>
      {a1 > 0 ? (
        <div style={{ position: 'absolute', left: space.margin, top: 124, opacity: a1 }}>
          <Terminal
            clip={clips.sentence}
            width={1760}
            height={296}
            camera={[
              { at: 0, top: 'follow', fontSize: TERM_FONT },
              { at: cDraft + 36, top: 'reply   translate', lead: 0, fontSize: TERM_FONT, ease: 12 },
            ]}
            timeMap={[
              [0, 0],
              [cDraft, 5.1],
              [cDraft + 40, 8.9],
              [T1, 8.9],
            ]}
            highlights={[
              { from: cDraft + 44, to: cDraft + 150, match: 'saved reply replayed, no model call', tone: 'accent2', dim: false },
              { from: cLatency - 6, to: T1 - 4, match: 'limit   pdo_psi = 10 (stated)', whole: true, tone: 'accent', dim: false },
              { from: cLatency - 6, to: T1 - 4, match: 'limit   alarm_latency = 1s (assumed)', whole: true, label: 'assumed', tone: 'accent2', dim: false },
            ]}
          />
          <div style={{ position: 'absolute', left: 0, top: 322, width: 1760, display: 'flex', flexDirection: 'column', gap: 18 }}>
            <Fact start={cDraft + 40} tag="stated" tone={color.accent}>The sentence gives the limit: 10 psi.</Fact>
            <Fact start={cAssume} tag="silent" tone={color.accent2} dashed>It does not say how quickly the alarm must sound.</Fact>
            <Fact start={cLatency} tag="assumed" tone={color.accent2}>The model chose one second, for the engineer to confirm.</Fact>
          </div>
        </div>
      ) : null}
      {a2 > 0 ? <Timelines opacity={a2} /> : null}
      {a3 > 0 ? (
        <div style={{ opacity: a3 }}>
          <div style={{ position: 'absolute', left: space.margin, top: 124 }}>
            <Terminal
              clip={clips.sentence}
              width={1760}
              height={420}
              camera={[
                { at: 0, top: 'follow', fontSize: TERM_FONT },
                { at: T2 + 26, top: '/* rule downstream', lead: 0, fontSize: TERM_FONT, ease: 10 },
              ]}
              timeMap={[
                [T2, 24.45],
                [T2 + 30, 25.97],
                [T2 + 36, 26.0],
                [cBytes - 20, 26.5],
                [dur, 27.0],
              ]}
              highlights={[{ from: cBytes - 6, to: dur - 20, match: 'state 116 bytes', tone: 'accent', dim: false }]}
            />
          </div>
          <div style={{ position: 'absolute', left: space.margin, top: 566, display: 'flex', gap: 24 }}>
            <StatCard value={numbers.rule.stateBytes} label="bytes of fixed state" start={T2 + 30} land={cBytesLand} width={560} height={186} tone={color.accent} />
            <StatCard value={numbers.rule.mallocs} label="memory allocations" start={T2 + 40} land={cBytesLand + 6} width={560} height={186} tone={color.accent} />
          </div>
          <SlotChip scene="sentence" slot="note" label={captions.replay} from={cReplay} to={dur} tone={color.accent2} mono />
          <SlotChip scene="sentence" slot="target" label={captions.host} from={T2} to={dur} mono />
        </div>
      ) : null}
    </AbsoluteFill>
  );
};

const Fact: React.FC<{ start: number; tag: string; tone: string; dashed?: boolean; children: React.ReactNode }> = ({ start, tag, tone, dashed, children }) => {
  const frame = useCurrentFrame();
  const a = tw(frame, start, 12);
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 26, opacity: a, transform: `translateY(${(1 - a) * 10}px)` }}>
      <div style={{ width: 190, boxSizing: 'border-box', textAlign: 'center', padding: '4px 0', border: `3px ${dashed ? 'dashed' : 'solid'} ${tone}`, borderRadius: 12, fontFamily: font.mono, fontSize: type.small, fontWeight: 700, color: tone, lineHeight: '38px' }}>{tag}</div>
      <div style={{ fontFamily: font.title, fontSize: 48, lineHeight: '64px', color: color.ink }}>{children}</div>
    </div>
  );
};

// ---- the six timelines --------------------------------------------------------------------------------------------
type Card = { label: string; ok: boolean; p: number[]; a: number[]; deadline?: number; late?: boolean };
const N = 22;
const mk = (f: (i: number) => number) => Array.from({ length: N }, (_, i) => f(i));
const cards: Card[] = [
  { label: 'Normal pressure', ok: true, p: mk(() => 4), a: mk(() => 0) },
  { label: 'Exactly 10 psi', ok: true, p: mk((i) => (i < 4 ? 4 : 10)), a: mk(() => 0) },
  { label: 'Alarm in time', ok: true, p: mk((i) => (i < 4 ? 4 : 18)), a: mk((i) => (i < 14 ? 0 : 1)), deadline: 14 },
  { label: 'Alarm one step late', ok: false, p: mk((i) => (i < 4 ? 4 : 18)), a: mk((i) => (i < 15 ? 0 : 1)), deadline: 14, late: true },
  { label: 'No alarm', ok: false, p: mk((i) => (i < 4 ? 4 : 18)), a: mk(() => 0) },
  { label: 'Brief spike', ok: false, p: mk((i) => (i === 4 ? 18 : 4)), a: mk(() => 0) },
];

const Timelines: React.FC<{ opacity: number }> = ({ opacity }) => {
  const frame = useCurrentFrame();
  const w = 570;
  const h = 300;
  const lateOn = tw(frame, cLate, 12);
  return (
    <div style={{ position: 'absolute', inset: 0, opacity }}>
      <div style={{ position: 'absolute', left: space.margin, top: 124, width: 1760, display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
        <div style={{ fontFamily: font.title, fontSize: 52, fontWeight: 600, lineHeight: '64px' }}>Six timelines to approve</div>
        <div style={{ fontFamily: font.mono, fontSize: type.body, fontWeight: 700, color: color.pass, opacity: tw(frame, cLate + 70, 14) }}>
          <Counter value={6} start={cLate + 66} dur={12} /> of 6 as expected
        </div>
      </div>
      {cards.map((c, i) => {
        const col = i % 3;
        const row = Math.floor(i / 3);
        const x = space.margin + col * (w + 25);
        const y = 214 + row * (h + 24);
        const st = T1 + 8 + i * 7;
        const a = tw(frame, st, 12);
        const dim = c.late ? 1 : 1 - 0.55 * lateOn;
        const hot = c.late ? lateOn : 0;
        const tone = c.ok ? color.pass : color.fail;
        return (
          <div key={i} style={{ position: 'absolute', left: x, top: y, width: w, height: h, boxSizing: 'border-box', background: hot > 0.5 ? '#fbeceb' : color.panel, border: `${hot > 0.5 ? 4 : 2}px solid ${hot > 0.5 ? color.fail : color.line}`, borderRadius: space.radius, opacity: a * dim }}>
            <div style={{ position: 'absolute', left: 24, top: 18, fontFamily: font.sans, fontSize: type.small, fontWeight: 600, color: color.ink, lineHeight: '38px' }}>{c.label}</div>
            <div style={{ position: 'absolute', left: 24, top: 56, fontFamily: font.mono, fontSize: type.small, fontWeight: 700, color: tone, lineHeight: '34px' }}>{c.ok ? 'should pass' : 'must fail'}</div>
            <svg width={w} height={h} style={{ position: 'absolute', left: 0, top: 0 }}>
              <line x1={24} y1={176} x2={w - 24} y2={176} stroke={color.accent} strokeWidth={2} strokeDasharray="8 6" opacity={0.6} />
              {c.deadline ? <line x1={24 + ((w - 48) / N) * (c.deadline + 1)} y1={104} x2={24 + ((w - 48) / N) * (c.deadline + 1)} y2={282} stroke={color.accent2} strokeWidth={3} strokeDasharray="8 6" /> : null}
              <StepTrace values={c.p} lo={0} hi={22} x={24} y={104} w={w - 48} h={110} start={st + 8} perStep={1} tone={color.accent} stroke={4} />
              <StepTrace values={c.a} lo={0} hi={1} x={24} y={232} w={w - 48} h={40} start={st + 8} perStep={1} tone={color.ink} stroke={4} lateFrom={c.late ? 15 : undefined} lateTone={color.fail} />
            </svg>
          </div>
        );
      })}
    </div>
  );
};
