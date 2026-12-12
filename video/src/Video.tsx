// The whole film: one Sequence per scene from data.ts, the thin timeline rule under the content, and either the
// recorded voiceover (when video/voiceover.mp3 exists) or burned-in captions (when it does not).
// Graphic scenes carry the full header (name, scene, "running on QNX 8.0"); scenes on the take give the stage the
// whole top of the frame and carry a compact QNX badge at the top of the right margin instead.
// Scenes change with a page-turn (14 frames).
import React from 'react';
import { Audio, Sequence, staticFile, useCurrentFrame } from 'remotion';
import { product, scenes, takeScenes } from './data';
import { LayoutAudit } from './kit/Audit';
import { MARGIN, SLOT } from './kit/demo';
import { color, easeOut, font, FPS, motion, tw, type } from './kit/theme';
import { sceneFrames, sceneFrom } from './kit/timing';
import { Backdrop, Captions, hasVoiceover, Header, QnxLogo, SceneRule } from './kit/UI';
import { Checks, Close, Problem, problemSettle, Qnx } from './scenes/graphics';
import { Approve, Build, Draft, Log, Pump, Serve } from './scenes/takes';

const pictures: Record<string, React.FC> = {
  problem: Problem,
  draft: Draft,
  approve: Approve,
  build: Build,
  serve: Serve,
  pump: Pump,
  log: Log,
  qnx: Qnx,
  checks: Checks,
  close: Close,
};

export const totalFrames = Math.round(scenes[scenes.length - 1].end * FPS);

/**
 * Page-turn: the new scene comes up over the old one (which sinks 8 px as it goes); the first scene is simply there at frame 0.
 * The scene wrapper is opaque paper, so the old page is covered as the new one comes in.
 */
const PageTurn: React.FC<{ first: boolean; own: number; children: React.ReactNode }> = ({ first, own, children }) => {
  const frame = useCurrentFrame();
  const inP = first ? 1 : easeOut(Math.min(1, frame / motion.wipe));
  const outP = frame >= own ? Math.min(1, (frame - own) / motion.wipe) : 0;
  // After its own length the scene is only the backdrop of the next scene's page-turn: the layout audit ignores it.
  return (
    <div data-audit={frame >= own ? 'skip' : undefined} style={{ position: 'absolute', inset: 0, background: color.bg, opacity: inP * (1 - 0.5 * outP), transform: `translateY(${(1 - inP) * 8 + outP * 8}px)` }}>
      {children}
    </div>
  );
};

/** On the take: the QNX logo and "8.0 guest" at the top of the right margin, ink on paper. */
const MarginBadge: React.FC<{ opacity: number }> = ({ opacity }) => (
  <div data-audit="chrome" style={{ position: 'absolute', left: MARGIN.x, top: SLOT.badge, width: MARGIN.w, height: 92, boxSizing: 'border-box', padding: '0 16px', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 4, borderLeft: `4px solid ${color.ink}`, fontFamily: font.sans, fontSize: type.small, fontWeight: 600, lineHeight: '34px', color: color.ink, whiteSpace: 'nowrap', opacity }}>
    <QnxLogo height={26} />
    <span>8.0 guest</span>
  </div>
);

export type VideoProps = { captions: 'auto' | 'on' | 'off'; audit?: boolean };

export const Video: React.FC<VideoProps> = ({ captions, audit }) => {
  const frame = useCurrentFrame();
  const current = scenes.find((s) => frame >= sceneFrom(s) && frame < sceneFrom(s) + sceneFrames(s)) ?? scenes[scenes.length - 1];
  const showCaptions = captions === 'on' || (captions === 'auto' && !hasVoiceover);
  const i = scenes.indexOf(current);
  const onTake = takeScenes.includes(current.id);
  const prevTake = i > 0 && takeScenes.includes(scenes[i - 1].id);
  const enter = i === 0 ? 1 : tw(frame, sceneFrom(current), motion.wipe);
  // The header comes and goes with the graphic pages, so frame 0 shows the name and the QNX badge; on the first page it
  // leaves when the sentence card steps into the stage for the match cut. The close carries none.
  const headerA = onTake || current.id === 'close' || (current.id === 'problem' && frame >= problemSettle) ? 0 : prevTake ? enter : 1;
  const badgeA = onTake ? (prevTake ? 1 : enter) : 0;
  return (
    <Backdrop>
      <div id="rulesmith-root" style={{ position: 'absolute', inset: 0 }}>
        {scenes.map((s, n) => {
          const C = pictures[s.id];
          if (!C) throw new Error(`no picture for scene "${s.id}"`);
          const last = n === scenes.length - 1;
          // The scene before a page-turn keeps playing underneath it for the length of the turn.
          const dur = sceneFrames(s) + (last ? 0 : motion.wipe);
          return (
            <Sequence key={s.id} from={sceneFrom(s)} durationInFrames={dur} name={s.id}>
              <PageTurn first={n === 0} own={sceneFrames(s)}>
                <C />
              </PageTurn>
            </Sequence>
          );
        })}
        {headerA > 0 ? <Header product={product.name} label={current.label} target={product.target} opacity={headerA} /> : null}
        {badgeA > 0 ? <MarginBadge opacity={badgeA} /> : null}
        <SceneRule marks={scenes.map(sceneFrom).slice(1)} total={totalFrames} />
        {showCaptions ? <Captions scenes={scenes} /> : null}
        {audit ? <LayoutAudit rootId="rulesmith-root" /> : null}
      </div>
      {hasVoiceover ? <Audio src={staticFile('voiceover.wav')} /> : null}
    </Backdrop>
  );
};
