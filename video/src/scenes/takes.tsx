// The six scenes on the take (doc 15, section 4.4, paragraphs 2 to 7). Each one is the same continuous recording
// (footage/take.mp4) fitted to its paragraph by footage/EDL.json, with stepped camera moves, at most two margin
// pieces at a time (besides the badge), and nothing typed into the picture: every number in a note is read from a
// take mark (takeFacts in data.ts). Marks are named in video/take/demo.sh.
import React from 'react';
import { captions, takeFacts, type CheckRow } from '../data';
import { ArchPip, Camera, DemoTake, LatencyTimer, MARGIN, MarginNote, Outline, SpeedBadge, STAGE, STAGE_BOTTOM, Sweep, TakeChip, useAt, useTake } from '../kit/demo';
import { color, FPS, motion } from '../kit/theme';

/** Screen y of a mark box's top or bottom edge at the current camera (null when the mark has no box). */
function useMarkY(id: string, edge: 'top' | 'bottom'): number | null {
  const { events, toScreen } = useTake();
  const m = events.events.find((e) => e.kind === 'mark' && e.id === id);
  const b = m && m.kind === 'mark' ? m.box : undefined;
  if (!b) return null;
  return toScreen(b[0], edge === 'top' ? b[1] : b[1] + b[3])[1];
}

// ---------- P2: the draft ----------
/** The disclosure first (4.5 s, before the call starts), then the call timed in real take time, the assumption it wrote and the rule. */
export const Draft: React.FC = () => (
  <DemoTake scene="draft">
    <Camera
      start={{ at: 0, box: 'sentence', s: 1.8 }}
      shots={[
        { at: 'ai-type', box: 'ai-start', s: 1.8 },
        { at: 'assumed', box: 'assumed', s: 1.8 },
        { at: 'formula+0.2', box: 'formula', s: 1.8 },
      ]}
    />
    <TakeChip at="sentence-type" dur={4.5} text={captions.target} />
    <SpeedBadge />
    {takeFacts.saved ? (
      <MarginNote at="ai-start" text={captions.replay} hold={3.2} y={300} />
    ) : (
      <LatencyTimer from="ai-start" to="ai-done" label={captions.live} hide="formula" />
    )}
    {/* The stated limit sits one row above the assumed one; boxed while "ten psi" is spoken. */}
    <Outline at="assumed" box={[24, 324, 670, 50]} hold={2.5} />
    <MarginNote at="assumed+0.2" line="assumed" text={`assumed: ${takeFacts.assumed}`} tone={color.accent2} hold={8} />
    <MarginNote at="formula+0.6" line="formula" text="the rule, drafted once" hold={3} />
  </DemoTake>
);

// ---------- P3: the approval ----------
/** Six mini stepped timelines in the margin, level with the six check rows: teal must pass, red must fail. */
const SixLines: React.FC<{ rows: CheckRow[]; from: string; to: string }> = ({ rows, from, to }) => {
  const { events, toScreen, px, sceneTime } = useTake();
  const s = useAt(from);
  const e = useAt(to) ?? 1e9;
  const m = events.events.find((x) => x.kind === 'mark' && x.id === 'six');
  if (s === null || !m || m.kind !== 'mark' || !m.box || sceneTime < s || sceneTime >= e) return null;
  const rowH = 50; // take px per terminal row (video/take/lib.sh)
  const h = Math.min(30, rowH * px - 8);
  const w = MARGIN.w - 20;
  // Rows appear one at a time, a step apart, as the eye reads down the list.
  const shown = Math.floor(((sceneTime - s) * FPS) / (motion.step * 3)) + 1;
  return (
    <svg width={1920} height={STAGE_BOTTOM} style={{ position: 'absolute', left: 0, top: 0 }}>
      {rows.slice(0, shown).map((r, i) => {
        const y = toScreen(0, m.box![1] + r.off * rowH + rowH / 2)[1];
        if (y < STAGE.y + 20 || y > STAGE_BOTTOM - 20) return null;
        const tone = r.pass ? color.accent : color.fail;
        const x0 = MARGIN.x;
        // pressure steps up at 2/8; the alarm follows at 4/8 when it must pass, too late (6/8) when it must fail
        const up = r.pass ? 0.5 : 0.75;
        return (
          <g key={i}>
            <path d={`M ${x0} ${y + h / 2} H ${x0 + w * up} V ${y - h / 2} H ${x0 + w}`} fill="none" stroke={tone} strokeWidth={4} />
            <line x1={x0 + w * 0.25} y1={y - h / 2} x2={x0 + w * 0.25} y2={y + h / 2} stroke={color.muted} strokeWidth={1.5} />
          </g>
        );
      })}
    </svg>
  );
};
/** The note on the late row goes under the six rows (the margin beside them holds the timelines). */
const LateNote: React.FC = () => {
  const y = useMarkY('six', 'bottom');
  // Shown while the narration names the late alarm, until the mutation output scrolls the rows.
  return <MarginNote at="late-row+6.6" line="late-row" text="one step late: fails" tone={color.fail} hold={2.5} y={y === null ? undefined : y + 14} />;
};
export const Approve: React.FC = () => (
  <DemoTake scene="approve">
    <Camera start={{ at: 0, box: 'six', s: 1.8 }} shots={[{ at: 'six', box: 'six', s: 1.8 }, { at: 'mutate', box: 'mutate', s: 1.8 }]} />
    <SixLines rows={takeFacts.six} from="six" to="mutate" />
    <LateNote />
    <MarginNote at="mutate+0.2" line="mutate" text={`${takeFacts.mutate} changes caught`} hold={6} />
  </DemoTake>
);

