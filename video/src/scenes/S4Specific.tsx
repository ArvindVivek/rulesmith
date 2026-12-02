// Scene 4: what is specific to QNX. The pieces QNX supplies, drawn as one diagram that builds as each is named;
// the one line of process listing that shows the priority; then the finding that changed the design, as ten clock
// steps in which one is late and is counted.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { clips, numbers, scene } from '../data';
import { ArchDiagram, ArchEdge, ArchNode } from '../kit/ArchDiagram';
import { StatCard } from '../kit/Charts';
import { Terminal } from '../kit/Terminal';
import { color, font, space, tw, type } from '../kit/theme';
import { cue, sceneFrames } from '../kit/timing';
import { SlotChip, TargetChip } from './parts';
import { TERM_FONT } from './layout';

const s = scene('specific');
const dur = sceneFrames(s);
const cPath = cue(s, 'The file comes from');
const cTimer = cue(s, 'timer pulses');
const cIono = cue(s, 'ionotify');
const cSlog = cue(s, 'slogger2');
const cFind = cue(s, 'One finding');
const cClock = cue(s, 'so the monitor steps');
const cCount = cue(s, 'counts every late step');
const PHASE = cFind - 8; // the diagram gives way to the clock steps

const nodes: ArchNode[] = [
  { id: 'timer', x: 0, y: 0, w: 440, h: 130, title: 'Timer pulse', sub: `priority ${numbers.monitor.priority}`, at: cTimer },
  { id: 'monitor', x: 660, y: 0, w: 440, h: 130, title: 'Monitor', sub: 'one QNX thread', at: cPath - 6, tone: 'accent' },
  { id: 'watcher', x: 1320, y: 0, w: 440, h: 130, title: 'Watcher', sub: 'wakes on an event', at: cIono },
  { id: 'path', x: 320, y: 300, w: 480, h: 130, title: 'Path namespace', sub: 'each rule is a file', at: cPath },
  { id: 'slog', x: 960, y: 300, w: 480, h: 130, title: 'slogger2', sub: 'the system log', at: cSlog },
];
const edges: ArchEdge[] = [
  { from: 'path', to: 'monitor', at: cPath + 12, offset: -90, tone: 'accent' },
  { from: 'timer', to: 'monitor', at: cTimer + 12, label: 'every step', tone: 'accent', packets: { from: cTimer + 30, to: PHASE - 6, period: 30 } },
  { from: 'monitor', to: 'watcher', at: cIono + 12, label: 'ionotify', tone: 'accent' },
  { from: 'monitor', to: 'slog', at: cSlog + 12, offset: 90, tone: 'accent' },
];

export const S4Specific: React.FC = () => {
  const frame = useCurrentFrame();
  const a1 = 1 - tw(frame, PHASE, 12);
  const a2 = tw(frame, PHASE + 12, 12);
  return (
    <AbsoluteFill>
      {a1 > 0 ? (
        <div style={{ opacity: a1 }}>
          <ArchDiagram style={{ position: 'absolute', left: space.margin, top: 130 }} width={1760} height={440} nodes={nodes} edges={edges} ghost={0.3} />
          <div style={{ position: 'absolute', left: space.margin, top: 604, opacity: tw(frame, 8, 12) }}>
            <Terminal
              clip={clips.pump}
              width={1760}
              height={214}
              prompt="qnx# "
              camera={[{ at: 0, top: 'pidin -p rulesmithd', lead: 0, fontSize: TERM_FONT }]}
              timeMap={[
                [0, 7.1],
                [cTimer + 60, 7.95],
                [dur, 7.95],
              ]}
              highlights={[{ from: cTimer + 70, to: PHASE - 6, match: '30f RECEIVE', tone: 'accent2', dim: false }]}
            />
          </div>
          <TargetChip scene="specific" from={cTimer} to={PHASE} />
        </div>
      ) : null}
      {a2 > 0 ? <ClockSteps opacity={a2} /> : null}
    </AbsoluteFill>
  );
};

// ---- ten clock steps, one of them late --------------------------------------------------------------------------------
const STEPS = 10;
const LATE = 6; // the seventh step
const BW = 164;
const GAP = 13;

const ClockSteps: React.FC<{ opacity: number }> = ({ opacity }) => {
  const frame = useCurrentFrame();
  // the steps begin soon after the title and are paced so that the late one lands as "counts every late step" is spoken
  // The late step is on screen before "so the monitor steps by the clock" and stays through the rest of the sentence.
  const sp = Math.max(10, Math.min(36, Math.round((cClock - 14 - (PHASE + 40) - 12) / LATE)));
  const base = Math.max(PHASE + 30, cClock - 14 - LATE * sp - 12);
  return (
    <div style={{ position: 'absolute', inset: 0, opacity }}>
      <div style={{ position: 'absolute', left: space.margin, top: 130, width: 1760, fontFamily: font.title, fontSize: 56, fontWeight: 600, lineHeight: '68px' }}>QNX timers fire on the clock tick</div>
      <div style={{ position: 'absolute', left: space.margin, top: 270, width: 1760, height: 190 }}>
        {Array.from({ length: STEPS }, (_, k) => {
          const slot = base + k * sp;
          const late = k === LATE;
          const at = late ? slot + 12 : slot;
          const lit = tw(frame, at, 6);
          const caught = frame >= slot + 12;
          const x = k * (BW + GAP);
          return (
            <div key={k} style={{ position: 'absolute', left: x, top: 0, width: BW, height: 190, boxSizing: 'border-box', border: `3px solid ${late && frame >= slot ? color.fail : color.line}`, borderRadius: 14, background: color.panel, opacity: tw(frame, PHASE + 12 + k * 3, 10) }}>
              <div style={{ position: 'absolute', left: 14, top: 8, fontFamily: font.mono, fontSize: type.small, color: color.muted, lineHeight: '34px' }}>{k + 1}</div>
              <div style={{ position: 'absolute', left: late ? BW - 84 : BW / 2 - 28, top: 92, width: 56, height: 56, borderRadius: 28, background: late ? color.fail : color.accent, opacity: lit, transform: `scale(${0.6 + 0.4 * lit})` }} />
              {late && frame >= slot && !caught ? <div style={{ position: 'absolute', left: 20, top: 108, width: 56, height: 24, borderRadius: 12, border: `3px dashed ${color.fail}`, boxSizing: 'border-box' }} /> : null}
            </div>
          );
        })}
      </div>
      <div style={{ position: 'absolute', left: space.margin + LATE * (BW + GAP), top: 468, width: BW, textAlign: 'center', fontFamily: font.mono, fontSize: type.small, fontWeight: 700, color: color.fail, lineHeight: '38px', opacity: tw(frame, base + LATE * sp + 12, 10) }}>late</div>
      <div style={{ position: 'absolute', left: space.margin, top: 580, display: 'flex', gap: 24, alignItems: 'center' }}>
        <StatCard value={1} label="late step, counted" start={PHASE + 24} land={base + LATE * sp + 12} width={560} height={206} tone={color.fail} />
        <div style={{ width: 1000, fontFamily: font.title, fontSize: 50, fontStyle: 'italic', lineHeight: '62px', color: color.ink, opacity: tw(frame, cClock, 14) }}>Steps follow the clock, not the wake-ups.</div>
      </div>
    </div>
  );
};
