import React from "react";
import { AbsoluteFill, Easing, Img, interpolate, spring, useVideoConfig } from "remotion";
import { alpha } from "../theme";
import { useColors, useFonts, useStyleTokens } from "../palette";
import { StyleBackdrop } from "../StyleBackdrop";
import { useLayoutProbe } from "./probe";
import { useSceneFrame } from "./clock";
import { needNumbers, onStage } from "./guard";

// The CINEMA part of the design kit. The first part of the kit (Screen, Split, Stack, Panel, Bars) lays a scene out like a page. These pieces
// put things on a 1920 x 1080 STAGE by position and make them MOVE: a camera that pushes and pans, layers that slide at different speeds,
// nodes that pop in, links that draw themselves, dots that travel along them, rings that pulse, words that arrive one by one, a gauge that
// fills, a chart that draws. Every piece is a pure function of the frame (so any still is exact) and takes its colours, type and motion from
// the style of the video, so the same scene looks right in all six styles. Positions are pixel CENTRES on the stage unless said otherwise.

type Tone = "accent" | "alt" | "good" | "warn" | "muted";
type Pt = [number, number];
type Style = React.CSSProperties;
const STAGE_W = 1920;
const STAGE_H = 1080;

function useTone() {
  const c = useColors();
  return (tone: Tone = "accent") => (tone === "alt" ? c.ember : tone === "good" ? c.good : tone === "warn" ? c.warn : tone === "muted" ? c.muted : c.flame);
}
const EASES = { out: Easing.out(Easing.cubic), inout: Easing.inOut(Easing.cubic), linear: Easing.linear, back: Easing.out(Easing.back(1.4)), expo: Easing.out(Easing.exp) };
/** Progress 0 to 1 from `at` seconds over `over` seconds. */
function useProgress(at: number, over: number, ease: keyof typeof EASES = "out"): number {
  const frame = useSceneFrame();
  const { fps } = useVideoConfig();
  const { motion } = useStyleTokens();
  const from = Math.round(at * fps);
  const to = Math.max(from + 1, Math.round((at + over / motion.speed) * fps));
  return interpolate(frame, [from, to], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: EASES[ease] });
}
/** A small deterministic random number generator, so a scene looks the same on every draw. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The colours of the film's look, for drawing a backdrop or anything of your own: ink (page), panel, raise, line, text, muted, flame (accent), ember (second accent), core, good, warn. */
export { useColors, useFonts };

// ---- The grid ------------------------------------------------------------------------------------------------------------------------------------------
/** The centre of a cell of a 12 by 6 grid laid over the stage (margins 160 and 120), as [x, y]. cell(0, 0) is top left, cell(11, 5) bottom right. Use half cells (1.5) between. */
export function cell(col: number, row: number, cols = 12, rows = 6): Pt {
  return [Math.round(160 + (col + 0.5) * (1600 / cols)), Math.round(120 + (row + 0.5) * (840 / rows))];
}

// ---- The stage and its camera -----------------------------------------------------------------------------------------------------------------------
type Cam = { x: number; y: number; zoom: number };
const CameraContext = React.createContext<Cam>({ x: 0, y: 0, zoom: 1 });
export type CameraMove = { from?: Partial<Cam>; to?: Partial<Cam>; at?: number; over?: number; ease?: "out" | "inout" | "linear" };

/**
 * The cinema stage: a full-bleed backdrop in the video's style and a camera. `camera` moves the whole world: `from` and `to` are { x, y, zoom }
 * (x and y shift the picture in pixels, zoom 1 is as drawn, 1.15 is a slow push in), over `over` seconds starting at `at`. A move is a gentle
 * 1.00 to 1.08 zoom or a 60 to 200 px pan; it must be finished by 80 percent of the scene. `vignette` darkens the corners. `background` is "film" (the
 * backdrop of the film's look) or "none": a plain colour field you cover with a backdrop of your own, drawn from the film's colours (useColors()).
 */
