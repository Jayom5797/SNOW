import React from "react";
import { AbsoluteFill, Easing, Img, interpolate, spring, useVideoConfig } from "remotion";
import { COLORS, FONT, MONO, alpha } from "../theme";
import { PaletteProvider, useColors } from "../palette";
import { useLayoutProbe } from "./probe";
import { SceneClock, useSceneFrame } from "./clock";
export { SceneClock, useSceneFrame };

// The design kit a scene is written with. A scene is a Remotion component that composes these pieces on a 1920 x 1080 stage, so the
// look (palette, type, frame, motion) stays the product's own and the model only decides WHAT goes WHERE and WHEN. Every piece is a
// pure function of the frame, so a still of any frame is exact. Times are in seconds (`at`), converted with the composition's fps.
// The text of the API the model is shown is in API.md next to this file; keep the two in step.

const useSec = () => {
  const { fps } = useVideoConfig();
  return (seconds: number) => Math.round(seconds * fps);
};

/** Progress 0 to 1 of an entrance that starts at `at` seconds and takes `over` seconds. */
export function useEntrance(at = 0, over = 0.6): number {
  const frame = useSceneFrame();
  const sec = useSec();
  return interpolate(frame, [sec(at), sec(at + over)], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) });
}

type Style = React.CSSProperties;

/** Set by the film that holds the scenes: which scene this is, how many there are, and how long this one lasts (in frames). Screen reads it
 *  for its "03 / 08" label and its progress line, so a scene never has to invent them. Without it a scene is shown on its own. */
export const SceneInfo = React.createContext<{ index: number; count: number; frames: number } | null>(null);

/** The stage. Dark backdrop with a faint grid, the monitor frame, a small label top left and top right, and a progress line. */
export const Screen: React.FC<{ kicker?: string; corner?: string; children?: React.ReactNode }> = ({ kicker, corner, children }) => {
  const frame = useSceneFrame();
  const { durationInFrames, width, height } = useVideoConfig();
  const c = useColors();
  const info = React.useContext(SceneInfo);
  const content = React.useRef<HTMLDivElement>(null);
  useLayoutProbe(content);
  const total = info?.frames ?? durationInFrames;
  const progress = Math.min(Math.max(frame / Math.max(total - 1, 1), 0), 1);
  if (corner === undefined && info) corner = `${String(info.index).padStart(2, "0")} / ${String(info.count).padStart(2, "0")}`;
  const arm = 34;
  const inset = 44;
  const corners = (["left", "right"] as const).flatMap((x) =>
    (["top", "bottom"] as const).map((y) => (
      <span key={`${x}${y}`} style={{ position: "absolute", [x]: inset, [y]: inset, width: arm, height: arm, borderStyle: "solid", borderColor: alpha(c.flame, 0.55), borderWidth: 0, [`border${y === "top" ? "Top" : "Bottom"}Width`]: 2, [`border${x === "left" ? "Left" : "Right"}Width`]: 2 } as Style} />
    )),
  );
  const label: Style = { position: "absolute", top: inset - 2, fontFamily: MONO, fontSize: 18, letterSpacing: 3, textTransform: "uppercase", color: alpha(c.flame, 0.8), whiteSpace: "nowrap" };
  return (
    <PaletteProvider>
      <AbsoluteFill style={{ background: `radial-gradient(1200px 700px at 50% 38%, ${alpha(c.ember, 0.14)}, transparent 70%), linear-gradient(180deg, #0a1018, #070b11)`, fontFamily: FONT, color: COLORS.text }}>
        <AbsoluteFill style={{ backgroundImage: `linear-gradient(${alpha(c.flame, 0.05)} 1px, transparent 1px), linear-gradient(90deg, ${alpha(c.flame, 0.05)} 1px, transparent 1px)`, backgroundSize: "64px 64px" }} />
        {corners}
        {kicker ? <span style={{ ...label, left: inset + arm + 18 }}>{kicker}</span> : null}
        {corner ? <span style={{ ...label, right: inset + arm + 18 }}>{corner}</span> : null}
        <div style={{ position: "absolute", left: inset + arm + 18, right: inset + arm + 18, bottom: inset + 6, height: 2, background: alpha(c.flame, 0.14) }}>
          <div style={{ width: `${progress * 100}%`, height: "100%", background: c.flame, boxShadow: `0 0 8px ${alpha(c.flame, 0.7)}` }} />
        </div>
        <div ref={content} style={{ position: "absolute", left: 110, right: 110, top: 100, bottom: 96, width: width - 220, height: height - 196 }}>{children}</div>
      </AbsoluteFill>
    </PaletteProvider>
  );
};

