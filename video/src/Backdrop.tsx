import React from "react";
import { AbsoluteFill } from "remotion";
import type { TourFx } from "./types";
import { COLORS, alpha } from "./theme";
import { useColors } from "./palette";

// A moving background behind every scene. Each is a pure function of the frame, so it is the same in the Player and in the render, and
// it runs on across scene changes (it is drawn once under the whole video, not once per scene).
type Props = { kind: NonNullable<TourFx["backdrop"]>; frame: number; fps: number; width: number; height: number };

const wave = (t: number, speed: number, phase: number) => Math.sin(t * speed + phase);
// A small repeatable random number generator, so stars and dots are in the same places on every frame and every render.
const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

function Aurora({ t }: { t: number }) {
  const c = useColors();
  // Three large soft clouds drifting on slow, different paths.
  const clouds = [
    { color: c.ember, x: 28 + 14 * wave(t, 0.21, 0), y: 30 + 12 * wave(t, 0.17, 1), size: 62, alpha: 0.2 },
    { color: c.flame, x: 72 + 12 * wave(t, 0.16, 2), y: 68 + 14 * wave(t, 0.23, 4), size: 55, alpha: 0.16 },
    { color: "#6a5cff", x: 55 + 16 * wave(t, 0.13, 5), y: 40 + 18 * wave(t, 0.19, 3), size: 48, alpha: 0.12 },
  ];
  return (
    <AbsoluteFill style={{ background: COLORS.ink }}>
      {clouds.map((cloud, i) => (
        <AbsoluteFill key={i} style={{ background: `radial-gradient(${cloud.size}% ${cloud.size * 0.8}% at ${cloud.x}% ${cloud.y}%, ${alpha(cloud.color, cloud.alpha)}, transparent 70%)` }} />
      ))}
    </AbsoluteFill>
  );
}

function Grid({ t, width, height }: { t: number; width: number; height: number }) {
  const c = useColors();
  const cell = 96;
  const shift = (t * 14) % cell;
  const lines: React.ReactNode[] = [];
  for (let x = -cell; x <= width + cell; x += cell) lines.push(<line key={`v${x}`} x1={x + shift} y1={0} x2={x + shift} y2={height} />);
  for (let y = -cell; y <= height + cell; y += cell) lines.push(<line key={`h${y}`} x1={0} y1={y + shift} x2={width} y2={y + shift} />);
  return (
    <AbsoluteFill style={{ background: COLORS.ink }}>
      <svg width={width} height={height} style={{ position: "absolute", inset: 0 }}>
        <defs>
          <radialGradient id="grid-fade" cx="50%" cy="45%" r="65%">
            <stop offset="0%" stopColor="#fff" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
          <mask id="grid-mask">
            <rect width={width} height={height} fill="url(#grid-fade)" />
          </mask>
        </defs>
        <g stroke={c.flame} strokeOpacity="0.16" strokeWidth="1.2" mask="url(#grid-mask)">
          {lines}
        </g>
      </svg>
      <AbsoluteFill style={{ background: `radial-gradient(50% 45% at 50% 40%, ${alpha(c.ember, 0.11)}, transparent 70%)` }} />
    </AbsoluteFill>
  );
}

// A quiet backdrop with depth: a far grid and a near grid drifting at different speeds, and two large glows that wander slowly. Plain
// shapes only (no blur filter), so it costs almost nothing to draw: the exporter does not count it as a heavy effect.
function Depth({ t, width, height }: { t: number; width: number; height: number }) {
  const c = useColors();
  const grid = (cell: number, speed: number, opacity: number, key: string) => {
    const shift = (t * speed) % cell;
    const lines: React.ReactNode[] = [];
    for (let x = -cell; x <= width + cell; x += cell) lines.push(<line key={`${key}v${x}`} x1={x + shift} y1={0} x2={x + shift} y2={height} />);
    for (let y = -cell; y <= height + cell; y += cell) lines.push(<line key={`${key}h${y}`} x1={0} y1={y + shift * 0.6} x2={width} y2={y + shift * 0.6} />);
    return <g stroke={c.flame} strokeOpacity={opacity} strokeWidth={key === "far" ? 1 : 1.6}>{lines}</g>;
  };
  const a = { x: width * (0.28 + 0.06 * Math.sin(t * 0.21)), y: height * (0.34 + 0.05 * Math.cos(t * 0.17)) };
  const b = { x: width * (0.74 + 0.05 * Math.cos(t * 0.19)), y: height * (0.66 + 0.06 * Math.sin(t * 0.23)) };
  return (
    <AbsoluteFill style={{ background: COLORS.ink }}>
      <AbsoluteFill style={{ background: `radial-gradient(${width * 0.42}px ${height * 0.5}px at ${a.x}px ${a.y}px, ${alpha(c.ember, 0.2)}, transparent 70%)` }} />
      <AbsoluteFill style={{ background: `radial-gradient(${width * 0.36}px ${height * 0.46}px at ${b.x}px ${b.y}px, ${alpha(c.flame, 0.13)}, transparent 70%)` }} />
      <svg width={width} height={height} style={{ position: "absolute", inset: 0 }}>
        <defs>
          <radialGradient id="depth-fade" cx="50%" cy="48%" r="70%">
            <stop offset="0%" stopColor="#fff" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#fff" stopOpacity="0.1" />
          </radialGradient>
          <mask id="depth-mask">
            <rect width={width} height={height} fill="url(#depth-fade)" />
          </mask>
        </defs>
        <g mask="url(#depth-mask)">
          {grid(64, 5, 0.07, "far")}
          {grid(192, 12, 0.14, "near")}
        </g>
      </svg>
    </AbsoluteFill>
  );
}