export const Stage: React.FC<{ camera?: CameraMove; vignette?: boolean; background?: "film" | "none"; children?: React.ReactNode }> = ({ camera, vignette = true, background = "film", children }) => {
  const frame = useSceneFrame();
  const { fps, width, height } = useVideoConfig();
  const c = useColors();
  const f = useFonts();
  const root = React.useRef<HTMLDivElement>(null);
  useLayoutProbe(root, { left: 0, top: 0 }, "cinema");
  const p = useProgress(camera?.at ?? 0, camera?.over ?? 6, camera?.ease ?? "inout");
  const from = { x: 0, y: 0, zoom: 1, ...camera?.from };
  const to = { x: from.x, y: from.y, zoom: from.zoom, ...camera?.to };
  const cam: Cam = camera ? { x: from.x + (to.x - from.x) * p, y: from.y + (to.y - from.y) * p, zoom: from.zoom + (to.zoom - from.zoom) * p } : { x: 0, y: 0, zoom: 1 };
  return (
    <AbsoluteFill style={{ fontFamily: f.body, color: c.text, overflow: "hidden" }}>
      {background === "none" ? <AbsoluteFill style={{ background: c.ink }} /> : <StyleBackdrop frame={frame} fps={fps} width={width} height={height} />}
      <div ref={root} style={{ position: "absolute", left: 0, top: 0, width: STAGE_W, height: STAGE_H }}>
        <div style={{ position: "absolute", inset: 0, transform: `translate(${-cam.x}px, ${-cam.y}px) scale(${cam.zoom})`, transformOrigin: "50% 50%" }}>
          <CameraContext.Provider value={cam}>{children}</CameraContext.Provider>
        </div>
      </div>
      {vignette ? <AbsoluteFill style={{ background: `radial-gradient(ellipse at 50% 50%, transparent 55%, ${alpha("#000000", 0.38)} 100%)`, pointerEvents: "none" }} /> : null}
    </AbsoluteFill>
  );
};

/** A layer of the world that moves at its own speed when the camera moves: depth 0 stays still (far away), 1 moves with the camera (near), above 1 moves faster (in front). */
export const Layer: React.FC<{ depth?: number; style?: Style; children?: React.ReactNode }> = ({ depth = 1, style, children }) => {
  const cam = React.useContext(CameraContext);
  const s = (1 + (cam.zoom - 1) * depth) / cam.zoom;
  return <div style={{ position: "absolute", inset: 0, transform: `translate(${(1 - depth) * cam.x}px, ${(1 - depth) * cam.y}px) scale(${s})`, transformOrigin: "50% 50%", ...style }}>{children}</div>;
};