/** Slides and fades its children in from `from` at `at` seconds. Wrap anything that should not be there from the first frame. */
export const Reveal: React.FC<{ at?: number; over?: number; from?: "up" | "down" | "left" | "right" | "none"; style?: Style; children?: React.ReactNode }> = ({ at = 0, over = 0.6, from = "up", style, children }) => {
  const t = useEntrance(at, over);
  const d = (1 - t) * 28;
  const move = from === "up" ? `translateY(${d}px)` : from === "down" ? `translateY(${-d}px)` : from === "left" ? `translateX(${d}px)` : from === "right" ? `translateX(${-d}px)` : "none";
  return <div style={{ opacity: t, transform: move, ...style }}>{children}</div>;
};

/** A small monospace label: "INPUT: BRAIN_MRI.JPG". tone "accent" is the cyan, "good" green, "warn" amber, "muted" grey. */
export const Tag: React.FC<{ tone?: "accent" | "good" | "warn" | "muted"; style?: Style; children?: React.ReactNode }> = ({ tone = "accent", style, children }) => {
  const c = useColors();
  const color = tone === "good" ? "#5cffb0" : tone === "warn" ? "#ffb347" : tone === "muted" ? COLORS.muted : c.flame;
  return <span style={{ fontFamily: MONO, fontSize: 18, letterSpacing: 2.4, textTransform: "uppercase", color: alpha(color, 0.9), whiteSpace: "nowrap", ...style }}>{children}</span>;
};

/** A rounded pill with a border, for a short fact: "Conformal set { Glioma }". */
export const Chip: React.FC<{ tone?: "accent" | "good" | "warn" | "muted"; style?: Style; children?: React.ReactNode }> = ({ tone = "accent", style, children }) => {
  const c = useColors();
  const color = tone === "good" ? "#5cffb0" : tone === "warn" ? "#ffb347" : tone === "muted" ? COLORS.muted : c.flame;
  return <span style={{ display: "inline-block", fontFamily: MONO, fontSize: 20, color, border: `1px solid ${alpha(color, 0.45)}`, background: alpha(color, 0.08), borderRadius: 999, padding: "6px 16px", whiteSpace: "nowrap", ...style }}>{children}</span>;
};

/** A bordered card. `title` is a small label at its top edge. It enters at `at` seconds. Place it with `style` (position, width, height). */
export const Panel: React.FC<{ title?: string; at?: number; style?: Style; children?: React.ReactNode }> = ({ title, at = 0, style, children }) => {
  const t = useEntrance(at, 0.6);
  return (
    <div data-kit-block="panel" style={{ background: alpha(COLORS.panel, 0.82), border: `1px solid ${COLORS.line}`, borderRadius: 14, padding: 28, boxSizing: "border-box", opacity: t, transform: `translateY(${(1 - t) * 24}px)`, boxShadow: "0 24px 60px #0008", ...style }}>
      {title ? <Tag tone="muted" style={{ display: "block", marginBottom: 14 }}>{title}</Tag> : null}
      {children}
    </div>
  );
};

/** A picture from the repository in a frame. With `height` (px) the frame is that tall and as wide as the picture needs; without it, it fills the width it is given. `aspect` is the picture's width divided by its height (so the frame fits it exactly).
 *  `heat` adds an animated hot spot at x, y (percent of the picture) with radius r (percent); it is always tagged as an illustration. */
export const Picture: React.FC<{ src: string; aspect: number; tag?: string; at?: number; heat?: { x: number; y: number; r: number; at?: number }; height?: number; style?: Style }> = ({ src, aspect, tag, at = 0, heat, height, style }) => {
  const t = useEntrance(at, 0.7);
  const h = useEntrance(heat?.at ?? at + 1, 1.2);
  const frame = useSceneFrame();
  const { fps } = useVideoConfig();
  const pulse = 1 + Math.sin((frame / fps) * 3) * 0.05;
  const c = useColors();
  return (
    <div style={{ opacity: t, transform: `scale(${0.96 + 0.04 * t})`, ...style }}>
      {tag ? <Tag style={{ display: "block", marginBottom: 10 }}>{tag}</Tag> : null}
      <div data-kit-block="picture" style={{ position: "relative", aspectRatio: `${aspect}`, ...(height ? { height, width: Math.round(height * aspect) } : { width: "100%" }), maxWidth: "100%", background: "#000", border: `1px solid ${alpha(c.flame, 0.35)}`, borderRadius: 12, overflow: "hidden", boxShadow: `0 0 50px ${alpha(c.flame, 0.14)}` }}>
        <Img src={src} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
        {heat ? (
          <div style={{ position: "absolute", left: `${heat.x}%`, top: `${heat.y}%`, width: `${heat.r * 2}%`, aspectRatio: "1", transform: `translate(-50%, -50%) scale(${(0.4 + 0.6 * h) * pulse})`, opacity: h * 0.85, borderRadius: "50%", background: "radial-gradient(circle, #ff3b30cc 0%, #ff9f0aaa 35%, #ffd60a55 60%, transparent 72%)", mixBlendMode: "screen" }} />
        ) : null}
      </div>
      {heat ? <Tag tone="warn" style={{ display: "block", marginTop: 10, opacity: h }}>Illustrative overlay</Tag> : null}
    </div>
  );
};

