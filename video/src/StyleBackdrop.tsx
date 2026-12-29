import React from "react";
import { AbsoluteFill } from "remotion";
import { alpha } from "./theme";
import { useColors, useStyleTokens } from "./palette";
// The page a style draws behind a scene (the backdrop of its tokens). Each kind is a different surface, not a different colour:
//   gradient   the product's own dark stage: a lit centre, a faint grid
//   flat       one even tone
//   paper      warm stock with fine horizontal fibres and a soft vignette
//   grid       a printed 12 column grid (Swiss)
//   scanlines  a night sky into a horizon grid, with scan lines (Retro)
//   blobs      soft colour shapes drifting slowly (Playful)
// A tour's own backdrop effect (fx.backdrop: aurora, grid, particles, sea, depth) is drawn instead of this when the creator chose one.
type Props = { frame?: number; fps?: number; width: number; height: number };
export const StyleBackdrop: React.FC<Props> = ({ frame = 0, fps = 30, width, height }) => {
  const { backdrop } = useStyleTokens();
  const c = useColors();
  const t = frame / fps;
  const base: React.CSSProperties = { background: backdrop.a };
  if (backdrop.kind === "flat") return <AbsoluteFill style={base} />;
  if (backdrop.kind === "gradient") {
    return (
      <AbsoluteFill style={{ background: `radial-gradient(1200px 700px at 50% 38%, ${alpha(c.ember, 0.14)}, transparent 70%), linear-gradient(180deg, ${backdrop.a}, ${backdrop.b})` }}>
        <AbsoluteFill style={{ backgroundImage: `linear-gradient(${alpha(c.flame, 0.05)} 1px, transparent 1px), linear-gradient(90deg, ${alpha(c.flame, 0.05)} 1px, transparent 1px)`, backgroundSize: "64px 64px" }} />
      </AbsoluteFill>
    );
  }
  if (backdrop.kind === "paper") {
    return (
      <AbsoluteFill style={{ background: `linear-gradient(180deg, ${backdrop.a}, ${backdrop.b})` }}>
        <AbsoluteFill style={{ backgroundImage: `repeating-linear-gradient(0deg, ${alpha(c.text, 0.035)} 0 1px, transparent 1px 5px)` }} />
        <AbsoluteFill style={{ background: `radial-gradient(ellipse at 50% 45%, transparent 55%, ${alpha(c.text, 0.1)} 100%)` }} />
      </AbsoluteFill>
    );
  }
  if (backdrop.kind === "grid") {
    const margin = 110;
    const columns = 12;
    const step = (width - margin * 2) / columns;
    return (
      <AbsoluteFill style={base}>
        <svg width={width} height={height} style={{ position: "absolute", inset: 0 }}>
          {Array.from({ length: columns + 1 }, (_, i) => (
            <line key={i} x1={margin + i * step} x2={margin + i * step} y1={0} y2={height} stroke={c.text} strokeOpacity={i === 0 || i === columns ? 0.22 : 0.08} strokeWidth={1.5} />
          ))}
          <line x1={0} x2={width} y1={46} y2={46} stroke={c.text} strokeOpacity={0.9} strokeWidth={5} />
        </svg>
      </AbsoluteFill>
    );
  }
  if (backdrop.kind === "scanlines") {
    const horizon = height * 0.66;
    const offset = (t * 36) % 54;
    return (
      <AbsoluteFill style={{ background: `linear-gradient(180deg, ${backdrop.a} 0%, ${backdrop.a} 45%, ${backdrop.b} 100%)` }}>
        <svg width={width} height={height} style={{ position: "absolute", inset: 0, opacity: 0.55 }}>
          {Array.from({ length: 9 }, (_, i) => {
            const y = horizon + Math.pow((i * 54 + offset) / 54, 1.55) * 26;
            return y < height ? <line key={i} x1={0} x2={width} y1={y} y2={y} stroke={c.flame} strokeOpacity={0.35} strokeWidth={1.5} /> : null;
          })}
          {Array.from({ length: 21 }, (_, i) => {
            const x = width / 2 + (i - 10) * 150;
            const xe = width / 2 + (i - 10) * 640;
            return <line key={`v${i}`} x1={x} x2={xe} y1={horizon} y2={height} stroke={c.flame} strokeOpacity={0.28} strokeWidth={1.5} />;
          })}
        </svg>
        <AbsoluteFill style={{ backgroundImage: "repeating-linear-gradient(0deg, rgba(0,0,0,0.2) 0 2px, transparent 2px 5px)" }} />
        <AbsoluteFill style={{ background: "radial-gradient(ellipse at 50% 50%, transparent 55%, rgba(0,0,0,0.45) 100%)" }} />
      </AbsoluteFill>
    );
  }
  // blobs
  const blob = (color: string, x: number, y: number, size: number, speed: number, phase: number) => (
    <div
      key={color + phase}
      style={{ position: "absolute", left: x + Math.sin(t * speed + phase) * 40, top: y + Math.cos(t * speed * 0.8 + phase) * 30, width: size, height: size, borderRadius: "50%", background: alpha(color, 0.2) }}
    />
  );
  return (
    <AbsoluteFill style={{ background: `linear-gradient(135deg, ${backdrop.a}, ${backdrop.b})`, overflow: "hidden" }}>
      {blob(c.flame, width * 0.62, -120, 560, 0.5, 0)}
      {blob(c.ember, -160, height * 0.55, 620, 0.4, 2)}
      {blob(c.core, width * 0.82, height * 0.62, 420, 0.6, 4)}
    </AbsoluteFill>
  );
};