// ---- Icons ------------------------------------------------------------------------------------------------------------------------------------------------
// Drawn here as simple strokes on a 24 by 24 grid, so there is nothing to license and every one takes the style's colour.
const ICON_PATHS: Record<string, React.ReactNode> = {
  database: (<><ellipse cx="12" cy="6" rx="7" ry="3" /><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6" /><path d="M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3" /></>),
  server: (<><rect x="3" y="4" width="18" height="6" rx="1.5" /><rect x="3" y="14" width="18" height="6" rx="1.5" /><path d="M7 7h.01M7 17h.01M11 7h6M11 17h6" /></>),
  cloud: <path d="M7 18a4 4 0 0 1-.6-7.96A6 6 0 0 1 18 9.5a4.2 4.2 0 0 1-.5 8.5H7z" />,
  code: <path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16" />,
  file: (<><path d="M6 3h8l5 5v13H6z" /><path d="M14 3v5h5M9 13h6M9 17h6" /></>),
  user: (<><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" /></>),
  users: (<><circle cx="9" cy="8" r="3.5" /><path d="M2 20c0-3.6 3-6 7-6s7 2.4 7 6M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5c2.4.7 4 2.6 4 5.5" /></>),
  lock: (<><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>),
  bolt: <path d="M13 2L4 14h7l-1 8 9-12h-7z" />,
  chart: <path d="M4 20V4M4 20h16M8 16v-4M12 16V8M16 16v-6" />,
  globe: (<><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" /></>),
  cube: <path d="M12 2l9 5v10l-9 5-9-5V7zM12 12l9-5M12 12L3 7M12 12v10" />,
  brain: (<><path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 3 3 3 3 0 0 0 3-3V7a3 3 0 0 0-3-3z" /><path d="M15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-3 3 3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z" /></>),
  gear: (<><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2" /></>),
  mail: (<><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></>),
  search: (<><circle cx="11" cy="11" r="6" /><path d="M16 16l5 5" /></>),
  image: (<><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="M21 16l-5-5-8 9" /></>),
  play: (<><circle cx="12" cy="12" r="9" /><path d="M10 8l6 4-6 4z" /></>),
  check: <path d="M4 12l5 5L20 6" />,
  heart: <path d="M12 21C5 15 3 11.5 3 8.5A4.5 4.5 0 0 1 12 6a4.5 4.5 0 0 1 9 2.5C21 11.5 19 15 12 21z" />,
  clock: (<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>),
  layers: <path d="M12 3l9 5-9 5-9-5zM3 13l9 5 9-5M3 17l9 5 9-5" />,
  branch: (<><circle cx="6" cy="5" r="2" /><circle cx="6" cy="19" r="2" /><circle cx="18" cy="9" r="2" /><path d="M6 7v10M18 11c0 4-6 3-12 6" /></>),
  terminal: (<><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M7 9l3 3-3 3M13 15h4" /></>),
  star: <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />,
  rocket: <path d="M12 2c4 2 6 6 6 10l-3 3H9l-3-3c0-4 2-8 6-10zM9 15l-3 3v3l4-2M15 15l3 3v3l-4-2M12 9h.01" />,
  shield: <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />,
};
export const ICON_NAMES = Object.keys(ICON_PATHS);
/** A simple line icon. `name` is one of: database, server, cloud, code, file, user, users, lock, bolt, chart, globe, cube, brain, gear, mail, search, image, play, check, heart, clock, layers, branch, terminal, star, rocket, shield. */
export const Icon: React.FC<{ name: string; size?: number; tone?: Tone; style?: Style }> = ({ name, size = 56, tone = "accent", style }) => {
  const color = useTone()(tone);
  const { shape } = useStyleTokens();
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={shape.border >= 3 ? 2.2 : 1.7} strokeLinecap="round" strokeLinejoin="round" style={style} aria-hidden="true">
      {ICON_PATHS[name] ?? ICON_PATHS.cube}
    </svg>
  );
};

// ---- Nodes, links and flow ------------------------------------------------------------------------------------------------------------------------
/**
 * A glowing point of the story: a ring with an icon, and a name below it. (x, y) is the centre of the ring. It pops in at `at` seconds and breathes
 * after that. `sub` is a small second line. Keep the ring at least 120 and the name short (under 18 characters).
 */
export const Node: React.FC<{ x: number; y: number; label?: string; sub?: string; icon?: string; size?: number; tone?: Tone; at?: number; style?: Style }> = ({ x, y, label, sub, icon = "cube", size = 140, tone = "accent", at = 0, style }) => {
  needNumbers("Node", { x, y });
  const frame = useSceneFrame();
  const { fps } = useVideoConfig();
  const color = useTone()(tone);
  const c = useColors();
  const f = useFonts();
  const { shape, type } = useStyleTokens();
  const pop = spring({ frame: frame - Math.round(at * fps), fps, config: { damping: 14, stiffness: 140, mass: 0.7 } });
  const t = Math.min(Math.max(pop, 0), 1.2);
  const breathe = 1 + Math.sin(frame / fps * 2 + x * 0.01) * 0.018;
  const round = shape.radius >= 20 ? "50%" : Math.max(shape.radius + 14, 16);
  const width = Math.max(size, 190);
  return (
    <div data-kit-block="node" style={{ position: "absolute", left: x - width / 2, top: y - size / 2, width, display: "flex", flexDirection: "column", alignItems: "center", gap: 14, opacity: Math.min(1, t * 2.5), transform: `scale(${(0.4 + 0.6 * t) * breathe})`, transformOrigin: `50% ${size / 2}px`, ...style }}>
      <div style={{ width: size, height: size, borderRadius: round, display: "grid", placeItems: "center", background: shape.shadow === "glow" ? `radial-gradient(circle at 35% 30%, ${alpha(color, 0.3)}, ${alpha(c.panel, 0.92)} 70%)` : alpha(c.panel, 0.95), border: `${Math.max(shape.border, 2)}px solid ${alpha(color, 0.85)}`, boxShadow: shape.shadow === "glow" ? `0 0 ${size * 0.45}px ${alpha(color, 0.35)}` : shape.shadow === "hard" ? `6px 6px 0 ${c.text}` : shape.shadow === "soft" ? `0 14px 30px ${alpha(c.text, 0.16)}` : "none" }}>
        <Icon name={icon} size={Math.round(size * 0.46)} tone={tone} />
      </div>
      {label ? <div style={{ fontFamily: f.display, fontWeight: Math.min(type.weight, 700), fontSize: 28, letterSpacing: `${type.tracking}em`, textAlign: "center", lineHeight: 1.15, color: c.text, whiteSpace: "nowrap" }}>{label}</div> : null}
      {sub ? <div style={{ fontFamily: f.mono, fontSize: 20, color: c.muted, textAlign: "center", whiteSpace: "nowrap" }}>{sub}</div> : null}
    </div>
  );
};

/** The ends of a link moved `gap` px in from the two centres, so a line between two nodes meets their edges. */
function inset(from: Pt, to: Pt, gap: number): [Pt, Pt] {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const len = Math.hypot(dx, dy) || 1;
  const g = Math.min(gap, len / 2 - 1);
  return [[from[0] + (dx / len) * g, from[1] + (dy / len) * g], [to[0] - (dx / len) * g, to[1] - (dy / len) * g]];
}
/** A point on the curve a Link draws, at progress t (0 to 1). */
export function curvePoint(from: Pt, to: Pt, bend: number, t: number): Pt {
  const mx = (from[0] + to[0]) / 2;
  const my = (from[1] + to[1]) / 2;
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const cx = mx - dy * bend;
  const cy = my + dx * bend;
  const u = 1 - t;
  return [u * u * from[0] + 2 * u * t * cx + t * t * to[0], u * u * from[1] + 2 * u * t * cy + t * t * to[1]];
}
function curvePath(from: Pt, to: Pt, bend: number) {
  const mx = (from[0] + to[0]) / 2;
  const my = (from[1] + to[1]) / 2;
  const cx = mx - (to[1] - from[1]) * bend;
  const cy = my + (to[0] - from[0]) * bend;
  return { d: `M ${from[0]} ${from[1]} Q ${cx} ${cy} ${to[0]} ${to[1]}`, control: [cx, cy] as Pt };
}
/**
 * A line that draws itself from `from` to `to` (both [x, y]) starting at `at`, over `over` seconds. `bend` curves it (0 straight, 0.2 a gentle arc,
 * negative the other way). `arrow` adds a head at the end. Give the CENTRES of the two nodes: the line is drawn `gap` px in from each centre (default 100, a node of 140 to 160) so it meets their edges.
 */
export const Link: React.FC<{ from: Pt; to: Pt; at?: number; over?: number; bend?: number; tone?: Tone; arrow?: boolean; dashed?: boolean; width?: number; gap?: number }> = ({ from: start, to: end, at = 0, over = 0.9, bend = 0, tone = "accent", arrow = true, dashed = false, width = 3, gap = 100 }) => {
  const t = useProgress(at, over, "inout");
  const color = useTone()(tone);
  const [from, to] = inset(start, end, gap);
  const { d, control } = curvePath(from, to, bend);
  const angle = (Math.atan2(to[1] - control[1], to[0] - control[0]) * 180) / Math.PI;
  return (
    <svg width={STAGE_W} height={STAGE_H} viewBox={`0 0 ${STAGE_W} ${STAGE_H}`} style={{ position: "absolute", left: 0, top: 0, overflow: "visible" }} aria-hidden="true">
      <path d={d} fill="none" stroke={alpha(color, 0.18)} strokeWidth={width + 6} strokeLinecap="round" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - t} opacity={t > 0 ? 1 : 0} />
      <path d={d} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" pathLength={1} strokeDasharray={dashed ? "0.012 0.02" : "1"} strokeDashoffset={dashed ? 0 : 1 - t} style={dashed ? { clipPath: `inset(0 ${(1 - t) * 100}% 0 0)` } : undefined} opacity={t > 0 ? 1 : 0} />
      {arrow ? <polygon points="0,-11 22,0 0,11" fill={color} opacity={t > 0.96 ? 1 : 0} transform={`translate(${to[0]} ${to[1]}) rotate(${angle}) translate(-24 0)`} /> : null}
    </svg>
  );
};

/** Dots that travel along the same curve as a Link (same from, to and bend) once it has drawn. `count` dots, one trip every `period` seconds. */
export const Flow: React.FC<{ from: Pt; to: Pt; at?: number; bend?: number; tone?: Tone; count?: number; period?: number; size?: number; gap?: number }> = ({ from: start, to: end, at = 1, bend = 0, tone = "accent", count = 3, period = 2.4, size = 9, gap = 100 }) => {
  const [from, to] = inset(start, end, gap);
  const frame = useSceneFrame();
  const { fps } = useVideoConfig();
  const color = useTone()(tone);
  const t0 = frame / fps - at;
  if (t0 < 0) return null;
  const dots: React.ReactNode[] = [];
  for (let i = 0; i < count; i += 1) {
    for (let k = 0; k < 4; k += 1) {
      const raw = t0 / period + i / count - k * 0.018;
      const u = raw - Math.floor(raw);
      const [px, py] = curvePoint(from, to, bend, u);
      const fade = Math.min(1, Math.min(u, 1 - u) * 9);
      dots.push(<circle key={`${i}-${k}`} cx={px} cy={py} r={size * (1 - k * 0.2)} fill={color} opacity={fade * (1 - k * 0.24)} />);
    }
  }
  return (
    <svg width={STAGE_W} height={STAGE_H} viewBox={`0 0 ${STAGE_W} ${STAGE_H}`} style={{ position: "absolute", left: 0, top: 0, overflow: "visible", filter: `drop-shadow(0 0 6px ${alpha(color, 0.8)})` }} aria-hidden="true">
      {dots}
    </svg>
  );
};

/** Rings that grow and fade from (x, y), one after another: a signal leaving a point. `r` is the biggest radius. */
export const Pulse: React.FC<{ x: number; y: number; r?: number; at?: number; tone?: Tone; rings?: number; period?: number }> = ({ x, y, r = 150, at = 0, tone = "accent", rings = 3, period = 2.6 }) => {
  const frame = useSceneFrame();
  const { fps } = useVideoConfig();
  const color = useTone()(tone);
  const t0 = frame / fps - at;
  if (t0 < 0) return null;
  return (
    <svg width={STAGE_W} height={STAGE_H} viewBox={`0 0 ${STAGE_W} ${STAGE_H}`} style={{ position: "absolute", left: 0, top: 0, overflow: "visible" }} aria-hidden="true">
      {Array.from({ length: rings }, (_, i) => {
        const raw = t0 / period + i / rings;
        const u = raw - Math.floor(raw);
        return <circle key={i} cx={x} cy={y} r={r * (0.25 + 0.75 * u)} fill="none" stroke={color} strokeWidth={2.5} opacity={(1 - u) * 0.55} />;
      })}
    </svg>
  );
};

/** Small dots circling a point on a faint ring: a system at work. `period` is seconds per turn. */
export const Orbit: React.FC<{ x: number; y: number; r?: number; count?: number; period?: number; at?: number; tone?: Tone; tilt?: number }> = ({ x, y, r = 200, count = 3, period = 9, at = 0, tone = "accent", tilt = 0.38 }) => {
  const frame = useSceneFrame();
  const { fps } = useVideoConfig();
  const color = useTone()(tone);
  const t = useProgress(at, 0.8);
  const turn = (frame / fps / period) * Math.PI * 2;
  return (
    <svg width={STAGE_W} height={STAGE_H} viewBox={`0 0 ${STAGE_W} ${STAGE_H}`} style={{ position: "absolute", left: 0, top: 0, overflow: "visible", opacity: t }} aria-hidden="true">
      <ellipse cx={x} cy={y} rx={r} ry={r * tilt} fill="none" stroke={alpha(color, 0.3)} strokeWidth={2} />
      {Array.from({ length: count }, (_, i) => {
        const a = turn + (i / count) * Math.PI * 2;
        return <circle key={i} cx={x + Math.cos(a) * r} cy={y + Math.sin(a) * r * tilt} r={9} fill={color} style={{ filter: `drop-shadow(0 0 8px ${alpha(color, 0.9)})` }} />;
      })}
    </svg>
  );
};

// ---- Atmosphere --------------------------------------------------------------------------------------------------------------------------------------
/** Soft specks drifting upward, deterministic. Put it in a Layer with a low depth to sit far behind, or a high one to pass in front. */
export const Particles: React.FC<{ count?: number; seed?: number; tone?: Tone; speed?: number; size?: number }> = ({ count = 36, seed = 7, tone = "accent", speed = 1, size = 5 }) => {
  const frame = useSceneFrame();
  const { fps } = useVideoConfig();
  const color = useTone()(tone);
  const rand = seeded(seed);
  const specks = Array.from({ length: count }, () => ({ x: rand() * STAGE_W, y: rand() * STAGE_H, r: (0.35 + rand() * 0.9) * size, v: (12 + rand() * 30) * speed, a: 0.12 + rand() * 0.38, p: rand() * 6.28 }));
  const sec = frame / fps;
  return (
    <svg width={STAGE_W} height={STAGE_H} viewBox={`0 0 ${STAGE_W} ${STAGE_H}`} style={{ position: "absolute", left: 0, top: 0, overflow: "visible" }} aria-hidden="true">
      {specks.map((s, i) => {
        const y = (((s.y - s.v * sec) % STAGE_H) + STAGE_H) % STAGE_H;
        const x = s.x + Math.sin(sec * 0.6 + s.p) * 18;
        return <circle key={i} cx={x} cy={y} r={s.r} fill={color} opacity={s.a * (0.7 + 0.3 * Math.sin(sec * 1.4 + s.p))} />;
      })}
    </svg>
  );
};

/** A soft coloured glow behind the story. (x, y) centre, `r` radius, drifts slowly. */
export const Glow: React.FC<{ x: number; y: number; r?: number; tone?: Tone; at?: number; strength?: number }> = ({ x, y, r = 420, tone = "accent", at = 0, strength = 0.28 }) => {
  const frame = useSceneFrame();
  const { fps } = useVideoConfig();
  const color = useTone()(tone);
  const t = useProgress(at, 1.4);
  const drift = Math.sin((frame / fps) * 0.5) * 24;
  return <div style={{ position: "absolute", left: x - r + drift, top: y - r, width: r * 2, height: r * 2, borderRadius: "50%", background: `radial-gradient(circle, ${alpha(color, strength)} 0%, transparent 68%)`, opacity: t, pointerEvents: "none" }} />;
};

/** A plain shape for decoration: a ring, a disc, a rounded square or a thick line. Not for text. */
export const Shape: React.FC<{ kind?: "ring" | "disc" | "square" | "bar"; x: number; y: number; size?: number; tone?: Tone; at?: number; spin?: number; float?: number; opacity?: number }> = ({ kind = "ring", x, y, size = 200, tone = "accent", at = 0, spin = 0, float = 14, opacity = 0.5 }) => {
  const frame = useSceneFrame();
  const { fps } = useVideoConfig();
  const color = useTone()(tone);
  const t = useProgress(at, 1.0, "back");
  const sec = frame / fps;
  const base: Style = { position: "absolute", left: x - size / 2, top: y - size / 2 + Math.sin(sec * 0.9 + x) * float, width: kind === "bar" ? size * 1.8 : size, height: kind === "bar" ? Math.max(8, size * 0.07) : size, opacity: opacity * Math.min(1, t * 2), transform: `scale(${0.5 + 0.5 * t}) rotate(${sec * spin}deg)` };
  if (kind === "ring") return <div style={{ ...base, borderRadius: "50%", border: `3px solid ${color}` }} />;
  if (kind === "disc") return <div style={{ ...base, borderRadius: "50%", background: `radial-gradient(circle at 35% 30%, ${alpha(color, 0.9)}, ${alpha(color, 0.25)})` }} />;
  if (kind === "square") return <div style={{ ...base, borderRadius: size * 0.2, border: `3px solid ${color}` }} />;
  return <div style={{ ...base, borderRadius: 999, background: color }} />;
};

/** The left edge of a text box of width `w`, moved if needed so the box stays 60 px inside the stage (a model that mixes up left edge and centre still gets a readable frame). */
function keepOnStage(left: number, w: number): number {
  if (w >= STAGE_W - 120) return 60;
  return Math.min(Math.max(left, 60), STAGE_W - 60 - w);
}

// ---- Words ---------------------------------------------------------------------------------------------------------------------------------------------------
/**
 * Words that arrive one at a time, each rising out of a blur: for a headline or a line that the narrator says. y is the MIDDLE of the lines. x is where
 * the text aligns: its centre for align "center" (the default), its left edge for "left", its right edge for "right". `w` is the width it may use. `at` is when the first word arrives and `per` the delay between words; or give `times` (one second value per word) to land each word
 * when it is spoken. `size` in px, `tone` for a coloured line, `align` left, center or right.
 */
export const Words: React.FC<{ text: string; x: number; y: number; w: number; size?: number; at?: number; per?: number; times?: number[]; tone?: Tone | "text"; align?: "left" | "center" | "right"; weight?: number; mono?: boolean; style?: Style }> = ({ text, x, y, w, size = 96, at = 0, per = 0.12, times, tone = "text", align = "center", weight, mono = false, style }) => {
  needNumbers("Words", { x, y, w });
  onStage("Words", x, y);
  const frame = useSceneFrame();
  const { fps } = useVideoConfig();
  const c = useColors();
  const f = useFonts();
  const pick = useTone();
  const { type, motion } = useStyleTokens();
  const color = tone === "text" ? c.text : pick(tone);
  const words = text.split(/\s+/).filter(Boolean);
  return (
    <div style={{ position: "absolute", left: keepOnStage(align === "center" ? x - w / 2 : align === "right" ? x - w : x, w), top: y, width: w, transform: "translateY(-50%)", display: "flex", flexWrap: "wrap", columnGap: size * 0.28, rowGap: size * 0.05, justifyContent: align === "center" ? "center" : align === "right" ? "flex-end" : "flex-start", fontFamily: mono ? f.mono : f.display, fontWeight: weight ?? type.weight, fontSize: size, lineHeight: 1.08, letterSpacing: mono ? undefined : `${type.tracking}em`, textTransform: type.upper && !mono ? "uppercase" : "none", color, ...style }}>
      {words.map((word, i) => {
        const start = (times?.[i] ?? at + i * per) * fps;
        const t = interpolate(frame, [start, start + (0.5 / motion.speed) * fps], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: EASES.out });
        return (
          <span key={i} style={{ display: "inline-block", opacity: t, transform: `translateY(${(1 - t) * size * 0.35}px)`, filter: t < 1 ? `blur(${(1 - t) * 10}px)` : undefined }}>
            {word}
          </span>
        );
      })}
    </div>
  );
};

/** One line of small text for a label, a caption or a name: mono. y is its middle; x is where it aligns (centre by default, left edge for "left", right edge for "right"). */
export const Label: React.FC<{ text: string; x: number; y: number; at?: number; tone?: Tone | "text"; size?: number; w?: number; align?: "left" | "center" | "right" }> = ({ text, x, y, at = 0, tone = "muted", size = 24, w = 700, align = "center" }) => {
  needNumbers("Label", { x, y });
  onStage("Label", x, y);
  const t = useProgress(at, 0.6);
  const c = useColors();
  const f = useFonts();
  const pick = useTone();
  const color = tone === "text" ? c.text : pick(tone);
  return <div style={{ position: "absolute", left: keepOnStage(align === "center" ? x - w / 2 : align === "right" ? x - w : x, w), top: y + (1 - t) * 14, width: w, transform: "translateY(-50%)", fontFamily: f.mono, fontSize: Math.max(size, 18), letterSpacing: 1.6, color, textAlign: align, opacity: t }}>{text}</div>;
};

// ---- Figures ---------------------------------------------------------------------------------------------------------------------------------------------
/**
 * A ring that fills to `value` (0 to 100) with the figure counting up in the middle. `text` is what is written (the real figure, for example "96.75%");
 * the ring shows `value`. (x, y) is the centre.
 */
export const Gauge: React.FC<{ x: number; y: number; value: number; text: string; label?: string; size?: number; tone?: Tone; at?: number; over?: number }> = ({ x, y, value, text, label, size = 380, tone = "accent", at = 0, over = 1.6 }) => {
  const t = useProgress(at, over, "out");
  const color = useTone()(tone);
  const c = useColors();
  const f = useFonts();
  const { fonts, shape } = useStyleTokens();
  const stroke = Math.round(size * 0.075);
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const v = Math.min(Math.max(value, 0), 100) / 100;
  return (
    <div data-kit-block="gauge" style={{ position: "absolute", left: x - size / 2, top: y - size / 2, width: size, height: size, opacity: Math.min(1, t * 4) }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ position: "absolute", inset: 0, filter: shape.shadow === "glow" ? `drop-shadow(0 0 16px ${alpha(color, 0.45)})` : undefined }} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={alpha(color, 0.16)} strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={circ} strokeDashoffset={circ * (1 - v * t)} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </svg>
      <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 6 }}>
        <div style={{ fontFamily: fonts.figure === "mono" ? f.mono : f.display, fontWeight: 700, fontSize: Math.round(Math.min(size * 0.25, ((size - 2 * stroke - 40) * 0.9) / (Math.max(text.length, 3) * 0.62))), lineHeight: 1, color: c.text, whiteSpace: "nowrap" }}>{text}</div>
        {label ? <div style={{ fontFamily: f.mono, fontSize: 22, letterSpacing: 1.8, color: c.muted, textTransform: "uppercase", textAlign: "center", maxWidth: size * 0.7 }}>{label}</div> : null}
      </div>
    </div>
  );
};