/** A number that counts up to `value` from `at` seconds. `decimals` digits after the point; `suffix` such as "%". */
export const BigNumber: React.FC<{ value: number; decimals?: number; suffix?: string; at?: number; over?: number; size?: number; tone?: "accent" | "good" | "warn"; style?: Style }> = ({ value, decimals = 0, suffix = "", at = 0, over = 1.2, size = 96, tone = "accent", style }) => {
  const t = useEntrance(at, over);
  const c = useColors();
  const color = tone === "good" ? "#5cffb0" : tone === "warn" ? "#ffb347" : c.flame;
  return <span style={{ fontFamily: MONO, fontWeight: 700, fontSize: size, lineHeight: 1, color, opacity: Math.min(1, t * 4), textShadow: `0 0 28px ${alpha(color, 0.35)}`, ...style }}>{(value * t).toFixed(decimals)}{suffix}</span>;
};

/** Horizontal bars. Each row is { label, value (0 to 100, the bar length), text (what is written at the right, the real figure) }.
 *  Rows fill one after the other from `at` seconds, `gap` seconds apart. */
export const Bars: React.FC<{ rows: { label: string; value: number; text: string }[]; at?: number; gap?: number; style?: Style }> = ({ rows, at = 0, gap = 0.25, style }) => {
  const frame = useSceneFrame();
  const { fps } = useVideoConfig();
  const c = useColors();
  return (
    <div style={{ display: "grid", gap: 20, ...style }}>
      {rows.map((row, i) => {
        const start = Math.round((at + i * gap) * fps);
        const grow = spring({ frame: frame - start, fps, config: { damping: 200 } });
        return (
          <div key={row.label} style={{ opacity: Math.min(1, grow * 3) }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontFamily: MONO, fontSize: 24, marginBottom: 8, color: COLORS.muted }}>
              <span>{row.label}</span>
              <span style={{ color: COLORS.text }}>{row.text}</span>
            </div>
            <div style={{ height: 12, borderRadius: 6, background: alpha(c.flame, 0.1), overflow: "hidden" }}>
              <div style={{ width: `${Math.min(Math.max(row.value, 0), 100) * grow}%`, height: "100%", borderRadius: 6, background: `linear-gradient(90deg, ${c.ember}, ${c.flame})`, boxShadow: `0 0 14px ${alpha(c.flame, 0.5)}` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
};

/** Lays its children side by side, filling the scene area. `weights` is how much room each child gets (default equal); `space` in px. Children
 *  are sized by the layout, never by pixel positions, so nothing can run off the stage. Use this instead of position: "absolute". */
export const Split: React.FC<{ weights?: number[]; space?: number; align?: "start" | "center" | "stretch"; style?: Style; children?: React.ReactNode }> = ({ weights, space = 48, align = "stretch", style, children }) => {
  const items = React.Children.toArray(children);
  return (
    <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "row", gap: space, alignItems: align === "start" ? "flex-start" : align === "center" ? "center" : "stretch", ...style }}>
      {items.map((child, i) => (
        <div key={i} style={{ flex: `${weights?.[i] ?? 1} 1 0`, minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column" }}>{child}</div>
      ))}
    </div>
  );
};
/** Stacks its children top to bottom with `space` px between them. Inside a Split column, or on its own it fills the scene area. A child with
 *  `grow` (see the style: flex: 1) takes the remaining height. */
export const Stack: React.FC<{ space?: number; justify?: "start" | "center" | "end" | "between"; align?: "start" | "center" | "stretch"; style?: Style; children?: React.ReactNode }> = ({ space = 28, justify = "start", align = "stretch", style, children }) => (
  <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: space, justifyContent: justify === "start" ? "flex-start" : justify === "end" ? "flex-end" : justify === "between" ? "space-between" : "center", alignItems: align === "start" ? "flex-start" : align === "center" ? "center" : "stretch", ...style }}>{children}</div>
);/** A heading. size "display" (the big title), "title" or "label". */
export const Heading: React.FC<{ size?: "display" | "title" | "label"; at?: number; style?: Style; children?: React.ReactNode }> = ({ size = "title", at = 0, style, children }) => {
  const t = useEntrance(at, 0.7);
  const px = size === "display" ? 120 : size === "title" ? 64 : 34;
  return <div style={{ fontFamily: FONT, fontWeight: 700, fontSize: px, lineHeight: 1.05, letterSpacing: "-0.02em", opacity: t, transform: `translateY(${(1 - t) * 20}px)`, ...style }}>{children}</div>;
};