// ---------- P4: the C code ----------
export const Build: React.FC = () => (
  <DemoTake scene="build">
    <Camera start={{ at: 0, box: 'emit', s: 1.8 }} shots={[{ at: 'state', box: 'state', s: 1.8 }, { at: 'zero', box: 'zero', s: 1.8 }, { at: 'qcc-type', box: 'qcc', s: 1.8 }]} />
    <MarginNote at="state+0.2" line="state" lineUntil="state+3.3" text={`${takeFacts.state}, fixed`} hold={3.7} />
    <MarginNote at="zero+0.2" line="zero" text="no allocation" hold={2.6} />
    <SpeedBadge />
    <MarginNote at="qcc+0.2" line="qcc" text="built for QNX 8.0" hold={3.5} />
  </DemoTake>
);

// ---------- P5: the monitor on QNX ----------
/**
 * The device pane's last rows and the whole verdict pane (take px): at 1.8x the view is 900 px tall, so this frames the
 * command output (the status line at y 674, the fault lines at 824) above every verdict row down to the newest (1474).
 */
const DEVICE_TAIL: [number, number, number, number] = [1599, 674, 1250, 900];
/** "priority 30 as uid 1000": the second row of the serving line (take px), boxed while the narration names them. */
const PRIORITY: [number, number, number, number] = [2249, 324, 575, 50];
const ARCH = [
  { id: 'd', label: 'rulesmithd', at: 'daemon' },
  { id: 'r', label: 'resource manager', at: 'serving' },
  { id: 'f', label: '/dev/rulesmith', at: 'files' },
];
export const Serve: React.FC = () => (
  <DemoTake scene="serve">
    <Camera start={{ at: 0, box: 'pane-b', s: 1.8 }} shots={[{ at: 'live-type', box: DEVICE_TAIL, s: 1.8, pane: 'pane-bc' }]} />
    <ArchPip steps={ARCH} from="daemon" to="status" top={560} />
    <SpeedBadge />
    <MarginNote at="files+0.2" line="files" text="each rule is a file" hold={2.4} y={300} />
    <Outline at="status" box={PRIORITY} hold={3} />
    <Outline at="status+3.1" box="status" hold={2} />
    <MarginNote at="live+0.4" line="live" text="the verdict, live" hold={3.5} />
  </DemoTake>
);

// ---------- P6: the violation ----------
/** The ruler: real time from the fault to the violation, 1.0x footage; the violated line is swept red. */
export const Pump: React.FC = () => (
  <DemoTake scene="pump">
    <Camera start={{ at: 0, box: DEVICE_TAIL, s: 1.8, pane: 'pane-bc' }} />
    <LatencyTimer from="fault-start" to="viol" show="pump-1.8" label="since the fault" ruler={1} hide="viol+2.5" />
    <Sweep at="viol" box="viol" tone={color.fail} hold={3.3} />
    {/* The watcher's line, three rows up by the time pumpsim is done (each later line scrolls the pane one row). */}
    <Outline at="pump-done" box={[1599, 674, 525, 50]} hold={2} />
    <SpeedBadge />
    <MarginNote at="viol+2.5" line="viol" lineUntil="fault-end" text="the alarm never sounded" tone={color.fail} hold={3.5} />
  </DemoTake>
);

// ---------- P7: the record ----------
export const Log: React.FC = () => (
  <DemoTake scene="log">
    <Camera start={{ at: 0, box: 'pane-b', s: 1.8 }} />
    <MarginNote at="slog+0.2" line="slog" text="logged with its inputs" hold={3} />
    <SpeedBadge />
    <MarginNote at="healthy-done" line="healthy-done" text="alarm on time: no violation" hold={3} />
    <MarginNote at="users+0.2" line="users" text="priority 30, user 1000" hold={3.5} />
  </DemoTake>
);