/**
 * A line chart that draws itself. `points` are values from 0 to 100 (height), spread evenly across `w`. (x, y) is the CENTRE of the chart, `w` by `h`
 * its size. The last point gets a glowing dot. Say what the chart is with a Label; give real figures only.
 */
export const LineChart: React.FC<{ points: number[]; x: number; y: number; w?: number; h?: number; tone?: Tone; at?: number; over?: number }> = ({ points, x, y, w = 760, h = 340, tone = "accent", at = 0, over = 2 }) => {
  const t = useProgress(at, over, "inout");
  const color = useTone()(tone);
  const c = useColors();
  const n = Math.max(points.length, 2);
  const pad = 14;
  const pts: Pt[] = points.map((v, i) => [pad + (i / (n - 1)) * (w - pad * 2), pad + (1 - Math.min(Math.max(v, 0), 100) / 100) * (h - pad * 2)]);
  const d = pts.map((p, i) => `${i ? "L" : "M"} ${p[0]} ${p[1]}`).join(" ");
  const area = `${d} L ${pts[pts.length - 1][0]} ${h - pad} L ${pts[0][0]} ${h - pad} Z`;
  const last = pts[pts.length - 1];
  return (
    <div data-kit-block="chart" style={{ position: "absolute", left: x - w / 2, top: y - h / 2, width: w, height: h }}>
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ overflow: "visible" }} aria-hidden="true">
        {[0.25, 0.5, 0.75].map((g) => <line key={g} x1={pad} x2={w - pad} y1={pad + g * (h - pad * 2)} y2={pad + g * (h - pad * 2)} stroke={c.line} strokeWidth={1.5} />)}
        <path d={area} fill={alpha(color, 0.12)} style={{ clipPath: `inset(0 ${(1 - t) * 100}% 0 0)` }} />
        <path d={d} fill="none" stroke={color} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - t} />
        <circle cx={last[0]} cy={last[1]} r={11} fill={color} opacity={t > 0.97 ? 1 : 0} style={{ filter: `drop-shadow(0 0 10px ${alpha(color, 0.9)})` }} />
      </svg>
    </div>
  );
};

