// The whole video: one Sequence per scene from data.ts, a persistent header and timeline rule, and either the
// recorded voiceover (when video/voiceover.mp3 exists) or burned-in captions (when it does not).
// Scenes change with a page-turn (14 frames).
import React from 'react';
import { Audio, Sequence, staticFile, useCurrentFrame } from 'remotion';
import { product, scenes } from './data';
import { LayoutAudit } from './kit/Audit';
import { color, easeOut, FPS, motion } from './kit/theme';
import { sceneFrames, sceneFrom } from './kit/timing';
import { Backdrop, Captions, hasVoiceover, Header, SceneRule } from './kit/UI';
import { S1Problem } from './scenes/S1Problem';
import { S2Sentence } from './scenes/S2Sentence';
import { S3OnQnx } from './scenes/S3OnQnx';
import { S4Specific } from './scenes/S4Specific';
import { S5Numbers } from './scenes/S5Numbers';

const pictures: Record<string, React.FC> = {
  problem: S1Problem,
  sentence: S2Sentence,
  onqnx: S3OnQnx,
  specific: S4Specific,
  numbers: S5Numbers,
};

export const totalFrames = Math.round(scenes[scenes.length - 1].end * FPS);

/**
 * Page-turn: the new scene fades up over the old one (which sinks 8 px as it goes); the first scene is simply there at frame 0.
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

export type VideoProps = { captions: 'auto' | 'on' | 'off'; audit?: boolean };

export const Video: React.FC<VideoProps> = ({ captions, audit }) => {
  const frame = useCurrentFrame();
  const current = scenes.find((s) => frame >= sceneFrom(s) && frame < sceneFrom(s) + sceneFrames(s)) ?? scenes[scenes.length - 1];
  const showCaptions = captions === 'on' || (captions === 'auto' && !hasVoiceover);
  return (
    <Backdrop>
      <div id="rulesmith-root" style={{ position: 'absolute', inset: 0 }}>
        {scenes.map((s, i) => {
          const C = pictures[s.id];
          if (!C) throw new Error(`no picture for scene "${s.id}"`);
          const last = i === scenes.length - 1;
          // The scene before a wipe keeps playing underneath it for the length of the wipe.
          const dur = sceneFrames(s) + (last ? 0 : motion.wipe);
          return (
            <Sequence key={s.id} from={sceneFrom(s)} durationInFrames={dur} name={s.id}>
              <PageTurn first={i === 0} own={sceneFrames(s)}>
                <C />
              </PageTurn>
            </Sequence>
          );
        })}
        <Header product={product.name} label={current.label} target={product.target} />
        <SceneRule marks={scenes.map(sceneFrom).slice(1)} total={totalFrames} />
        {showCaptions ? <Captions scenes={scenes} /> : null}
        {audit ? <LayoutAudit rootId="rulesmith-root" /> : null}
      </div>
      {hasVoiceover ? <Audio src={staticFile('voiceover.wav')} /> : null}
    </Backdrop>
  );
};
