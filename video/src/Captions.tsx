import React from "react";
import { alpha } from "./theme";
import { useColors, useFonts, useStyleTokens } from "./palette";
import type { CaptionStyle, TranscriptSegment } from "./types";
import { activeWordIndex, captionWindow, wordsOfSegment } from "./viewer";

// The line being spoken, at the bottom of the stage. Four looks, the same names as the viewer: plain, pop, karaoke, bold.
type Props = { segments: TranscriptSegment[]; ms: number; look: CaptionStyle };

export const Captions: React.FC<Props> = ({ segments, ms, look }) => {
  const c = useColors();
  const f = useFonts();
  const { shape, mode } = useStyleTokens();
  const segment = segments.find((s) => ms >= s.start_ms && ms < s.end_ms);
  if (!segment) return null;
  const words = wordsOfSegment(segment) as { text: string; start: number; end: number }[];
  const current = activeWordIndex(words, ms) as number;
  // A long line is shown a short phrase at a time, so the caption stays small and does not cover the scene.
  const shown = captionWindow(words, current) as { words: { text: string; start: number; end: number }[]; offset: number };
  return (
    <div style={{ position: "absolute", left: 0, right: 0, bottom: 56, display: "flex", justifyContent: "center", pointerEvents: "none" }}>
      <div
        style={{
          maxWidth: "78%",
          padding: "14px 26px",
          borderRadius: Math.min(shape.radius, 28),
          background: mode === "dark" ? "#0b0b0acc" : alpha(c.panel, 0.95),
          border: mode === "dark" ? "1px solid #ffffff22" : `${Math.max(shape.border, 1)}px solid ${c.line}`,
          fontFamily: f.body,
          fontSize: look === "bold" ? 44 : 38,
          fontWeight: look === "bold" ? 800 : 600,
          lineHeight: 1.3,
          textAlign: "center",
          color: c.text,
        }}
      >
        {shown.words.map((word, k) => {
          const i = shown.offset + k;
          const spoken = i <= current;
          const now = i === current;
          const style: React.CSSProperties = { display: "inline-block", marginRight: "0.34em", whiteSpace: "pre" };
          if (look === "karaoke") style.color = spoken ? c.flame : c.muted;
          if (look === "pop" && now) {
            const since = Math.min(Math.max((ms - word.start) / 160, 0), 1);
            style.transform = `scale(${1 + 0.07 * Math.sin(Math.PI * since)})`;
            style.color = c.flame;
          }
          if (look === "bold") style.color = now ? c.flame : c.text;
          return (
            <span key={`${i}-${word.text}`} style={style}>
              {word.text}
            </span>
          );
        })}
      </div>
    </div>
  );
};