// ---- Pictures and windows ----------------------------------------------------------------------------------------------------------------------------
/** A picture from the repository or the facts, placed by its centre, `h` px tall (its width follows `aspect`), with a slow push-in. `tilt` turns it a few degrees. */
export const Frame: React.FC<{ src: string; aspect: number; x: number; y: number; h?: number; at?: number; tilt?: number; push?: number; tag?: string }> = ({ src, aspect, x, y, h = 520, at = 0, tilt = 0, push = 0.06, tag }) => {
  const t = useProgress(at, 0.9, "expo");
  const frame = useSceneFrame();
  const { fps } = useVideoConfig();
  const c = useColors();
  const f = useFonts();
  const { shape } = useStyleTokens();
  const w = Math.round(h * aspect);
  const zoom = 1 + push * Math.min(1, (frame / fps) / 8);
  return (
    <div style={{ position: "absolute", left: x - w / 2, top: y - h / 2, width: w, opacity: Math.min(1, t * 2.5), transform: `translateY(${(1 - t) * 40}px) scale(${0.9 + 0.1 * t}) rotate(${tilt * t}deg)` }}>
      {tag ? <div style={{ fontFamily: f.mono, fontSize: 20, letterSpacing: 2, textTransform: "uppercase", color: c.flame, marginBottom: 10 }}>{tag}</div> : null}
      <div data-kit-block="picture" style={{ position: "relative", width: w, height: h, overflow: "hidden", borderRadius: Math.min(shape.radius + 4, 24), border: `${Math.max(shape.border, 1)}px solid ${c.line}`, background: "#000", boxShadow: shape.shadow === "glow" ? `0 30px 80px ${alpha("#000000", 0.55)}, 0 0 60px ${alpha(c.flame, 0.14)}` : "0 24px 60px rgba(0,0,0,0.28)" }}>
        <Img src={src} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", transform: `scale(${zoom})` }} />
      </div>
    </div>
  );
};

