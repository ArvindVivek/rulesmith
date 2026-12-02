// Scene 1: the problem. The requirement sentence types in word by word on a paper card (already moving at frame 0),
// the limit turns teal, the part the sentence leaves out is bracketed in orange, and two stepped traces show a
// pressure that crosses the limit while the alarm line stays flat. The title closes the scene.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { captions, requirement, scene } from '../data';
import { Passage } from '../kit/Passage';
import { StepTrace } from '../kit/StepTrace';
import { color, font, linear, space, tw, type } from '../kit/theme';
import { cue, sceneFrames } from '../kit/timing';
import { SlotChip } from './parts';

const s = scene('problem');
const dur = sceneFrames(s);
const cLimit = cue(s, 'ten psi');
const cSilent = cue(s, 'does not say how quickly');
const cPatient = cue(s, 'sleeping patient');
const cTitle = cue(s, 'Rulesmith turns');

// The pressure steps up past the 10 psi line and stays high; the alarm line never rises.
const N = 44;
const pressure = Array.from({ length: N }, (_, i) => (i < 6 ? 3 : i < 10 ? 4 + (i - 6) : Math.min(19, 8 + (i - 10) * 1.8)));
const alarm = Array.from({ length: N }, () => 0);
const PX = 330;
const PW = 1250;
// Words type in from frame 0 (about 14 characters a second) and the last one is down before "ten psi" is said.
const typeFpw = Math.max(5, Math.min(11, Math.floor((cLimit - 16) / requirement.text.split(/\s+/).length)));

export const S1Problem: React.FC = () => {
  const frame = useCurrentFrame();
  // The traces start with the sentence and run through the scene: the pressure crosses the limit while "ten psi" is
  // about to be said, and the alarm line stays flat. Time per sample is chosen so the last sample lands at the title.
  const perStep = Math.max(6, Math.min(13, Math.floor((cTitle - 20) / N)));
  const draw = 8;
  const axis = tw(frame, 0, 30, linear);
  return (
    <AbsoluteFill>
      <div style={{ position: 'absolute', left: space.margin, top: 124, width: 1760, boxSizing: 'border-box', padding: '30px 40px 36px', background: color.panel, border: `2px solid ${color.line}`, borderRadius: space.radius }}>
        <div style={{ fontFamily: font.sans, fontSize: type.small, fontWeight: 600, letterSpacing: 3, textTransform: 'uppercase', color: color.muted, marginBottom: 14 }}>
          Open infusion pump requirement · {requirement.id}
        </div>
        <Passage
          text={requirement.text}
          size={58}
          lineHeight={78}
          width={1680}
          typeIn={{ start: 0, framesPerWord: typeFpw }}
          spans={[
            { match: 'Pdo = 10 psi', tone: 'accent', start: cLimit },
            { match: 'occlusion alarm', tone: 'accent', start: cLimit },
          ]}
          gap={{ label: 'how quickly?', start: cSilent }}
        />
      </div>

      {/* two stepped traces: the pressure and the alarm */}
      <svg width={1760} height={290} style={{ position: 'absolute', left: space.margin, top: 466, overflow: 'visible' }}>
        <text x={0} y={72} fontFamily={font.sans} fontSize={type.body} fontWeight={600} fill={color.ink} opacity={axis}>
          pressure
        </text>
        <text x={0} y={238} fontFamily={font.sans} fontSize={type.body} fontWeight={600} fill={color.ink} opacity={axis}>
          alarm
        </text>
        <line x1={PX} y1={0} x2={PX} y2={270} stroke={color.line} strokeWidth={3} opacity={axis} />
        <line x1={PX} y1={270} x2={PX + PW * axis} y2={270} stroke={color.line} strokeWidth={3} />
        {/* the 10 psi line */}
        <line x1={PX} y1={110} x2={PX + PW * axis} y2={110} stroke={color.accent} strokeWidth={3} strokeDasharray="14 10" />
        <text x={PX + PW + 24} y={122} fontFamily={font.mono} fontSize={type.small} fontWeight={600} fill={color.accent} opacity={axis}>
          10 psi
        </text>
        <StepTrace values={pressure} lo={0} hi={22} x={PX} y={0} w={PW} h={210} start={draw} perStep={perStep} tone={color.accent} />
        <StepTrace values={alarm} lo={0} hi={1} x={PX} y={206} w={PW} h={60} start={draw} perStep={perStep} tone={color.ink} />
        <text x={PX + PW + 24} y={252} fontFamily={font.sans} fontSize={type.small} fontWeight={600} fill={color.accent2} opacity={tw(frame, cSilent, 12)}>
          silent
        </text>
      </svg>

      <div style={{ position: 'absolute', left: space.margin, top: 764, width: 1760, opacity: tw(frame, cTitle, 16), transform: `translateY(${(1 - tw(frame, cTitle, 16)) * 8}px)`, fontFamily: font.title, fontSize: 54, fontWeight: 600, lineHeight: '66px', whiteSpace: 'nowrap' }}>
        Rulesmith turns a sentence into a monitor that runs on the pump.
      </div>
      <SlotChip scene="problem" slot="target" label={captions.illustration} from={30} to={dur} />
    </AbsoluteFill>
  );
};
