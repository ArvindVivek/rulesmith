// Passage: a paragraph of body text in the title face with highlighted spans, an optional "gap" marker after the
// last word, and a word-by-word type-in. The text is set as ordinary inline text, so the browser breaks lines
// between words only; the words that are not yet typed keep their place (no reflow while it types).
import React from 'react';
import { useCurrentFrame } from 'remotion';
import { color, font, tw } from './theme';

type Tone = 'accent' | 'accent2';
const toneColor: Record<Tone, string> = { accent: color.accent, accent2: color.accent2 };

export type PassageSpan = { match: string; tone: Tone; /** Frame at which the highlight turns on. */ start: number };

export const Passage: React.FC<{
  text: string;
  size: number;
  lineHeight: number;
  width: number;
  spans?: PassageSpan[];
  /** Words appear one by one from `start`, `framesPerWord` apart. */
  typeIn?: { start: number; framesPerWord: number };
  /** An inline dashed marker after the last word: the part the text does not say. */
  gap?: { label: string; start: number };
  style?: React.CSSProperties;
}> = ({ text, size, lineHeight, width, spans = [], typeIn, gap, style }) => {
  const frame = useCurrentFrame();
  // Split the text into runs: plain text and the spans, in order.
  const found = spans.map((s) => ({ ...s, at: text.indexOf(s.match) }));
  for (const f of found) if (f.at < 0) throw new Error(`Passage: "${f.match}" is not in the text`);
  found.sort((a, b) => a.at - b.at);
  const runs: { t: string; span?: (typeof found)[number] }[] = [];
  let pos = 0;
  for (const f of found) {
    if (f.at > pos) runs.push({ t: text.slice(pos, f.at) });
    runs.push({ t: f.match, span: f });
    pos = f.at + f.match.length;
  }
  if (pos < text.length) runs.push({ t: text.slice(pos) });

  let wordNo = 0;
  const renderWords = (t: string) =>
    t.split(/(\s+)/).map((w, i) => {
      if (!w) return null;
      if (/^\s+$/.test(w)) return <React.Fragment key={i}>{w}</React.Fragment>;
      const k = wordNo++;
      const on = typeIn ? frame >= typeIn.start + k * typeIn.framesPerWord : true;
      return (
        <span key={i} style={{ opacity: on ? 1 : 0 }}>
          {w}
        </span>
      );
    });

  const g = gap ? tw(frame, gap.start, 14) : 0;
  return (
    <div style={{ width, fontFamily: font.title, fontSize: size, lineHeight: `${lineHeight}px`, fontWeight: 400, color: color.ink, ...style }}>
      {runs.map((r, i) => {
        if (!r.span) return <React.Fragment key={i}>{renderWords(r.t)}</React.Fragment>;
        const on = tw(frame, r.span.start, 10);
        const c = toneColor[r.span.tone];
        return (
          <span key={i} style={{ color: on > 0.5 ? c : color.ink, fontWeight: on > 0.5 ? 600 : 400, background: `${c}${on > 0.5 ? '1f' : '00'}`, borderRadius: 6, padding: '0 6px', margin: '0 -6px', boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone' }}>
            {renderWords(r.t)}
          </span>
        );
      })}
      {gap ? (
        <span style={{ display: 'inline-block', marginLeft: 18, padding: '0 16px', lineHeight: `${lineHeight - 14}px`, border: `3px dashed ${color.accent2}`, borderRadius: 10, color: color.accent2, fontStyle: 'italic', fontSize: size * 0.82, opacity: g, whiteSpace: 'nowrap', transform: 'translateY(-4px)' }}>{gap.label}</span>
      ) : null}
    </div>
  );
};