/** A window with a title bar, for code, a console or an app screen. (x, y) is its CENTRE. Put children inside with absolute positions relative to the window's own top left. */
export const Device: React.FC<{ x: number; y: number; w?: number; h?: number; title?: string; at?: number; tone?: Tone; children?: React.ReactNode }> = ({ x, y, w = 760, h = 440, title, at = 0, tone = "accent", children }) => {
  const t = useProgress(at, 0.9, "expo");
  const c = useColors();
  const f = useFonts();
  const { shape } = useStyleTokens();
  const color = useTone()(tone);
  return (
    <div data-kit-block="panel" style={{ position: "absolute", left: x - w / 2, top: y - h / 2, width: w, height: h, opacity: Math.min(1, t * 2.5), transform: `translateY(${(1 - t) * 50}px) scale(${0.94 + 0.06 * t})`, background: alpha(c.panel, 0.94), border: `${Math.max(shape.border, 1)}px solid ${alpha(color, 0.5)}`, borderRadius: Math.min(shape.radius + 4, 22), overflow: "hidden", boxShadow: shape.shadow === "glow" ? `0 30px 80px ${alpha("#000000", 0.5)}, 0 0 50px ${alpha(color, 0.12)}` : shape.shadow === "hard" ? `8px 8px 0 ${c.text}` : "0 24px 60px rgba(0,0,0,0.25)" }}>
      <div style={{ height: 52, display: "flex", alignItems: "center", gap: 10, padding: "0 20px", borderBottom: `1px solid ${c.line}`, background: alpha(c.raise, 0.7) }}>
        <span style={{ width: 14, height: 14, borderRadius: "50%", background: c.warn }} />
        <span style={{ width: 14, height: 14, borderRadius: "50%", background: c.good }} />
        <span style={{ width: 14, height: 14, borderRadius: "50%", background: c.ember }} />
        {title ? <span style={{ marginLeft: 12, fontFamily: f.mono, fontSize: 20, color: c.muted, whiteSpace: "nowrap" }}>{title}</span> : null}
      </div>
      <div style={{ position: "absolute", left: 0, top: 52, right: 0, bottom: 0 }}>{children}</div>
    </div>
  );
};

/** One line of code inside a Device, typed out letter by letter. `y` is its top inside the window, `at` when typing starts, `cps` letters per second. */
export const Typed: React.FC<{ text: string; x?: number; y?: number; at?: number; cps?: number; tone?: Tone | "text"; size?: number }> = ({ text, x = 28, y = 24, at = 0, cps = 38, tone = "text", size = 26 }) => {
  const frame = useSceneFrame();
  const { fps } = useVideoConfig();
  const c = useColors();
  const f = useFonts();
  const pick = useTone();
  const shown = Math.max(0, Math.min(text.length, Math.floor((frame / fps - at) * cps)));
  const color = tone === "text" ? c.text : pick(tone);
  const caret = shown < text.length && frame % 20 < 12;
  return <div style={{ position: "absolute", left: x, top: y, fontFamily: f.mono, fontSize: Math.max(size, 18), color, whiteSpace: "pre" }}>{text.slice(0, shown)}{caret ? "\u258c" : ""}</div>;
};
