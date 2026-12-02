// Scene 3: the generated monitor on QNX. The recording of the guest on top; the verdict card flips SAT to VIOLATED
// while a stepped axis counts the ticks from the moment the limit was crossed to the moment the violation is reported.
// The scene ends on the second requirement (an overheating alarm), caught the same way.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { captions, clips, numbers, scene } from '../data';
import { Terminal } from '../kit/Terminal';
import { TimeAxis } from '../kit/TimeAxis';
import { color, easeInOut, font, lerp, space, stepped, tw, type } from '../kit/theme';
import { cue, sceneFrames } from '../kit/timing';
import { SlotChip, TargetChip } from './parts';
import { TERM_FONT } from './layout';

const s = scene('onqnx');
const dur = sceneFrames(s);
const cResmgr = cue(s, 'inside a resource manager');
const cFile = cue(s, 'so each rule');
const cPump = cue(s, 'A simulated pump');
const cAbout = cue(s, 'About one second');
const cVerdict = cue(s, 'the verdict changes');
const cWatcher = cue(s, 'a watcher is notified');
const cLog = cue(s, 'the system log');
const cSecond = cue(s, 'A second requirement');
const v = numbers.violation;
const SWAP = cSecond - 8; // the first recording gives way to the second requirement's

export const S3OnQnx: React.FC = () => {
  const frame = useCurrentFrame();
  const a1 = 1 - tw(frame, SWAP, 12);
  const a2 = tw(frame, SWAP + 4, 12);
  // the cursor walks the ticks from the broken tick to the reported tick between "About one second" and "the verdict changes"
  const run = Math.max(24, cVerdict - cAbout);
  const cursorAt = (f: number): number | null => (f < cAbout ? null : v.brokenTick + Math.round(((v.reportedTick - v.brokenTick) * Math.min(1, (stepped(f) - cAbout) / run))));
  const k = tw(frame, cPump - 12, 20, easeInOut); // the recording is tall until the verdict card comes in
  const flipped = frame >= cVerdict;
  const verdictTone = flipped ? color.fail : color.accent;
  return (
    <AbsoluteFill>
      {a1 > 0 ? (
        <div style={{ opacity: a1 }}>
          <div style={{ position: 'absolute', left: space.margin, top: 124 }}>
            <Terminal
              clip={clips.violation}
              width={1760}
              height={lerp(700, 390, k)}
              prompt="qnx# "
              camera={[
                { at: 0, top: 'qnx# uname -a', lead: 0, fontSize: TERM_FONT },
                { at: cResmgr + 20, top: 'follow', fontSize: TERM_FONT, ease: 24 },
              ]}
              timeMap={[
                [0, 5.6],
                [cResmgr - 18, 7.9],
                [cResmgr + 40, 17.5],
                [cFile + 60, 20.2],
                [cPump, 23.6],
                [cPump + 50, 28.0],
                [cVerdict, 29.96],
                [cWatcher + 40, 34.2],
                [cLog - 10, 41.0],
                [cLog + 40, 42.9],
                [SWAP, 42.9],
              ]}
              highlights={[
                { from: 8, to: cResmgr + 30, match: 'QNX rulesmith 8.0.0', whole: true, tone: 'accent', dim: false },
                { from: cFile - 10, to: cFile + 90, match: 'ls -l /dev/rulesmith', whole: true, label: 'each rule is a file', tone: 'accent', dim: false },
                { from: cVerdict - 4, to: cWatcher + 40, match: 'SAT -> VIOL tick=2075', whole: true, tone: 'fail', dim: false },
                { from: cLog, to: SWAP - 6, match: 'rule downstream_occlusion_alarm broken at tick 1974', tone: 'accent2', dim: false },
              ]}
            />
          </div>

          {/* the verdict card */}
          <div style={{ position: 'absolute', left: space.margin, top: 534, width: 520, height: 280, boxSizing: 'border-box', padding: '22px 30px', background: color.panel, border: `${flipped ? 4 : 2}px solid ${flipped ? color.fail : color.line}`, borderRadius: space.radius, opacity: tw(frame, cPump, 14) }}>
            <div style={{ fontFamily: font.sans, fontSize: type.small, fontWeight: 600, color: color.muted, letterSpacing: 2, textTransform: 'uppercase', lineHeight: '38px' }}>verdict</div>
            <div style={{ fontFamily: font.mono, fontSize: 82, fontWeight: 700, color: verdictTone, lineHeight: '110px', marginTop: 20, whiteSpace: 'nowrap' }}>{flipped ? 'VIOLATED' : 'SAT'}</div>
            <div style={{ fontFamily: font.sans, fontSize: type.small, color: color.muted, lineHeight: '38px', marginTop: 8 }}>{flipped ? 'alarm never sounded' : 'rule satisfied'}</div>
          </div>

          {/* the tick axis */}
          <TimeAxis
            style={{ position: 'absolute', left: 680, top: 560 }}
            from={v.brokenTick}
            to={v.reportedTick}
            width={1160}
            rows={2}
            ticks={[v.brokenTick, v.reportedTick]}
                        start={cAbout - 6}
            cursorAt={cursorAt}
            events={[
              { at: v.brokenTick, label: 'limit crossed', tone: 'accent', row: 1, frame: cAbout },
              { at: v.reportedTick, label: 'violated', tone: 'fail', row: 1, align: 'right', frame: cVerdict },
            ]}
            spans={[{ from: v.brokenTick, to: v.reportedTick, label: '101 ticks ≈ 1 s', tone: 'accent2', row: 0, frame: cAbout, dur: Math.max(24, cVerdict - cAbout) }]}
          />
          <div style={{ position: 'absolute', left: 680, width: 1160, top: 560 + 140 + 56, textAlign: 'center', fontFamily: font.mono, fontSize: type.small, lineHeight: '34px', color: color.muted, opacity: tw(frame, cAbout, 12) }}>one tick = 10 ms</div>
          <TargetChip scene="onqnx" from={0} to={SWAP} />
        </div>
      ) : null}

      {a2 > 0 ? (
        <div style={{ opacity: a2 }}>
          <div style={{ position: 'absolute', left: space.margin, top: 124 }}>
            <Terminal
              clip={clips.second}
              width={1760}
              height={620}
              prompt="qnx# "
              camera={[{ at: 0, top: 'follow', fontSize: TERM_FONT }]}
              timeMap={[
                [SWAP, 27.2],
                [SWAP + 60, 32.0],
                [SWAP + 90, 33.74],
                [SWAP + 150, 36.3],
                [dur, 37.5],
              ]}
              highlights={[
                { from: SWAP + 84, to: dur - 6, match: 'SAT -> VIOL tick=1424', whole: true, tone: 'fail', dim: false },
                { from: SWAP + 140, to: dur - 6, match: 'VIOL -> SAT tick=1673', whole: true, tone: 'pass', dim: false },
              ]}
            />
          </div>
          <SlotChip scene="onqnx" slot="note" label="second requirement: an overheating alarm" from={SWAP + 6} to={dur} tone={color.accent2} />
          <TargetChip scene="onqnx" from={SWAP + 6} to={dur} />
        </div>
      ) : null}
    </AbsoluteFill>
  );
};
