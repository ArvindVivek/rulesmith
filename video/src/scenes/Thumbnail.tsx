// 1280x720 still for YouTube and Devpost: the requirement sentence across the top with its teal and orange spans,
// one stepped timeline below with the alarm one step late in red, the name, and the QNX logo. The only light one of the five.
import React from 'react';
import { Sequence } from 'remotion';
import { requirement } from '../data';
import { Passage } from '../kit/Passage';
import { StepTrace } from '../kit/StepTrace';
import { color, font } from '../kit/theme';
import { Backdrop, QnxLogo } from '../kit/UI';

export const Thumbnail: React.FC = () => (
  <Sequence from={-90}>
    <ThumbnailArt />
  </Sequence>
);

const N = 24;
const pressure = Array.from({ length: N }, (_, i) => (i < 4 ? 4 : 18));
const alarm = Array.from({ length: N }, (_, i) => (i < 15 ? 0 : 1));

const ThumbnailArt: React.FC = () => (
  <Backdrop>
    <div style={{ position: 'absolute', left: 60, top: 40, width: 1160 }}>
      <Passage
        text={requirement.text}
        size={56}
        lineHeight={72}
        width={1160}
        spans={[
          { match: 'Pdo = 10 psi', tone: 'accent', start: 0 },
          { match: 'occlusion alarm', tone: 'accent', start: 0 },
        ]}
        gap={{ label: 'how quickly?', start: 0 }}
      />
    </div>
    <svg width={1160} height={230} style={{ position: 'absolute', left: 60, top: 372, overflow: 'visible' }}>
      <line x1={0} y1={70} x2={1160} y2={70} stroke={color.accent} strokeWidth={3} strokeDasharray="12 8" opacity={0.7} />
      <line x1={0} y1={226} x2={1160} y2={226} stroke={color.line} strokeWidth={3} />
      <line x1={(1160 / N) * 15} y1={20} x2={(1160 / N) * 15} y2={226} stroke={color.accent2} strokeWidth={4} strokeDasharray="10 8" />
      <StepTrace values={pressure} lo={0} hi={22} x={0} y={10} w={1160} h={110} start={0} perStep={1} tone={color.accent} stroke={7} />
      <StepTrace values={alarm} lo={0} hi={1} x={0} y={150} w={1160} h={60} start={0} perStep={1} tone={color.ink} stroke={7} lateFrom={15} lateTone={color.fail} />
    </svg>
    <div style={{ position: 'absolute', left: 60, bottom: 36, fontFamily: font.mono, fontSize: 70, fontWeight: 700, color: color.accent, lineHeight: '80px' }}>Rulesmith</div>
    <div style={{ position: 'absolute', right: 60, bottom: 40, display: 'flex', alignItems: 'center', gap: 20, fontFamily: font.title, fontSize: 44, fontWeight: 600 }}>
      <QnxLogo height={60} />
      <span>8.0</span>
    </div>
  </Backdrop>
);
