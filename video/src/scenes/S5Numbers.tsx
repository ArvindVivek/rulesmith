// Scene 5: the measured numbers. Three checks, one after the other: the host and QNX builds agree on every verdict,
// the late steps of the 1 ms timer (with the same kind of gap on the host with no guest), and how many drafts from real
// pump sentences were usable. The end card closes the film.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { captions, clips, numbers, scene } from '../data';
import { BarChart, fmt, StatCard } from '../kit/Charts';
import { Terminal } from '../kit/Terminal';
import { color, fade, font, FPS, space, tw } from '../kit/theme';
import { cue, sceneFrames } from '../kit/timing';
import { EndCard, SlotChip, TargetChip } from './parts';
import { TERM_FONT } from './layout';

const s = scene('numbers');
const dur = sceneFrames(s);
const cThree = cue(s, 'Three checks');
const cTraces = cue(s, 'Seventy thousand');
const cTracesEnd = cue(s, 'traces');
const cMore = cue(s, 'more than');
const cTicksEnd = cue(s, 'ticks');
const cNever = cue(s, 'never differed');
const cIdle = cue(s, 'On an idle PC');
const cHost = cue(s, 'the same gaps');
const cTwenty = cue(s, 'Of twenty real');
const cWhy = cue(s, 'which is why');
const END = dur - Math.round(7 * FPS); // the end card holds for the last 7 s, over the closing sentence
const P1 = cIdle - 8; // checks one gives way to the late steps
const P2 = cTwenty - 8; // the late steps give way to the translations
const q = numbers.equivalence;

export const S5Numbers: React.FC = () => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill>
      {frame < END + 16 ? (
        <>
          <Equivalence />
          <LateSteps />
          <Translations />
        </>
      ) : null}
      <EndCard start={END} />
    </AbsoluteFill>
  );
};

const Equivalence: React.FC = () => {
  const frame = useCurrentFrame();
  const a = 1 - tw(frame, P1, 12);
  if (a <= 0) return null;
  const w = 570;
  return (
    <div style={{ opacity: a }}>
      <div style={{ position: 'absolute', left: space.margin, top: 124, display: 'flex', gap: 25 }}>
        <StatCard value={q.traces} label="traces replayed" detail="host build and QNX build" start={4} countFrom={cTraces} land={cTracesEnd} width={w} height={230} />
        <StatCard value={q.ticks} label="ticks replayed" detail="every verdict compared" start={10} countFrom={cMore} land={cTicksEnd} width={w} height={230} />
        <StatCard value={q.differ} label="verdicts differ" detail="not one, at any tick" start={16} land={cNever} width={w} height={230} tone={color.pass} />
      </div>
      <div style={{ position: 'absolute', left: space.margin, top: 378 }}>
        <Terminal
          clip={clips.checks}
          width={1760}
          height={330}
          prompt="qnx# "
          camera={[
            { at: 0, top: 'follow', fontSize: TERM_FONT },
            { at: cTraces, top: 'TOTAL: 70400', lead: 0, fontSize: TERM_FONT, ease: 14 },
          ]}
          timeMap={[
            [0, 0.1],
            [cTraces - 24, 4.7],
            [cTraces - 23, 47.6],
            [cTraces + 10, 48.8],
            [dur, 48.8],
          ]}
          highlights={[
            { from: 20, to: cTraces - 30, match: '169/169 checks passed', whole: true, tone: 'pass', dim: false },
            { from: 20, to: cTraces - 30, match: '4064/4064 checks passed', whole: true, tone: 'pass', dim: false },
            { from: cTraces + 30, to: P1 - 6, match: 'TOTAL: 70400 traces, 76654000 ticks', tone: 'accent', dim: false },
          ]}
        />
      </div>
      <TargetChip scene="numbers" from={0} to={P1} />
    </div>
  );
};

const LateSteps: React.FC = () => {
  const frame = useCurrentFrame();
  const a = fade(frame, P1 + 4, P2, 12);
  if (a <= 0) return null;
  const rows = [...numbers.lateSteps, { label: numbers.hostLate.label, late: numbers.hostLate.late, steps: numbers.hostLate.steps }];
  const tones = [color.accent, color.muted, color.accent2];
  return (
    <div style={{ opacity: a }}>
      <div style={{ position: 'absolute', left: space.margin, top: 124, fontFamily: font.title, fontSize: 52, fontWeight: 600, lineHeight: '64px' }}>Late steps per thousand ticks</div>
      <div style={{ position: 'absolute', left: space.margin, top: 240 }}>
        <BarChart
          width={1760}
          labelW={500}
          valueW={540}
          max={1.2}
          rowH={190}
          start={cIdle}
          starts={[cIdle + 4, cIdle + 30, cHost]}
          rows={rows.map((r, i) => ({ label: r.label, value: (r.late / r.steps) * 1000, decimals: 2, tone: tones[i], tag: `· ${fmt(r.late)} of ${fmt(r.steps)}` }))}
        />
      </div>
      <SlotChip scene="numbers" slot="target" label={captions.target} from={cIdle + 8} to={P2} tone={color.muted} mono />
    </div>
  );
};

const Translations: React.FC = () => {
  const frame = useCurrentFrame();
  const a = tw(frame, P2 + 4, 12) * (1 - tw(frame, END, 12));
  if (a <= 0) return null;
  return (
    <div style={{ opacity: a }}>
      <div style={{ position: 'absolute', left: space.margin, top: 124, fontFamily: font.title, fontSize: 52, fontWeight: 600, lineHeight: '64px' }}>Usable rules from 20 real sentences</div>
      <div style={{ position: 'absolute', left: space.margin, top: 240 }}>
        <BarChart
          width={1760}
          labelW={500}
          valueW={420}
          max={20}
          rowH={190}
          start={cTwenty}
          starts={[cTwenty + 8, cTwenty + 8]}
          rows={numbers.translations.map((t, i) => ({ label: t.label, value: t.usable, tone: i === 0 ? color.muted : color.accent, text: `${t.usable} of ${t.of}` }))}
        />
      </div>
      <div style={{ position: 'absolute', left: space.margin, top: 680, width: 1500, fontFamily: font.title, fontSize: 50, fontStyle: 'italic', lineHeight: '62px', opacity: tw(frame, cWhy, 14) }}>A person approves the timelines. No AI runs on the device.</div>
    </div>
  );
};