function Particles({ t, width, height }: { t: number; width: number; height: number }) {
  const c = useColors();
  const rand = seeded(7);
  const dots = Array.from({ length: 46 }, () => ({ x: rand(), y: rand(), r: 1.5 + rand() * 3.5, speed: 6 + rand() * 16, phase: rand() * 6.28, hue: rand() }));
  return (
    <AbsoluteFill style={{ background: COLORS.ink }}>
      <AbsoluteFill style={{ background: `radial-gradient(60% 55% at 50% 40%, ${alpha(c.ember, 0.1)}, transparent 70%)` }} />
      <svg width={width} height={height} style={{ position: "absolute", inset: 0 }}>
        {dots.map((d, i) => {
          const y = (((d.y * height - t * d.speed) % height) + height) % height;
          const x = d.x * width + Math.sin(t * 0.6 + d.phase) * 24;
          const twinkle = 0.35 + 0.35 * Math.sin(t * 1.4 + d.phase);
          return <circle key={i} cx={x} cy={y} r={d.r} fill={d.hue > 0.5 ? c.flame : c.ember} opacity={twinkle} />;
        })}
      </svg>
    </AbsoluteFill>
  );
}

// ---- The night sea -------------------------------------------------------------------------------------------------------------------
// Stars, a moon rising over a still, cold sea, islands at the horizon, a ghost ship sailing across with a lantern whose beam sweeps the
// water, layered waves and drifting mist, and wisps rising off the water. The accent colour is the lantern and the wisps.

/** A path along the top of a wave band: the band fills from the curve down to the bottom of the picture. */
function wavePath(width: number, height: number, base: number, amplitude: number, length: number, t: number, speed: number, phase: number) {
  const step = 32;
  let d = `M 0 ${height} L 0 ${base}`;
  for (let x = 0; x <= width + step; x += step) {
    const y = base + amplitude * Math.sin((x / length) * 6.283 + t * speed + phase) + amplitude * 0.45 * Math.sin((x / (length * 0.47)) * 6.283 - t * speed * 1.3 + phase * 2);
    d += ` L ${x} ${y.toFixed(1)}`;
  }
  return `${d} L ${width} ${height} Z`;
}

const ISLAND_LEFT = "M -40 0 L 60 -34 L 130 -22 L 210 -78 L 290 -40 L 360 -58 L 450 0 Z";
const ISLAND_RIGHT = "M 0 0 L 70 -52 L 130 -30 L 200 -112 L 270 -64 L 340 -96 L 420 -40 L 500 0 Z";

