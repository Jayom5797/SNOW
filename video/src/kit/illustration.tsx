import React from "react";
import { AbsoluteFill, Easing, interpolate, useVideoConfig } from "remotion";
import { alpha } from "../theme";
import { useColors, useStyleTokens } from "../palette";
import { useSceneFrame } from "./clock";
import { needNumbers } from "./guard";
import { BACKDROP_KINDS, MATERIAL_KINDS, PROP_NAMES } from "../../../shared/props.js";

// The ILLUSTRATION part of the design kit. The cinema pieces (nodes, links, gauges) draw a diagram. These draw a PICTURE: props that stand for
// things (a lantern, a boat, a bee, a lighthouse), backdrops that set a place (paper, night, water), materials that decide how it is drawn
// (pencil that boils, ink, cut paper, neon) and strokes that draw themselves. Everything is a pure function of the frame and is coloured from
// the film's own palette, so the same scene looks right in every look the director designs.

type Tone = "accent" | "alt" | "good" | "warn" | "muted";
type Pt = [number, number];
const STAGE_W = 1920;
const STAGE_H = 1080;

function useTone() {
  const c = useColors();
  return (tone: Tone = "accent") => (tone === "alt" ? c.ember : tone === "good" ? c.good : tone === "warn" ? c.warn : tone === "muted" ? c.muted : c.flame);
}
const EASES = { out: Easing.out(Easing.cubic), inout: Easing.inOut(Easing.cubic), linear: Easing.linear, back: Easing.out(Easing.back(1.6)) };
function useProgress(at: number, over: number, ease: keyof typeof EASES = "out"): number {
  const frame = useSceneFrame();
  const { fps } = useVideoConfig();
  const { motion } = useStyleTokens();
  const from = Math.round(at * fps);
  const to = Math.max(from + 1, Math.round((at + over / motion.speed) * fps));
  return interpolate(frame, [from, to], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: EASES[ease] });
}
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

// ---- Props ------------------------------------------------------------------------------------------------------------------------------------------
type Pal = { M: string; S: string; t: string; bg: string; p: string; m: string };
const R = (n: number) => Math.round(n * 100) / 100;
const star5 = (cx: number, cy: number, outer: number, inner: number) =>
  Array.from({ length: 10 }, (_, i) => {
    const r = i % 2 === 0 ? outer : inner;
    const a = (-90 + i * 36) * (Math.PI / 180);
    return `${R(cx + r * Math.cos(a))},${R(cy + r * Math.sin(a))}`;
  }).join(" ");