function Sea({ t, width, height }: { t: number; width: number; height: number }) {
  const c = useColors();
  const horizon = height * 0.6;
  const rand = seeded(23);
  const stars = Array.from({ length: 120 }, () => ({ x: rand() * width, y: rand() * horizon * 0.92, r: 0.6 + rand() * 1.9, phase: rand() * 6.28, speed: 0.6 + rand() * 1.6 }));
  const wisps = Array.from({ length: 22 }, () => ({ x: rand() * width, y: horizon + rand() * (height - horizon), r: 2 + rand() * 4, speed: 9 + rand() * 18, phase: rand() * 6.28 }));
  // The moon rises slowly over the whole video and its halo breathes.
  const moonX = width * 0.76;
  const moonY = height * (0.27 - 0.025 * Math.min(t / 20, 1));
  const moonR = height * 0.095;
  const halo = 0.85 + 0.15 * Math.sin(t * 0.7);
  // The ghost ship crosses the sea in about a minute and bobs on the waves.
  const shipX = ((t * 0.016 + 0.1) % 1.3) * (width * 1.3) - width * 0.15;
  const shipY = horizon + height * 0.07 + Math.sin(t * 1.1) * 7;
  const tilt = Math.sin(t * 1.1 + 0.6) * 2.2;
  const shipScale = height / 1080;
  const beamAngle = -Math.PI / 2 + Math.sin(t * 0.45) * 0.62; // sweeps slowly left and right of straight up... then down onto the water
  const beamLen = width * 1.1;
  const lanternX = shipX + 6 * shipScale;
  const lanternY = shipY - 112 * shipScale;
  const beamDown = Math.PI / 2 + Math.sin(t * 0.45) * 0.55; // a second, lower beam raking the water
  const cone = (angle: number, spread: number) => {
    const a1 = angle - spread;
    const a2 = angle + spread;
    return `${lanternX},${lanternY} ${lanternX + Math.cos(a1) * beamLen},${lanternY + Math.sin(a1) * beamLen} ${lanternX + Math.cos(a2) * beamLen},${lanternY + Math.sin(a2) * beamLen}`;
  };
  return (
    <AbsoluteFill style={{ background: "#030711" }}>
      <svg width={width} height={height} style={{ position: "absolute", inset: 0 }}>
        <defs>
          <linearGradient id="sea-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#02050c" />
            <stop offset="55%" stopColor="#071b2b" />
            <stop offset="100%" stopColor="#103a46" />
          </linearGradient>
          <radialGradient id="sea-moon" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#fff7dc" />
            <stop offset="70%" stopColor="#f3e3b0" />
            <stop offset="100%" stopColor="#e6cf93" />
          </radialGradient>
          <radialGradient id="sea-halo" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#fff2c4" stopOpacity="0.5" />
            <stop offset="100%" stopColor="#fff2c4" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="sea-beam" gradientUnits="userSpaceOnUse" x1={lanternX} y1={lanternY} x2={lanternX + Math.cos(beamAngle) * beamLen} y2={lanternY + Math.sin(beamAngle) * beamLen}>
            <stop offset="0%" stopColor={c.flame} stopOpacity="0.55" />
            <stop offset="100%" stopColor={c.flame} stopOpacity="0" />
          </linearGradient>
          <linearGradient id="sea-beam-low" gradientUnits="userSpaceOnUse" x1={lanternX} y1={lanternY} x2={lanternX + Math.cos(beamDown) * beamLen} y2={lanternY + Math.sin(beamDown) * beamLen}>
            <stop offset="0%" stopColor={c.flame} stopOpacity="0.4" />
            <stop offset="100%" stopColor={c.flame} stopOpacity="0" />
          </linearGradient>
          <filter id="sea-soft" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="14" />
          </filter>
          <filter id="sea-mist" x="-10%" y="-50%" width="120%" height="200%">
            <feGaussianBlur stdDeviation="38" />
          </filter>
        </defs>
        <rect width={width} height={horizon + 4} fill="url(#sea-sky)" />
        {stars.map((s, i) => (
          <circle key={i} cx={s.x} cy={s.y} r={s.r} fill="#e8f1ff" opacity={0.25 + 0.6 * (0.5 + 0.5 * Math.sin(t * s.speed + s.phase))} />
        ))}
        <circle cx={moonX} cy={moonY} r={moonR * 4.2} fill="url(#sea-halo)" opacity={halo} />
        <circle cx={moonX} cy={moonY} r={moonR} fill="url(#sea-moon)" />
        <circle cx={moonX - moonR * 0.3} cy={moonY - moonR * 0.2} r={moonR * 0.18} fill="#d9c58a" opacity={0.35} />
        <circle cx={moonX + moonR * 0.35} cy={moonY + moonR * 0.3} r={moonR * 0.12} fill="#d9c58a" opacity={0.3} />
        {/* the sea, back to front; the moon road is a column of light that breaks up on the waves */}
        <rect y={horizon} width={width} height={height - horizon} fill="#0a2a38" />
        <g opacity={0.5 * halo}>
          {Array.from({ length: 16 }, (_, i) => {
            const y = horizon + 6 + i * ((height - horizon) / 16) * 0.9;
            const spread = 8 + i * 9;
            return <rect key={i} x={moonX - spread * (0.8 + 0.25 * Math.sin(t * 1.3 + i))} y={y} width={spread * 2 * (0.8 + 0.25 * Math.sin(t * 1.3 + i))} height={2 + i * 0.35} rx={1.5} fill="#fff2c4" opacity={0.55 - i * 0.025} />;
          })}
        </g>
        <g transform={`translate(${((-t * 6) % 900) - 120} ${horizon})`} fill="#04121c" opacity={0.95}>
          <path d={ISLAND_LEFT} transform={`scale(${shipScale * 1.1})`} />
        </g>
        <g transform={`translate(${width * 0.73 - ((t * 3) % 60)} ${horizon + 1})`} fill="#04121c">
          <path d={ISLAND_RIGHT} transform={`scale(${shipScale * 1.4})`} />
        </g>
        {/* the lantern beams, additive, behind the ship */}
        <g style={{ mixBlendMode: "screen" }}>
          <polygon points={cone(beamAngle, 0.07)} fill="url(#sea-beam)" opacity={0.7} />
          <polygon points={cone(beamDown, 0.05)} fill="url(#sea-beam-low)" opacity={0.7} />
        </g>
        {/* the ghost ship: a dark hull, three torn sails that glow faintly, and a lantern at the stern */}
        <g transform={`translate(${shipX} ${shipY}) rotate(${tilt}) scale(${shipScale})`} opacity={0.92}>
          <path d="M -86 0 L 90 0 L 70 30 L -62 30 Z" fill="#050d14" />
          <path d="M -86 0 Q -100 -16 -92 -26 L -70 -4 Z" fill="#050d14" />
          {[-44, 0, 44].map((x, i) => (
            <g key={x}>
              <rect x={x - 1.6} y={-120 + i * 8 * (i === 1 ? -1 : 1)} width={3.2} height={120 - i * 8 * (i === 1 ? -1 : 1)} fill="#050d14" />
              <path d={`M ${x - 26} ${-104 + i * 6} Q ${x} ${-92 + i * 6 + Math.sin(t * 1.6 + i) * 3} ${x + 26} ${-104 + i * 6} L ${x + 22} ${-46} Q ${x} ${-38 + Math.sin(t * 1.6 + i + 1) * 3} ${x - 22} ${-46} Z`} fill={alpha(c.ember, 0.22)} stroke={alpha(c.ember, 0.55)} strokeWidth={1.4} />
            </g>
          ))}
          <path d="M 0 -128 L 24 -121 L 0 -114 Z" fill="#050d14" />
          <circle cx={6} cy={-112} r={16} fill={alpha(c.flame, 0.35)} filter="url(#sea-soft)" />
          <circle cx={6} cy={-112} r={4.5} fill={c.core} />
        </g>
        {/* three layers of waves in front of the ship, each darker and faster than the one behind */}
        <path d={wavePath(width, height, horizon + height * 0.115, 9, 380, t, 0.9, 0)} fill="#0b2c3b" opacity={0.96} />
        <path d={wavePath(width, height, horizon + height * 0.17, 12, 300, t, 1.15, 1.8)} fill="#082231" />
        <path d={wavePath(width, height, horizon + height * 0.235, 15, 240, t, 1.4, 3.1)} fill="#051723" />
        <path d={wavePath(width, height, horizon + height * 0.31, 18, 200, t, 1.7, 4.4)} fill="#030d16" />
        {/* wisps lifting off the water */}
        {wisps.map((w, i) => {
          const y = ((((w.y - t * w.speed) - horizon) % (height - horizon)) + (height - horizon)) % (height - horizon) + horizon;
          const x = w.x + Math.sin(t * 0.7 + w.phase) * 30;
          const fade = Math.min((y - horizon) / 80, 1);
          return <circle key={i} cx={x} cy={y} r={w.r} fill={c.ember} opacity={0.5 * fade * (0.5 + 0.5 * Math.sin(t * 1.8 + w.phase))} filter="url(#sea-soft)" />;
        })}
        {/* mist banks, wide and soft, drifting the other way to the waves */}
        <g filter="url(#sea-mist)" opacity={0.55}>
          <ellipse cx={((t * 14) % (width * 1.6)) - width * 0.3} cy={horizon + 30} rx={width * 0.34} ry={46} fill="#8fb7c4" opacity={0.28} />
          <ellipse cx={width - ((t * 9) % (width * 1.5)) + width * 0.1} cy={horizon + 90} rx={width * 0.3} ry={54} fill="#8fb7c4" opacity={0.22} />
        </g>
      </svg>
    </AbsoluteFill>
  );
}

export const Backdrop: React.FC<Props> = ({ kind, frame, fps, width, height }) => {
  const t = frame / fps;
  if (kind === "grid") return <Grid t={t} width={width} height={height} />;
  if (kind === "particles") return <Particles t={t} width={width} height={height} />;
  if (kind === "depth") return <Depth t={t} width={width} height={height} />;
  if (kind === "sea") return <Sea t={t} width={width} height={height} />;
  return <Aurora t={t} />;
};