const PROPS: Record<string, (k: Pal, id: string) => React.ReactNode> = {
  sun: (k) => (
    <>
      <g stroke={k.S} strokeWidth={5} strokeLinecap="round">
        {Array.from({ length: 10 }, (_, i) => {
          const a = (i * 36 * Math.PI) / 180;
          return <line key={i} x1={R(50 + 32 * Math.cos(a))} y1={R(50 + 32 * Math.sin(a))} x2={R(50 + 44 * Math.cos(a))} y2={R(50 + 44 * Math.sin(a))} />;
        })}
      </g>
      <circle cx={50} cy={50} r={22} fill={k.M} />
    </>
  ),
  moon: (k) => (
    <>
      <path d="M58 10 A40 40 0 1 0 90 66 A31 31 0 0 1 58 10 Z" fill={k.M} />
      <circle cx={34} cy={52} r={4} fill={k.S} opacity={0.45} />
      <circle cx={46} cy={72} r={6} fill={k.S} opacity={0.35} />
    </>
  ),
  star: (k) => (
    <>
      <polygon points={star5(50, 53, 42, 18)} fill={k.M} stroke={k.S} strokeWidth={3} strokeLinejoin="round" />
    </>
  ),
  cloud: (k) => (
    <>
      <g fill={k.M}>
        <circle cx={31} cy={58} r={17} />
        <circle cx={52} cy={44} r={23} />
        <circle cx={73} cy={58} r={17} />
        <rect x={20} y={56} width={64} height={19} rx={9.5} />
      </g>
      <rect x={26} y={68} width={52} height={5} rx={2.5} fill={k.S} opacity={0.25} />
    </>
  ),
  wave: (k) => (
    <>
      <path d="M6 82 A44 44 0 0 1 94 82 Z" fill={k.M} />
      <path d="M18 82 A32 32 0 0 1 82 82 Z" fill={k.S} />
      <path d="M30 82 A20 20 0 0 1 70 82 Z" fill={k.M} />
      <path d="M42 82 A8 8 0 0 1 58 82 Z" fill={k.S} />
      <path d="M0 86 Q12.5 76 25 86 T50 86 T75 86 T100 86" fill="none" stroke={k.t} strokeWidth={3} strokeLinecap="round" opacity={0.6} />
    </>
  ),
  hill: (k) => (
    <>
      <path d="M0 100 V68 Q22 30 48 52 T100 44 V100 Z" fill={k.S} />
      <path d="M0 100 V78 Q30 52 56 72 T100 66 V100 Z" fill={k.M} />
    </>
  ),
  mountain: (k) => (
    <>
      <path d="M0 92 L34 24 L54 58 L68 38 L100 92 Z" fill={k.M} />
      <path d="M34 24 L24 44 L31 40 L36 47 L41 40 L45 44 Z" fill={k.t} />
      <path d="M68 38 L61 51 L66 48 L69 52 L73 47 L76 50 Z" fill={k.t} opacity={0.9} />
      <path d="M0 92 L34 24 L54 58 L40 92 Z" fill={k.S} opacity={0.22} />
    </>
  ),
  tree: (k) => (
    <>
      <rect x={45} y={62} width={10} height={32} rx={2} fill={k.S} />
      <path d="M50 6 L72 36 H61 L80 64 H20 L39 36 H28 Z" fill={k.M} />
    </>
  ),
  flower: (k) => (
    <>
      <path d="M50 44 Q48 70 50 96" stroke={k.S} strokeWidth={5} fill="none" strokeLinecap="round" />
      <path d="M50 78 Q30 70 26 56 Q44 56 50 78 Z" fill={k.S} />
      <g fill={k.M}>
        {Array.from({ length: 6 }, (_, i) => (
          <ellipse key={i} cx={50} cy={22} rx={8.5} ry={15} transform={`rotate(${i * 60} 50 38)`} />
        ))}
      </g>
      <circle cx={50} cy={38} r={9} fill={k.S} />
    </>
  ),
  bee: (k, id) => (
    <>
      <defs>
        <clipPath id={`${id}-b`}>
          <ellipse cx={50} cy={58} rx={25} ry={17} />
        </clipPath>
      </defs>
      <ellipse cx={40} cy={36} rx={9} ry={15} fill={k.t} opacity={0.75} transform="rotate(-24 40 36)" />
      <ellipse cx={58} cy={34} rx={9} ry={15} fill={k.t} opacity={0.75} transform="rotate(20 58 34)" />
      <ellipse cx={50} cy={58} rx={25} ry={17} fill={k.M} />
      <g clipPath={`url(#${id}-b)`} fill={k.bg}>
        <rect x={40} y={38} width={7} height={40} />
        <rect x={54} y={38} width={7} height={40} />
      </g>
      <circle cx={76} cy={54} r={9} fill={k.M} />
      <circle cx={79} cy={52} r={2} fill={k.bg} />
      <path d="M26 58 L16 58" stroke={k.bg} strokeWidth={3} strokeLinecap="round" />
    </>
  ),
  bird: (k) => (
    <>
      <path d="M6 54 Q28 18 50 52 Q72 18 94 54" fill="none" stroke={k.M} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  fish: (k) => (
    <>
      <path d="M72 50 L94 30 V70 Z" fill={k.S} />
      <ellipse cx={42} cy={50} rx={34} ry={22} fill={k.M} />
      <path d="M36 32 Q50 18 60 34" fill={k.S} opacity={0.8} />
      <circle cx={26} cy={44} r={4} fill={k.bg} />
      <path d="M44 38 Q52 50 44 62" fill="none" stroke={k.bg} strokeWidth={2.5} opacity={0.4} />
    </>
  ),
  boat: (k) => (
    <>
      <path d="M50 8 V62" stroke={k.t} strokeWidth={3} />
      <path d="M48 12 V56 H18 Z" fill={k.t} />
      <path d="M53 22 V56 H80 Z" fill={k.S} />
      <path d="M8 62 H92 L80 86 H22 Z" fill={k.M} />
      <path d="M14 70 H86" stroke={k.bg} strokeWidth={2} opacity={0.35} />
    </>
  ),
  lantern: (k, id) => (
    <>
      <defs>
        <radialGradient id={`${id}-g`}>
          <stop offset="0" stopColor={k.t} stopOpacity={0.95} />
          <stop offset="0.5" stopColor={k.M} stopOpacity={0.7} />
          <stop offset="1" stopColor={k.M} stopOpacity={0} />
        </radialGradient>
      </defs>
      <circle cx={50} cy={58} r={42} fill={`url(#${id}-g)`} opacity={0.55} />
      <path d="M36 20 Q50 -2 64 20" fill="none" stroke={k.S} strokeWidth={3.5} />
      <rect x={34} y={20} width={32} height={8} rx={3} fill={k.S} />
      <rect x={30} y={28} width={40} height={50} rx={12} fill={k.M} />
      <rect x={38} y={34} width={24} height={38} rx={9} fill={k.t} opacity={0.9} />
      <rect x={34} y={78} width={32} height={8} rx={3} fill={k.S} />
      <path d="M50 28 V78" stroke={k.M} strokeWidth={2} opacity={0.5} />
    </>
  ),
  house: (k) => (
    <>
      <rect x={20} y={46} width={60} height={44} fill={k.M} />
      <path d="M10 48 L50 14 L90 48 Z" fill={k.S} />
      <rect x={42} y={62} width={16} height={28} rx={2} fill={k.bg} />
      <rect x={25} y={54} width={12} height={12} fill={k.t} opacity={0.9} />
      <rect x={63} y={54} width={12} height={12} fill={k.t} opacity={0.9} />
      <rect x={66} y={20} width={8} height={18} fill={k.S} />
    </>
  ),
  castle: (k) => (
    <>
      <rect x={14} y={30} width={18} height={62} fill={k.M} />
      <rect x={68} y={30} width={18} height={62} fill={k.M} />
      <rect x={30} y={46} width={40} height={46} fill={k.M} />
      <path d="M12 30 h4 v-7 h5 v7 h4 v-7 h5 v7 h2 v-5 h-20z M66 30 h4 v-7 h5 v7 h4 v-7 h5 v7 h2 v-5 h-20z" fill={k.S} />
      <path d="M30 46 h5 v-6 h6 v6 h6 v-6 h6 v6 h5 v-6 h6 v8 h-34z" fill={k.S} />
      <path d="M42 92 V70 Q50 58 58 70 V92 Z" fill={k.bg} />
      <rect x={20} y={44} width={6} height={10} rx={3} fill={k.bg} />
      <rect x={74} y={44} width={6} height={10} rx={3} fill={k.bg} />
    </>
  ),
  book: (k) => (
    <>
      <path d="M8 26 Q30 18 50 28 V84 Q30 74 8 82 Z" fill={k.M} />
      <path d="M92 26 Q70 18 50 28 V84 Q70 74 92 82 Z" fill={k.S} />
      <g stroke={k.bg} strokeWidth={2} opacity={0.45} strokeLinecap="round">
        <path d="M16 40 Q30 36 42 42 M16 52 Q30 48 42 54 M16 64 Q30 60 42 66" fill="none" />
        <path d="M58 42 Q70 36 84 40 M58 54 Q70 48 84 52 M58 66 Q70 60 84 64" fill="none" />
      </g>
    </>
  ),
  flame: (k) => (
    <>
      <path d="M50 6 C62 26 80 38 76 62 C74 80 62 94 50 94 C38 94 26 80 26 62 C26 46 40 38 42 22 C46 30 48 18 50 6 Z" fill={k.M} />
      <path d="M50 48 C58 58 64 68 60 78 C58 84 54 88 50 88 C46 88 42 84 42 78 C42 66 50 60 50 48 Z" fill={k.S} />
    </>
  ),
  gear: (k) => (
    <>
      <g fill={k.M}>
        {Array.from({ length: 8 }, (_, i) => (
          <rect key={i} x={43} y={4} width={14} height={20} rx={3} transform={`rotate(${i * 45} 50 50)`} />
        ))}
        <circle cx={50} cy={50} r={34} />
      </g>
      <circle cx={50} cy={50} r={14} fill={k.bg} />
      <circle cx={50} cy={50} r={26} fill="none" stroke={k.S} strokeWidth={2.5} opacity={0.5} />
    </>
  ),
  key: (k) => (
    <>
      <circle cx={28} cy={50} r={20} fill="none" stroke={k.M} strokeWidth={10} />
      <rect x={46} y={45} width={46} height={10} rx={3} fill={k.M} />
      <rect x={74} y={55} width={8} height={14} fill={k.M} />
      <rect x={86} y={55} width={7} height={10} fill={k.M} />
    </>
  ),
  lock: (k) => (
    <>
      <path d="M30 46 V34 A20 20 0 0 1 70 34 V46" fill="none" stroke={k.S} strokeWidth={9} />
      <rect x={18} y={44} width={64} height={46} rx={8} fill={k.M} />
      <circle cx={50} cy={64} r={7} fill={k.bg} />
      <rect x={47} y={66} width={6} height={14} rx={2} fill={k.bg} />
    </>
  ),
  bulb: (k) => (
    <>
      <g stroke={k.S} strokeWidth={4} strokeLinecap="round">
        <line x1={50} y1={4} x2={50} y2={12} />
        <line x1={14} y1={22} x2={20} y2={27} />
        <line x1={86} y1={22} x2={80} y2={27} />
        <line x1={6} y1={50} x2={14} y2={50} />
        <line x1={94} y1={50} x2={86} y2={50} />
      </g>
      <path d="M50 14 A28 28 0 0 1 64 66 V74 H36 V66 A28 28 0 0 1 50 14 Z" fill={k.M} />
      <rect x={38} y={78} width={24} height={6} rx={3} fill={k.S} />
      <rect x={42} y={86} width={16} height={6} rx={3} fill={k.S} />
      <path d="M42 62 L46 40 L50 52 L54 40 L58 62" fill="none" stroke={k.bg} strokeWidth={2.5} strokeLinejoin="round" opacity={0.55} />
    </>
  ),
  heart: (k) => <path d="M50 88 C10 60 8 32 28 20 C40 14 50 22 50 32 C50 22 60 14 72 20 C92 32 90 60 50 88 Z" fill={k.M} />,
  rocket: (k) => (
    <>
      <path d="M50 6 C70 24 72 52 66 70 H34 C28 52 30 24 50 6 Z" fill={k.t} />
      <path d="M34 54 L18 76 L34 70 Z M66 54 L82 76 L66 70 Z" fill={k.M} />
      <circle cx={50} cy={38} r={9} fill={k.bg} />
      <circle cx={50} cy={38} r={5.5} fill={k.S} />
      <path d="M40 74 H60 L50 96 Z" fill={k.S} />
      <path d="M44 74 H56 L50 88 Z" fill={k.M} />
    </>
  ),
  drop: (k) => (
    <>
      <path d="M50 6 C50 6 22 42 22 62 A28 28 0 0 0 78 62 C78 42 50 6 50 6 Z" fill={k.M} />
      <path d="M36 62 A14 14 0 0 0 48 76" fill="none" stroke={k.t} strokeWidth={4} strokeLinecap="round" opacity={0.7} />
    </>
  ),
  leaf: (k) => (
    <>
      <path d="M14 86 C10 44 44 12 88 14 C92 56 62 90 14 86 Z" fill={k.M} />
      <path d="M14 86 C34 62 54 42 78 24" fill="none" stroke={k.S} strokeWidth={3.5} strokeLinecap="round" />
    </>
  ),
  shield: (k) => (
    <>
      <path d="M50 6 L86 20 V50 C86 74 68 88 50 96 C32 88 14 74 14 50 V20 Z" fill={k.M} />
      <path d="M50 14 L78 25 V50 C78 68 64 80 50 87 Z" fill={k.S} opacity={0.3} />
      <path d="M34 50 L46 62 L68 38" fill="none" stroke={k.t} strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  bell: (k) => (
    <>
      <path d="M50 10 C32 10 24 26 24 46 C24 62 16 68 12 76 H88 C84 68 76 62 76 46 C76 26 68 10 50 10 Z" fill={k.M} />
      <circle cx={50} cy={8} r={5} fill={k.S} />
      <path d="M40 80 A10 10 0 0 0 60 80 Z" fill={k.S} />
    </>
  ),
  mail: (k) => (
    <>
      <rect x={8} y={22} width={84} height={58} rx={7} fill={k.M} />
      <path d="M8 28 L50 58 L92 28" fill="none" stroke={k.bg} strokeWidth={4} strokeLinejoin="round" strokeLinecap="round" opacity={0.7} />
      <path d="M8 76 L38 50 M92 76 L62 50" stroke={k.S} strokeWidth={3} strokeLinecap="round" opacity={0.7} />
    </>
  ),
  magnifier: (k) => (
    <>
      <circle cx={42} cy={42} r={27} fill={k.t} fillOpacity={0.12} stroke={k.M} strokeWidth={9} />
      <path d="M62 62 L90 90" stroke={k.S} strokeWidth={13} strokeLinecap="round" />
      <path d="M28 34 A16 16 0 0 1 40 26" fill="none" stroke={k.t} strokeWidth={4} strokeLinecap="round" opacity={0.7} />
    </>
  ),
  flag: (k) => (
    <>
      <rect x={20} y={6} width={6} height={90} rx={3} fill={k.S} />
      <path d="M26 12 Q44 2 58 12 T90 12 V52 Q74 62 58 52 T26 52 Z" fill={k.M} />
    </>
  ),
  person: (k) => (
    <>
      <circle cx={50} cy={26} r={16} fill={k.M} />
      <path d="M18 94 C18 64 30 52 50 52 C70 52 82 64 82 94 Z" fill={k.M} />
      <path d="M38 52 L50 66 L62 52" fill="none" stroke={k.bg} strokeWidth={3} opacity={0.4} strokeLinejoin="round" />
    </>
  ),
  island: (k) => (
    <>
      <path d="M4 70 Q50 48 96 70 Q50 100 4 70 Z" fill={k.S} />
      <path d="M10 72 Q50 56 90 72 Q50 94 10 72 Z" fill={k.M} />
      <path d="M52 64 Q50 40 56 20" stroke={k.S} strokeWidth={5} fill="none" strokeLinecap="round" />
      <path d="M56 22 Q44 14 34 22 Q46 18 56 22 Z M56 22 Q68 12 80 22 Q66 18 56 22 Z M56 22 Q50 8 40 6 Q50 12 56 22 Z" fill={k.M} stroke={k.M} strokeWidth={3} strokeLinejoin="round" />
    </>
  ),
  lighthouse: (k, id) => (
    <>
      <defs>
        <linearGradient id={`${id}-l`} x1="0" x2="1">
          <stop offset="0" stopColor={k.t} stopOpacity={0.8} />
          <stop offset="1" stopColor={k.t} stopOpacity={0} />
        </linearGradient>
      </defs>
      <path d="M54 22 L100 8 V40 Z" fill={`url(#${id}-l)`} />
      <path d="M38 94 L43 36 H57 L62 94 Z" fill={k.t} />
      <path d="M40 78 L41.5 62 H58.5 L60 78 Z M43 52 L44 42 H56 L57 52 Z" fill={k.M} />
      <rect x={40} y={24} width={20} height={14} rx={2} fill={k.S} />
      <rect x={44} y={26} width={12} height={10} fill={k.t} />
      <path d="M38 24 L50 10 L62 24 Z" fill={k.M} />
      <rect x={30} y={92} width={40} height={6} rx={2} fill={k.S} />
    </>
  ),
  ghost: (k) => (
    <>
      <path d="M18 92 V46 A32 32 0 0 1 82 46 V92 L70 82 L58 92 L50 82 L42 92 L30 82 Z" fill={k.t} />
      <ellipse cx={39} cy={46} rx={5} ry={7} fill={k.bg} />
      <ellipse cx={61} cy={46} rx={5} ry={7} fill={k.bg} />
      <ellipse cx={50} cy={64} rx={5} ry={4} fill={k.bg} opacity={0.7} />
    </>
  ),
  cube: (k) => (
    <>
      <path d="M50 8 L88 28 V72 L50 92 L12 72 V28 Z" fill={k.M} />
      <path d="M50 8 L88 28 L50 48 L12 28 Z" fill={k.t} opacity={0.35} />
      <path d="M50 48 V92 L12 72 V28 Z" fill={k.S} opacity={0.35} />
    </>
  ),
  pin: (k) => (
    <>
      <path d="M50 94 C50 94 20 60 20 38 A30 30 0 0 1 80 38 C80 60 50 94 50 94 Z" fill={k.M} />
      <circle cx={50} cy={38} r={12} fill={k.bg} />
    </>
  ),
};

type Enter = "pop" | "rise" | "drop" | "fade";

/**
 * A flat illustrated prop by name, centred on (x, y), `size` px square. Names: see the list in the API text. It is drawn from the film's palette
 * (`tone` is the main colour, `alt` the second one). `enter` is how it arrives (pop, rise, drop, fade) at `at` seconds. It can travel to `to`
 * (starting at `moveAt`, taking `moveOver` seconds, lifted by `arc` px in the middle), keep floating (`bob` px), sway (`sway` degrees) or spin
 * (`spin` degrees a second), face the other way (`flip`) and be tilted (`tilt` degrees).
 */
export const Prop: React.FC<{
  name: string;
  x: number;
  y: number;
  size?: number;
  tone?: Tone;
  alt?: Tone;
  at?: number;
  over?: number;
  enter?: Enter;
  to?: Pt;
  moveAt?: number;
  moveOver?: number;
  arc?: number;
  bob?: number;
  sway?: number;
  spin?: number;
  flip?: boolean;
  tilt?: number;
  opacity?: number;
}> = ({ name, x, y, size = 220, tone = "accent", alt = "alt", at = 0, over = 0.7, enter = "pop", to, moveAt = 0, moveOver = 3, arc = 0, bob = 0, sway = 0, spin = 0, flip = false, tilt = 0, opacity = 1 }) => {
  needNumbers("Prop", { x, y });
  const frame = useSceneFrame();
  const { fps } = useVideoConfig();
  const tone_ = useTone();
  const c = useColors();
  const id = React.useId().replace(/[^a-zA-Z0-9]/g, "");
  const t = useProgress(at, over, enter === "pop" ? "back" : "out");
  const mv = useProgress(moveAt, moveOver, "inout");
  const sec = frame / fps;
  const draw = PROPS[name] ?? PROPS.cube;
  const k: Pal = { M: tone_(tone), S: tone_(alt), t: c.text, bg: c.ink, p: c.panel, m: c.muted };
  const px = to ? x + (to[0] - x) * mv : x;
  const py = (to ? y + (to[1] - y) * mv : y) - arc * 4 * mv * (1 - mv) + (bob ? Math.sin(sec * 2.1) * bob : 0);
  const scale = enter === "pop" ? 0.55 + 0.45 * t : 1;
  const dy = enter === "rise" ? (1 - t) * 60 : enter === "drop" ? -(1 - t) * 90 : 0;
  const rot = tilt + (sway ? Math.sin(sec * 1.5) * sway : 0) + spin * sec;
  const look = useMaterialLook(px - size / 2, py - size / 2 + dy, size, `p${id}`);
  return (
    <div
      data-kit-block="prop"
      style={{ position: "absolute", left: px - size / 2, top: py - size / 2 + dy, width: size, height: size, opacity: Math.min(1, t * 2.5) * opacity, transform: `rotate(${R(rot)}deg) scale(${R(scale * (flip ? -1 : 1))}, ${R(scale)})`, transformOrigin: "50% 50%", ...look.style }}
    >
      {look.defs}
      <svg width={size} height={size} viewBox="0 0 100 100" style={{ overflow: "visible" }} aria-hidden="true">
        {draw(k, `p${id}`)}
      </svg>
    </div>
  );
};

// ---- Backdrops --------------------------------------------------------------------------------------------------------------------------------------
type BackdropKind = (typeof BACKDROP_KINDS)[number];

/**
 * A backdrop that fills the whole stage and sets the place: paper (grain and a faint stain), blueprint (grid), halftone (dots), sky, night
 * (twinkling stars), water (moving waves), sunburst (turning rays), mist (drifting colour), stripes (moving diagonals), dusk (a warm gradient).
 * Use it as the FIRST child of `<Stage background="none">`. It takes its colours from the film's look.
 */
export const Backdrop: React.FC<{ kind?: BackdropKind; seed?: number }> = ({ kind = "paper", seed = 3 }) => {
  const frame = useSceneFrame();
  const { fps } = useVideoConfig();
  const c = useColors();
  const sec = frame / fps;
  const id = React.useId().replace(/[^a-zA-Z0-9]/g, "");
  const full = { position: "absolute" as const, left: 0, top: 0, width: STAGE_W, height: STAGE_H };
  if (kind === "paper")
    return (
      <div style={{ ...full, background: `radial-gradient(ellipse at 30% 20%, ${alpha(c.text, 0.05)}, transparent 60%), radial-gradient(ellipse at 80% 90%, ${alpha(c.flame, 0.06)}, transparent 55%), ${c.ink}` }}>
        <svg width={STAGE_W} height={STAGE_H} style={{ position: "absolute", inset: 0, opacity: 0.5, mixBlendMode: "overlay" }} aria-hidden="true">
          <filter id={`${id}-n`} x="0" y="0" width="100%" height="100%">
            <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed={seed} />
            <feColorMatrix values="0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0.9 -0.2" />
          </filter>
          <rect width={STAGE_W} height={STAGE_H} filter={`url(#${id}-n)`} />
        </svg>
      </div>
    );
  if (kind === "blueprint")
    return (
      <div style={{ ...full, background: c.ink }}>
        <svg width={STAGE_W} height={STAGE_H} aria-hidden="true">
          <defs>
            <pattern id={`${id}-s`} width={40} height={40} patternUnits="userSpaceOnUse">
              <path d="M40 0 H0 V40" fill="none" stroke={c.line} strokeWidth={1} opacity={0.5} />
            </pattern>
            <pattern id={`${id}-l`} width={200} height={200} patternUnits="userSpaceOnUse">
              <path d="M200 0 H0 V200" fill="none" stroke={c.line} strokeWidth={2} />
            </pattern>
          </defs>
          <rect width={STAGE_W} height={STAGE_H} fill={`url(#${id}-s)`} />
          <rect width={STAGE_W} height={STAGE_H} fill={`url(#${id}-l)`} />
        </svg>
      </div>
    );
  if (kind === "halftone")
    return (
      <div style={{ ...full, background: c.ink }}>
        <svg width={STAGE_W} height={STAGE_H} aria-hidden="true">
          {Array.from({ length: 24 * 14 }, (_, i) => {
            const col = i % 24;
            const row = Math.floor(i / 24);
            const gx = 40 + col * 80;
            const gy = 40 + row * 80;
            const d = Math.hypot(gx - 1500, gy - 200) / 1700;
            const r = Math.max(0, 22 * (1 - d) * (0.9 + 0.1 * Math.sin(sec * 0.8 + col * 0.3)));
            return r > 1 ? <circle key={i} cx={gx} cy={gy} r={R(r)} fill={c.flame} opacity={0.22} /> : null;
          })}
        </svg>
      </div>
    );
  if (kind === "sky")
    return (
      <div style={{ ...full, background: `linear-gradient(180deg, ${c.panel} 0%, ${alpha(c.flame, 0.22)} 62%, ${alpha(c.ember, 0.3)} 100%), ${c.ink}` }}>
        <div style={{ position: "absolute", left: 1320 + Math.sin(sec * 0.2) * 20, top: 160, width: 260, height: 260, borderRadius: "50%", background: `radial-gradient(circle, ${alpha(c.text, 0.55)}, ${alpha(c.flame, 0.2)} 45%, transparent 70%)` }} />
      </div>
    );
  if (kind === "night") {
    const rand = seeded(seed * 17);
    const stars = Array.from({ length: 90 }, () => ({ x: rand() * STAGE_W, y: rand() * STAGE_H * 0.85, r: 1 + rand() * 2.6, p: rand() * 6.28 }));
    return (
      <div style={{ ...full, background: `linear-gradient(180deg, ${c.ink} 0%, ${c.panel} 100%)` }}>
        <svg width={STAGE_W} height={STAGE_H} aria-hidden="true">
          {stars.map((s, i) => (
            <circle key={i} cx={R(s.x)} cy={R(s.y)} r={R(s.r)} fill={c.text} opacity={R(0.25 + 0.55 * (0.5 + 0.5 * Math.sin(sec * 1.3 + s.p)))} />
          ))}
        </svg>
      </div>
    );
  }
  if (kind === "water")
    return (
      <div style={{ ...full, background: `linear-gradient(180deg, ${c.ink} 0%, ${c.panel} 55%, ${alpha(c.flame, 0.25)} 100%)` }}>
        <svg width={STAGE_W} height={STAGE_H} aria-hidden="true">
          {Array.from({ length: 6 }, (_, i) => {
            const y0 = 560 + i * 90;
            const amp = 10 + i * 4;
            const phase = sec * (0.5 + i * 0.12) + i;
            let d = `M0 ${y0}`;
            for (let x = 0; x <= STAGE_W; x += 40) d += ` L${x} ${R(y0 + Math.sin(x / 150 + phase) * amp)}`;
            return <path key={i} d={d} fill="none" stroke={i % 2 ? c.ember : c.flame} strokeWidth={2 + i * 0.6} opacity={0.18 + i * 0.05} />;
          })}
        </svg>
      </div>
    );
  if (kind === "sunburst")
    return (
      <div style={{ ...full, background: c.ink, overflow: "hidden" }}>
        <div style={{ position: "absolute", left: STAGE_W / 2 - 1800, top: STAGE_H / 2 - 1800, width: 3600, height: 3600, borderRadius: "50%", background: `repeating-conic-gradient(from ${R(sec * 4)}deg, ${alpha(c.flame, 0.16)} 0deg 7deg, transparent 7deg 22deg)` }} />
        <div style={{ ...full, background: `radial-gradient(circle at 50% 50%, ${alpha(c.ink, 0)} 0%, ${alpha(c.ink, 0.8)} 78%)` }} />
      </div>
    );
  if (kind === "mist")
    return (
      <div style={{ ...full, background: c.ink, overflow: "hidden" }}>
        {[0, 1, 2].map((i) => (
          <div key={i} style={{ position: "absolute", left: R(300 + i * 520 + Math.sin(sec * 0.25 + i * 2) * 140), top: R(180 + (i % 2) * 380 + Math.cos(sec * 0.2 + i) * 90), width: 900, height: 700, marginLeft: -450, marginTop: -350, borderRadius: "50%", background: `radial-gradient(ellipse, ${alpha(i % 2 ? c.ember : c.flame, 0.2)}, transparent 70%)`, filter: "blur(40px)" }} />
        ))}
      </div>
    );
  if (kind === "stripes")
    return (
      <div style={{ ...full, background: `repeating-linear-gradient(135deg, ${c.ink} 0px, ${c.ink} 60px, ${alpha(c.flame, 0.12)} 60px, ${alpha(c.flame, 0.12)} 120px)`, backgroundPosition: `${R(sec * 24)}px 0` }} />
    );
  return <div style={{ ...full, background: `linear-gradient(180deg, ${c.ink} 0%, ${alpha(c.ember, 0.45)} 70%, ${alpha(c.flame, 0.55)} 100%)` }} />;
};

// ---- Materials --------------------------------------------------------------------------------------------------------------------------------------
type MaterialKind = (typeof MATERIAL_KINDS)[number];

// Speed matters here: a film is drawn frame by frame, and an SVG filter that makes its own noise (feTurbulence) over the whole picture costs one to
// three seconds a frame. So the noise is made ONCE as a small picture (a few random cells, smoothed by the browser) and the filters only move pixels
// by it; the glows and paper edges are CSS drop-shadows, which the browser draws quickly.
const noiseCache = new Map<string, string>();
function noiseUrl(seed: number, cols: number, rows: number, kind: "smooth" | "speckle"): string {
  const key = `${kind}-${seed}-${cols}x${rows}`;
  const hit = noiseCache.get(key);
  if (hit) return hit;
  const rand = seeded(seed * 977 + 13);
  const small = document.createElement("canvas");
  small.width = cols;
  small.height = rows;
  const sctx = small.getContext("2d");
  if (!sctx) return "";
  const img = sctx.createImageData(cols, rows);
  for (let i = 0; i < cols * rows; i += 1) {
    if (kind === "smooth") {
      img.data[i * 4] = Math.floor(rand() * 256);
      img.data[i * 4 + 1] = Math.floor(rand() * 256);
      img.data[i * 4 + 2] = 128;
      img.data[i * 4 + 3] = 255;
    } else {
      img.data[i * 4 + 3] = rand() > 0.16 ? 255 : 0;
    }
  }
  sctx.putImageData(img, 0, 0);
  let url = "";
  if (kind === "smooth") {
    const big = document.createElement("canvas");
    big.width = 480;
    big.height = 270;
    const bctx = big.getContext("2d");
    if (bctx) {
      bctx.imageSmoothingEnabled = true;
      bctx.imageSmoothingQuality = "high";
      bctx.drawImage(small, 0, 0, 480, 270);
      url = big.toDataURL("image/png");
    }
  } else url = small.toDataURL("image/png");
  noiseCache.set(key, url);
  return url;
}

type MaterialSetting = { kind: MaterialKind; strength: number } | null;
const MaterialContext = React.createContext<MaterialSetting>(null);

/**
 * What the props inside are drawn in: boil (a pencil outline that trembles on threes, like hand-drawn frames), wobble (a steady hand-drawn
 * tremor), ink (soft, bled edges), grain (printed paper grain), cutout (a paper edge and a short shadow, like cut paper layers), neon (a glow
 * in the film's accent colour) or riso (a second ink plate printed slightly off). `strength` 0.3 to 1.5. It applies to every Prop inside it
 * (each prop is treated on its own small area, which keeps the film quick to draw), not to text, lines or shapes.
 */
export const Material: React.FC<{ kind?: MaterialKind; strength?: number; children?: React.ReactNode }> = ({ kind = "wobble", strength = 1, children }) => {
  const value = React.useMemo(() => ({ kind, strength: Math.max(0.2, Math.min(2, strength)) }), [kind, strength]);
  return <MaterialContext.Provider value={value}>{children}</MaterialContext.Provider>;
};

/** The look of one prop in a material: CSS for its box, and the SVG filter it needs, if any. Only the prop's own small box is filtered. */
function useMaterialLook(left: number, top: number, size: number, id: string): { style: React.CSSProperties; defs: React.ReactNode } {
  const material = React.useContext(MaterialContext);
  const frame = useSceneFrame();
  const c = useColors();
  if (!material) return { style: {}, defs: null };
  const { kind, strength: s } = material;
  if (kind === "boil" || kind === "wobble" || kind === "ink") {
    const seed = kind === "boil" ? 1 + (Math.floor(frame / 3) % 4) : kind === "ink" ? 4 : 2;
    const url = noiseUrl(seed, kind === "boil" ? 48 : 36, kind === "boil" ? 27 : 20, "smooth");
    const scale = R((kind === "boil" ? 14 : kind === "ink" ? 10 : 12) * s);
    const pad = Math.ceil(scale);
    const defs = (
      <svg width={0} height={0} style={{ position: "absolute" }} aria-hidden="true">
        <defs>
          <filter id={`${id}-m`} filterUnits="userSpaceOnUse" x={-pad} y={-pad} width={size + 2 * pad} height={size + 2 * pad} colorInterpolationFilters="sRGB">
            <feImage href={url} x={-left} y={-top} width={STAGE_W} height={STAGE_H} preserveAspectRatio="none" result="n" />
            <feDisplacementMap in="SourceGraphic" in2="n" scale={scale} xChannelSelector="R" yChannelSelector="G" result="d" />
            {kind === "ink" ? (
              <>
                <feGaussianBlur in="d" stdDeviation={R(1.2 * s)} result="b" />
                <feColorMatrix in="b" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 9 -3.2" />
              </>
            ) : null}
          </filter>
        </defs>
      </svg>
    );
    return { style: { filter: `url(#${id}-m)` }, defs };
  }
  if (kind === "grain") {
    const url = noiseUrl(5, 160, 160, "speckle");
    return { style: { WebkitMaskImage: `url(${url})`, maskImage: `url(${url})`, WebkitMaskSize: "100% 100%", maskSize: "100% 100%" }, defs: null };
  }
  const filter =
    kind === "cutout"
      ? `drop-shadow(${R(2.5 * s)}px ${R(2.5 * s)}px 0 ${c.text}) drop-shadow(${R(-2.5 * s)}px ${R(-2.5 * s)}px 0 ${c.text}) drop-shadow(${R(8 * s)}px ${R(14 * s)}px ${R(8 * s)}px rgba(0,0,0,0.5))`
      : kind === "neon"
        ? `drop-shadow(0 0 ${R(6 * s)}px ${c.flame}) drop-shadow(0 0 ${R(16 * s)}px ${c.flame})`
        : `drop-shadow(${R(7 * s)}px ${R(5 * s)}px 0 ${alpha(c.ember, 0.85)})`;
  return { style: { filter }, defs: null };
}
// ---- Drawing strokes --------------------------------------------------------------------------------------------------------------------------------
/**
 * A line that draws itself: an SVG path `d` in stage pixels, stroked on between `at` and `at + over` seconds. `fill` (a tone) fades in under it
 * once it is drawn. Use it for a coastline, a route across the picture, a signature underline, a ring around the thing being talked about.
 */
export const Draw: React.FC<{ d: string; at?: number; over?: number; tone?: Tone; width?: number; fill?: Tone; dash?: boolean; glow?: boolean }> = ({ d, at = 0, over = 1.6, tone = "accent", width = 6, fill, dash = false, glow = false }) => {
  const tone_ = useTone();
  const t = useProgress(at, over, "inout");
  const done = useProgress(at + over, 0.6, "out");
  const color = tone_(tone);
  return (
    <svg width={STAGE_W} height={STAGE_H} viewBox={`0 0 ${STAGE_W} ${STAGE_H}`} style={{ position: "absolute", left: 0, top: 0, overflow: "visible" }} aria-hidden="true">
      {fill ? <path d={d} fill={tone_(fill)} opacity={0.35 * done} stroke="none" /> : null}
      <path d={d} pathLength={1000} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={dash && t >= 1 ? "26 22" : 1000} strokeDashoffset={dash && t >= 1 ? 0 : 1000 * (1 - t)} style={glow ? { filter: `drop-shadow(0 0 10px ${color})` } : undefined} />
    </svg>
  );
};

export { PROP_NAMES, BACKDROP_KINDS, MATERIAL_KINDS };
