import type { Storyboard, StoryboardScene, StudioPalette } from './schemas';
import { formatTimecode } from './utils';
import { drawArenaScene } from './studio/arena-pack';
import { drawKaraoke, type CaptionColors } from './studio/captions';
import { composite, drawLetterbox, scratch } from './studio/effects';
import { resolveFx, resolveStylePack } from './studio/settings';
import { drawComponents } from './studio/scene-art';
import { shotTransform } from './studio/shot-recipes';
import { drawPackBackdrop, pixelate } from './studio/style-packs';

export type AtmosphereMode = 'auto' | 'night-sea' | 'midnight-studio' | 'particles' | 'minimal';
export type FxIntensity = 'subtle' | 'balanced' | 'cinematic';
export type PalettePreset = 'auto' | 'night-sea' | 'crimson-abyss' | 'emerald-radar' | 'warm-parchment';

export interface ShipComponentProps {
  visible?: boolean;
  masts?: 1 | 2 | 3;
  scale?: number;
  xPercent?: number;
  speed?: number;
  direction?: 'right' | 'left';
  hullColor?: string;
  trimColor?: string;
  sailHighlight?: string;
  emblemColor?: string;
  sailColor?: string;
  flagColor?: string;
  flagEmblem?: 'skull' | 'diamond' | 'none';
  lanternColor?: string;
  lanternGlow?: boolean;
  customDraw?: (
    ctx: CanvasRenderingContext2D,
    props: Required<Omit<ShipComponentProps, 'customDraw'>>,
    state: { x: number; y: number; scale: number; pitch: number; timeSec: number; isHero: boolean }
  ) => void;
}

export interface MoonComponentProps {
  visible?: boolean;
  xPercent?: number;
  yPercent?: number;
  scale?: number;
  color?: string;
  haloColor?: string;
  phase?: 'full' | 'crescent' | 'blood';
}

export interface LighthouseComponentProps {
  visible?: boolean;
  xPercent?: number;
  beamColor?: string;
  islandColor?: string;
  dotColor?: string;
  beamSpeed?: number;
}

export interface WavesComponentProps {
  visible?: boolean;
  amplitude?: number;
  speed?: number;
  color?: string;
  midColor?: string;
  frontColor?: string;
  foamColor?: string;
}

export interface CompassComponentProps {
  visible?: boolean;
  scale?: number;
  color?: string;
  spinSpeed?: number;
  opacity?: number;
  labelColor?: string;
}

export type HighlightLayerId =
  | 'ship'
  | 'moon'
  | 'lighthouse'
  | 'waves'
  | 'compass'
  | 'stars'
  | 'text'
  | 'caption'
  | 'background'
  | null;

export interface StarsComponentProps {
  visible?: boolean;
  count?: number;
  twinkleSpeed?: number;
  color?: string;
}

export interface BackgroundComponentProps {
  skyTop?: string;
  skyMid?: string;
  skyHorizon?: string;
  horizonRatio?: number;
  cloudColor?: string;
}

export interface TitleTextComponentProps {
  color?: string;
  sublineColor?: string;
  ruleColor?: string;
  shadowColor?: string;
  scale?: number;
  offsetX?: number;
  offsetY?: number;
}

export const DEFAULT_STARS_PROPS: Required<StarsComponentProps> = {
  visible: true,
  count: 95,
  twinkleSpeed: 1.0,
  color: '#E2F0FC',
};

export const DEFAULT_BG_PROPS: Required<BackgroundComponentProps> = {
  cloudColor: '#050D18',
  skyTop: '#020710',
  skyMid: '#071424',
  skyHorizon: '#183A54',
  horizonRatio: 0.67,
};

export const DEFAULT_TITLE_TEXT_PROPS: Required<TitleTextComponentProps> = {
  ruleColor: '',
  shadowColor: '',
  color: '',
  sublineColor: '',
  scale: 1.0,
  offsetX: 0,
  offsetY: 0,
};

export interface SceneFxOptions {
  atmosphere?: AtmosphereMode;
  palettePreset?: PalettePreset;
  intensity?: FxIntensity;
  grain?: boolean;
  vignette?: boolean;
  compassOverlay?: boolean;
  particles?: boolean;
  motionHud?: boolean;
  selectedLayer?: HighlightLayerId;
  selectedLayerLocked?: boolean;
  ship?: ShipComponentProps;
  moon?: MoonComponentProps;
  lighthouse?: LighthouseComponentProps;
  waves?: WavesComponentProps;
  compass?: CompassComponentProps;
  stars?: StarsComponentProps;
  background?: BackgroundComponentProps;
  titleText?: TitleTextComponentProps;
  captions?: CaptionColors;
}

/**
 * Hit-tests a normalized canvas click (canvasX, canvasY in 0..width / 0..height)
 * across every visual component: ship, moon, lighthouse, caption, title text,
 * compass rose, waves, stars, and sky background.
 */
export function hitTestVisualLayer(
  canvasX: number,
  canvasY: number,
  w: number,
  h: number,
  activeScene: StoryboardScene,
  fx: SceneFxOptions,
  t: number,
  showSubtitles = true
): HighlightLayerId {
  const isHero = activeScene.layout === 'title-card' || activeScene.layout === 'closing-cta';
  const defaultHorizon = isHero ? 0.67 : 0.74;
  const horizonY = Math.round(h * (fx.background?.horizonRatio ?? defaultHorizon));
  const inBox = (x: number, y: number, bw: number, bh: number) =>
    canvasX >= x && canvasX <= x + bw && canvasY >= y && canvasY <= y + bh;

  // 1. Caption bar (bottom center)
  if (showSubtitles && activeScene.narration?.trim()) {
    const capH = Math.round(Math.min(w, h) * 0.085);
    const capY = h - Math.round(Math.min(w, h) * 0.088) - capH;
    if (inBox(w * 0.14, capY, w * 0.72, capH)) return 'caption';
  }

  // 2. Pirate ship
  if (fx.ship?.visible !== false) {
    const sp = { ...DEFAULT_SHIP_PROPS, ...fx.ship };
    const shipX = w * sp.xPercent + Math.sin(t * 0.16 * sp.speed) * 24;
    const midWaveY = horizonY + (isHero ? 36 : 26);
    const s = (Math.min(w, h) / 720) * (isHero ? 1.12 : 0.85) * sp.scale;
    const bw = 240 * s;
    const bh = 205 * s;
    if (inBox(shipX - bw / 2, midWaveY - bh + 28 * s, bw, bh)) return 'ship';
  }

  // 3. Moon
  if (fx.moon?.visible !== false) {
    const mp = { ...DEFAULT_MOON_PROPS, ...fx.moon };
    const mx = w * mp.xPercent;
    const my = h * mp.yPercent;
    const mr = Math.min(w, h) * (isHero ? 0.088 : 0.068) * mp.scale;
    const pad = mr * 1.4;
    if (inBox(mx - pad, my - pad, pad * 2, pad * 2)) return 'moon';
  }

  // 4. Lighthouse / island beacon
  if (fx.lighthouse?.visible !== false) {
    const lp = { ...DEFAULT_LIGHTHOUSE_PROPS, ...fx.lighthouse };
    const lx = w * lp.xPercent;
    if (inBox(lx - w * 0.11, horizonY - 82, w * 0.28, 110)) return 'lighthouse';
  }

  // 5. Title / Headline Text area
  const tt = { ...DEFAULT_TITLE_TEXT_PROPS, ...fx.titleText };
  const textX = w * 0.075 + tt.offsetX;
  const textY = h * (isHero ? 0.24 : 0.12) + tt.offsetY;
  const textW = w * 0.56;
  const textH = h * (isHero ? 0.28 : 0.16);
  if (inBox(textX, textY, textW, textH)) return 'text';

  // 6. Compass Rose
  if (
    fx.compass?.visible !== false &&
    fx.compassOverlay !== false &&
    isHero
  ) {
    const portrait = h > w;
    const cx = w * (portrait ? 0.5 : 0.24);
    const cy = h * (portrait ? 0.3 : 0.39);
    const r = Math.min(w, h) * 0.25 * (fx.compass?.scale ?? 1);
    if (Math.hypot(canvasX - cx, canvasY - cy) <= r) return 'compass';
  }

  // 7. Ocean waves band
  if (fx.waves?.visible !== false && canvasY >= horizonY - 6) return 'waves';

  // 8. Upper starry sky vs lower background
  if (fx.stars?.visible !== false && canvasY < horizonY * 0.6) return 'stars';

  return 'background';
}

export const DEFAULT_SHIP_PROPS: Required<Omit<ShipComponentProps, 'customDraw'>> = {
  trimColor: '',
  sailHighlight: '#6C92B2',
  emblemColor: '#FFFFFF',
  visible: true,
  masts: 3,
  scale: 1.0,
  xPercent: 0.74,
  speed: 1.0,
  direction: 'right',
  hullColor: '#060B12',
  sailColor: '#2C4966',
  flagColor: '#C9383D',
  flagEmblem: 'skull',
  lanternColor: '#E9AD52',
  lanternGlow: true,
};

export const DEFAULT_MOON_PROPS: Required<MoonComponentProps> = {
  haloColor: '',
  visible: true,
  xPercent: 0.8,
  yPercent: 0.24,
  scale: 1.0,
  color: '#FFFDF6',
  phase: 'full',
};

export const DEFAULT_LIGHTHOUSE_PROPS: Required<LighthouseComponentProps> = {
  islandColor: '#06111D',
  dotColor: '',
  visible: true,
  xPercent: 0.14,
  beamColor: '#E9AD52',
  beamSpeed: 0.72,
};

export const DEFAULT_WAVES_PROPS: Required<WavesComponentProps> = {
  midColor: '#0A2033',
  frontColor: '#040F1A',
  foamColor: '#A5DCF0',
  visible: true,
  amplitude: 1.0,
  speed: 1.0,
  color: '#0D263C',
};

export const DEFAULT_COMPASS_PROPS: Required<CompassComponentProps> = {
  labelColor: '',
  visible: true,
  scale: 1.0,
  color: '#E9AD52',
  spinSpeed: 1.0,
  opacity: 0.2,
};

export interface SceneTiming {
  scene: StoryboardScene;
  index: number;
  startSec: number;
  endSec: number;
  durationSec: number;
}

interface EffectiveTheme {
  bg: string;
  surface: string;
  surfaceBorder: string;
  text: string;
  muted: string;
  accent: string;
  accentAlt: string;
  isDark: boolean;
  displayTracking: string;
  pillBg: string;
}

export function buildSceneTimings(storyboard: Storyboard): SceneTiming[] {
  let cursor = 0;
  return storyboard.scenes.map((scene, index) => {
    const startSec = cursor;
    const durationSec = Math.max(4, scene.durationSec);
    cursor += durationSec;
    return {
      scene,
      index,
      startSec,
      endSec: cursor,
      durationSec,
    };
  });
}

export function resolveAtmosphere(
  storyboard: Storyboard,
  requested?: AtmosphereMode
): Exclude<AtmosphereMode, 'auto'> {
  if (requested && requested !== 'auto') return requested;
  const hay = `${storyboard.selectedThemeId} ${storyboard.selectedThemeTitle} ${storyboard.projectTitle} ${storyboard.summary}`.toLowerCase();
  if (/night-sea|pirate|ocean|sea|ship|galleon|treasure|corsair|crimson tide|voyage|nautical|storm/.test(hay)) {
    return 'night-sea';
  }
  return 'midnight-studio';
}

function hexLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return 0;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(232,170,78,${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

/**
 * Guarantees font color, glass surface, borders, and accents ALWAYS match the active backdrop
 * so dark atmospheric scenes never inherit dark text or flat white boxes.
 */
export function resolveEffectiveTheme(
  storyboard: Storyboard,
  atmosphere: Exclude<AtmosphereMode, 'auto'>,
  preset: PalettePreset = 'auto'
): EffectiveTheme {
  if (preset === 'crimson-abyss') {
    return {
      bg: '#060A12',
      surface: '#0C1624',
      surfaceBorder: '#E05A54',
      text: '#F5F7FB',
      muted: '#A4B7CC',
      accent: '#E05A54',
      accentAlt: '#E8B05C',
      isDark: true,
      displayTracking: '0.02em',
      pillBg: 'rgba(6, 12, 22, 0.88)',
    };
  }
  if (preset === 'emerald-radar') {
    return {
      bg: '#050E14',
      surface: '#0A1A22',
      surfaceBorder: '#43D3A6',
      text: '#F2FAF7',
      muted: '#94B8AD',
      accent: '#43D3A6',
      accentAlt: '#56C8E2',
      isDark: true,
      displayTracking: '0.01em',
      pillBg: 'rgba(5, 14, 20, 0.88)',
    };
  }
  if (preset === 'warm-parchment' && atmosphere !== 'night-sea') {
    return {
      bg: '#F4EDE0',
      surface: '#FFFBF3',
      surfaceBorder: '#B33F32',
      text: '#1D1B18',
      muted: '#5C554C',
      accent: '#B33F32',
      accentAlt: '#1E6E78',
      isDark: false,
      displayTracking: '-0.02em',
      pillBg: 'rgba(29, 27, 24, 0.86)',
    };
  }
  if (preset === 'night-sea' || atmosphere === 'night-sea') {
    return {
      bg: '#050C15',
      surface: '#0B1828',
      surfaceBorder: '#57C4D8',
      text: '#F3F7FC',
      muted: '#9FB6CD',
      accent: '#E9AD52',
      accentAlt: '#57C4D8',
      isDark: true,
      displayTracking: '0.01em',
      pillBg: 'rgba(5, 13, 24, 0.90)',
    };
  }

  // Auto mode for non-sea themes: keep storyboard palette ONLY if contrast is guaranteed
  const raw: StudioPalette = storyboard.palette;
  const bgDark = atmosphere === 'midnight-studio' || hexLuminance(raw.background) < 0.4;
  if (bgDark) {
    const safeAccent = hexLuminance(raw.accent) > 0.2 ? raw.accent : '#4ECAD6';
    const safeAlt = hexLuminance(raw.accentAlt) > 0.2 ? raw.accentAlt : '#E8AE52';
    return {
      bg: hexLuminance(raw.background) < 0.3 ? raw.background : '#0A1018',
      surface: hexLuminance(raw.surface) < 0.3 ? raw.surface : '#121D2B',
      surfaceBorder: safeAccent,
      text: hexLuminance(raw.text) > 0.65 ? raw.text : '#F3F6FA',
      muted: hexLuminance(raw.muted) > 0.38 ? raw.muted : '#9DB0C4',
      accent: safeAccent,
      accentAlt: safeAlt,
      isDark: true,
      displayTracking: '-0.015em',
      pillBg: 'rgba(8, 14, 22, 0.88)',
    };
  }

  return {
    bg: raw.background,
    surface: raw.surface,
    surfaceBorder: raw.accent,
    text: hexLuminance(raw.text) < 0.3 ? raw.text : '#161B22',
    muted: '#52606E',
    accent: raw.accent,
    accentAlt: raw.accentAlt,
    isDark: false,
    displayTracking: '-0.02em',
    pillBg: 'rgba(20, 24, 30, 0.86)',
  };
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);
}

function easeInOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function easeOutBack(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  const c1 = 1.65;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

function seededRand(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function intensityFactor(intensity: FxIntensity): number {
  return intensity === 'subtle' ? 0.55 : intensity === 'cinematic' ? 1.2 : 0.92;
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 3
): string[] {
  if (!text) return [];
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

function waveY(
  x: number,
  baseY: number,
  amp: number,
  freq: number,
  speed: number,
  t: number,
  phase = 0
): number {
  return (
    baseY +
    Math.sin(x * freq + t * speed + phase) * amp +
    Math.sin(x * freq * 2.1 - t * speed * 1.4 + phase * 1.7) * (amp * 0.32)
  );
}

/**
 * Vector node glyph drawn directly on Canvas so every component feels crafted & visual.
 */
function drawNodeIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  index: number,
  color: string,
  t: number
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.8;

  const variant = index % 4;
  if (variant === 0) {
    // Rotating compass star
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.rotate(t * 0.6);
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.72);
    ctx.lineTo(r * 0.25, 0);
    ctx.lineTo(0, r * 0.72);
    ctx.lineTo(-r * 0.25, 0);
    ctx.closePath();
    ctx.fill();
  } else if (variant === 1) {
    // Animated wave / storm pulse
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    for (let x = -r * 0.58; x <= r * 0.58; x += 2) {
      const y = Math.sin(x * 0.55 + t * 5) * r * 0.28;
      if (x === -r * 0.58) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  } else if (variant === 2) {
    // Beacon / radar target
    const pulse = 0.55 + ((t * 0.9) % 1) * 0.45;
    ctx.beginPath();
    ctx.arc(0, 0, r * pulse, 0, Math.PI * 2);
    ctx.globalAlpha = 1 - (pulse - 0.55) / 0.45;
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.moveTo(-r * 0.7, 0);
    ctx.lineTo(r * 0.7, 0);
    ctx.moveTo(0, -r * 0.7);
    ctx.lineTo(0, r * 0.7);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.24, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Diamond crown / treasure emblem
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.85);
    ctx.lineTo(r * 0.72, 0);
    ctx.lineTo(0, r * 0.85);
    ctx.lineTo(-r * 0.72, 0);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.35);
    ctx.lineTo(r * 0.3, 0);
    ctx.lineTo(0, r * 0.35);
    ctx.lineTo(-r * 0.3, 0);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawCompassRose(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  color: string,
  t: number,
  alpha: number,
  labelColor?: string
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.2;

  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.86, 0, Math.PI * 2);
  ctx.stroke();

  ctx.save();
  ctx.rotate(t * 0.08);
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    const major = i % 9 === 0;
    const rIn = major ? radius * 0.72 : i % 3 === 0 ? radius * 0.8 : radius * 0.86;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * rIn, Math.sin(a) * rIn);
    ctx.lineTo(Math.cos(a) * radius, Math.sin(a) * radius);
    ctx.lineWidth = major ? 2 : 0.9;
    ctx.stroke();
  }
  ctx.restore();

  ctx.save();
  ctx.rotate(Math.sin(t * 0.45) * 0.08);
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI / 2);
    ctx.beginPath();
    ctx.moveTo(0, -radius * 0.78);
    ctx.lineTo(radius * 0.1, -radius * 0.12);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }
  ctx.restore();

  ctx.fillStyle = labelColor || color;
  ctx.font = `600 ${Math.max(10, Math.round(radius * 0.115))}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lr = radius * 1.13;
  ctx.fillText('N', 0, -lr);
  ctx.fillText('S', 0, lr);
  ctx.fillText('E', lr, 0);
  ctx.fillText('W', -lr, 0);
  ctx.restore();
}

function drawPirateShip(
  ctx: CanvasRenderingContext2D,
  x: number,
  waterBaseY: number,
  scale: number,
  t: number,
  waveAmp: number,
  accentColor: string,
  shipProps?: ShipComponentProps,
  isHero = true
) {
  const sp = { ...DEFAULT_SHIP_PROPS, lanternColor: accentColor, ...shipProps };
  if (!sp.visible) return;

  const effSpeed = sp.speed;
  const effScale = scale * sp.scale;
  const yL = waveY(x - 36 * effScale, waterBaseY, waveAmp, 0.011, 1.35 * effSpeed, t, 1.2);
  const yR = waveY(x + 36 * effScale, waterBaseY, waveAmp, 0.011, 1.35 * effSpeed, t, 1.2);
  const yMid = (yL + yR) / 2;
  const pitch = Math.atan2(yR - yL, 72 * effScale) * 0.72 + Math.sin(t * 1.4 * effSpeed) * 0.025;

  // If the user provided a custom PirateShip React/Canvas override, execute it directly!
  if (shipProps?.customDraw) {
    try {
      ctx.save();
      shipProps.customDraw(ctx, sp, { x, y: yMid, scale: effScale, pitch, timeSec: t, isHero });
      ctx.restore();
      return;
    } catch {
      // fall through to default ship if custom code throws
    }
  }

  ctx.save();
  ctx.translate(x, yMid - 4 * effScale);
  ctx.rotate(sp.direction === 'left' ? -pitch : pitch);
  ctx.scale(sp.direction === 'left' ? -effScale : effScale, effScale);

  const billow = Math.sin(t * 2.2 * effSpeed) * 5;
  const flagWave = Math.sin(t * 5.4 * effSpeed) * 6;
  const lantern = sp.lanternColor || accentColor;

  // Stern lantern halo
  if (sp.lanternGlow) {
    const lanternGlow = ctx.createRadialGradient(-94, -34, 2, -94, -34, 54);
    lanternGlow.addColorStop(0, hexToRgba(lantern, 0.85));
    lanternGlow.addColorStop(1, hexToRgba(lantern, 0));
    ctx.fillStyle = lanternGlow;
    ctx.beginPath();
    ctx.arc(-94, -34, 54, 0, Math.PI * 2);
    ctx.fill();
  }

  const allMasts = [
    { mx: -4, h: 162, sW: 56, sH: 72 },
    { mx: 48, h: 126, sW: 40, sH: 54 },
    { mx: -56, h: 120, sW: 36, sH: 48 },
  ];
  const masts = allMasts.slice(0, sp.masts);

  // Rigging lines
  ctx.strokeStyle = 'rgba(155, 195, 225, 0.30)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(106, -34);
  if (sp.masts >= 2) ctx.lineTo(48, -124);
  ctx.lineTo(-4, -158);
  if (sp.masts >= 3) ctx.lineTo(-56, -118);
  ctx.lineTo(-94, -38);
  ctx.moveTo(-4, -158);
  ctx.lineTo(22, -16);
  ctx.moveTo(-4, -158);
  ctx.lineTo(-32, -16);
  ctx.stroke();

  for (const m of masts) {
    ctx.fillStyle = '#09111B';
    ctx.fillRect(m.mx - 2.6, -m.h, 5.2, m.h);

    const sailTop = -m.h + 38;
    const sg = ctx.createLinearGradient(m.mx - m.sW * 0.5, sailTop, m.mx + m.sW * 0.6, sailTop + m.sH);
    sg.addColorStop(0, sp.hullColor);
    sg.addColorStop(0.5, sp.sailColor);
    sg.addColorStop(1, sp.sailHighlight);

    ctx.beginPath();
    ctx.moveTo(m.mx - m.sW * 0.45, sailTop);
    ctx.quadraticCurveTo(m.mx + m.sW * 0.1 + billow, sailTop + m.sH * 0.5, m.mx - m.sW * 0.35, sailTop + m.sH);
    ctx.lineTo(m.mx + m.sW * 0.52, sailTop + m.sH - 4);
    ctx.quadraticCurveTo(m.mx + m.sW * 0.92 + billow * 1.15, sailTop + m.sH * 0.46, m.mx + m.sW * 0.45, sailTop);
    ctx.closePath();
    ctx.fillStyle = sg;
    ctx.fill();
    ctx.strokeStyle = 'rgba(210,234,250,0.28)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.strokeStyle = '#142231';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(m.mx - m.sW * 0.52, sailTop);
    ctx.lineTo(m.mx + m.sW * 0.52, sailTop);
    ctx.stroke();

    const topSailH = m.sH * 0.42;
    const topSailY = sailTop - topSailH - 8;
    ctx.beginPath();
    ctx.moveTo(m.mx - m.sW * 0.3, topSailY);
    ctx.quadraticCurveTo(m.mx + m.sW * 0.08 + billow * 0.7, topSailY + topSailH * 0.5, m.mx - m.sW * 0.25, topSailY + topSailH);
    ctx.lineTo(m.mx + m.sW * 0.36, topSailY + topSailH - 2);
    ctx.quadraticCurveTo(m.mx + m.sW * 0.62 + billow * 0.85, topSailY + topSailH * 0.48, m.mx + m.sW * 0.3, topSailY);
    ctx.closePath();
    ctx.fillStyle = sg;
    ctx.fill();

    if (m.mx === -4) {
      ctx.fillStyle = '#070D15';
      ctx.fillRect(m.mx - 9, -m.h + 24, 18, 7);
    }
  }

  // Flag atop main mast
  ctx.save();
  ctx.translate(-4, -160);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(-18, flagWave * 0.6, -42, 2 + flagWave);
  ctx.lineTo(-33, 9 + flagWave * 0.7);
  ctx.lineTo(-44, 16 + flagWave);
  ctx.quadraticCurveTo(-18, 14 + flagWave * 0.5, 0, 14);
  ctx.closePath();
  ctx.fillStyle = sp.flagColor;
  ctx.fill();
  if (sp.flagEmblem === 'skull') {
    ctx.fillStyle = sp.emblemColor;
    ctx.beginPath();
    ctx.arc(-14, 7 + flagWave * 0.25, 2.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (sp.flagEmblem === 'diamond') {
    ctx.fillStyle = sp.emblemColor;
    ctx.beginPath();
    ctx.moveTo(-14, 3 + flagWave * 0.25);
    ctx.lineTo(-9, 7 + flagWave * 0.25);
    ctx.lineTo(-14, 11 + flagWave * 0.25);
    ctx.lineTo(-19, 7 + flagWave * 0.25);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Jib sail & bowsprit
  ctx.beginPath();
  ctx.moveTo(48, -96);
  ctx.quadraticCurveTo(78 + billow * 0.6, -64, 108, -36);
  ctx.lineTo(68, -22);
  ctx.closePath();
  ctx.fillStyle = hexToRgba(sp.sailColor, 0.9);
  ctx.fill();

  ctx.strokeStyle = '#0C1622';
  ctx.lineWidth = 4.2;
  ctx.beginPath();
  ctx.moveTo(64, -16);
  ctx.lineTo(116, -38);
  ctx.stroke();

  // Curved hull
  ctx.beginPath();
  ctx.moveTo(-98, -36);
  ctx.lineTo(-92, 16);
  ctx.quadraticCurveTo(-30, 26, 48, 22);
  ctx.quadraticCurveTo(76, 16, 86, -12);
  ctx.lineTo(74, -16);
  ctx.lineTo(36, -12);
  ctx.lineTo(-38, -12);
  ctx.lineTo(-56, -28);
  ctx.lineTo(-96, -36);
  ctx.closePath();
  ctx.fillStyle = sp.hullColor;
  ctx.fill();
  ctx.strokeStyle = '#2B4258';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Deck rail trim
  ctx.strokeStyle = hexToRgba(sp.trimColor || lantern, 0.6);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-94, -14);
  ctx.quadraticCurveTo(-20, -6, 78, -11);
  ctx.stroke();

  // Flickering lantern portholes
  const ports = [-76, -62, -48, -28, -10, 8, 26, 44];
  for (let i = 0; i < ports.length; i++) {
    const px = ports[i];
    const py = i < 3 ? -21 : -2;
    const flicker = 0.7 + Math.sin(t * 4.5 + i * 1.9) * 0.25;
    ctx.fillStyle = hexToRgba(lantern, flicker);
    ctx.beginPath();
    ctx.arc(px, py, i < 3 ? 2.7 : 2.0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = lantern;
  ctx.beginPath();
  ctx.arc(-94, -34, 3.8, 0, Math.PI * 2);
  ctx.fill();

  // Bow sea spray
  for (let i = 0; i < 7; i++) {
    const st = (t * 2.2 * effSpeed + i * 0.31) % 1;
    const sx = 78 + st * 24;
    const sy = 10 - Math.sin(st * Math.PI) * 16 + i * 1.3;
    ctx.fillStyle = `rgba(195, 232, 248, ${(1 - st) * 0.6})`;
    ctx.beginPath();
    ctx.arc(sx, sy, 1.5 + (1 - st) * 2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawNightSeaBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  theme: EffectiveTheme,
  globalTime: number,
  activeScene: StoryboardScene,
  fxFactor: number,
  showParticles: boolean,
  fx: SceneFxOptions
) {
  const portrait = h > w;
  const isHero = activeScene.layout === 'title-card' || activeScene.layout === 'closing-cta';
  const defaultHorizon = isHero ? 0.67 : 0.74;
  const horizonY = Math.round(h * (fx.background?.horizonRatio ?? defaultHorizon));
  const bgP = { ...DEFAULT_BG_PROPS, ...fx.background };
  const starsP = { ...DEFAULT_STARS_PROPS, ...fx.stars };
  const moonP = { ...DEFAULT_MOON_PROPS, ...fx.moon };
  const lhP = { ...DEFAULT_LIGHTHOUSE_PROPS, beamColor: theme.accent, ...fx.lighthouse };
  const wavesP = { ...DEFAULT_WAVES_PROPS, ...fx.waves };
  const shipP = { ...DEFAULT_SHIP_PROPS, lanternColor: theme.accent, ...fx.ship };

  const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
  sky.addColorStop(0, bgP.skyTop);
  sky.addColorStop(0.55, bgP.skyMid);
  sky.addColorStop(1, bgP.skyHorizon);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, horizonY + 8);

  // Subtle distant storm lightning flash
  const flashCycle = (globalTime * 0.21) % 1;
  const lightning =
    fxFactor > 0.7 && flashCycle > 0.96
      ? Math.sin(((flashCycle - 0.96) / 0.04) * Math.PI) * 0.25
      : 0;
  if (lightning > 0) {
    ctx.fillStyle = `rgba(175, 226, 255, ${lightning})`;
    ctx.fillRect(0, 0, w, horizonY);
  }

  // Starfield component
  if (starsP.visible) {
    const starCount = Math.round(starsP.count * (portrait ? 0.7 : 1) * fxFactor);
    for (let i = 0; i < starCount; i++) {
      const sx = seededRand(i * 3.1) * w;
      const sy = seededRand(i * 7.3) * (horizonY * 0.78);
      const twinkle =
        0.35 +
        Math.sin(globalTime * starsP.twinkleSpeed * (1.2 + seededRand(i) * 2.4) + i) * 0.35;
      const r = 0.65 + seededRand(i * 11.7) * 1.45;
      ctx.fillStyle = hexToRgba(starsP.color, Math.max(0.1, twinkle));
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Moon component
  const moonX = w * moonP.xPercent;
  const moonY = h * moonP.yPercent;
  const moonR = Math.min(w, h) * (isHero ? 0.088 : 0.068) * moonP.scale;

  if (moonP.visible) {
    const isBlood = moonP.phase === 'blood';
    const haloColor = isBlood ? '#C93A3E' : moonP.haloColor || theme.accentAlt;
    const moonHalo = ctx.createRadialGradient(moonX, moonY, moonR * 0.4, moonX, moonY, moonR * 5.2);
    moonHalo.addColorStop(0, isBlood ? 'rgba(210, 68, 70, 0.40)' : 'rgba(182, 226, 244, 0.34)');
    moonHalo.addColorStop(0.35, hexToRgba(haloColor, 0.16));
    moonHalo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = moonHalo;
    ctx.fillRect(0, 0, w, horizonY + 80);

    const moonDisc = ctx.createRadialGradient(
      moonX - moonR * 0.22,
      moonY - moonR * 0.2,
      moonR * 0.1,
      moonX,
      moonY,
      moonR
    );
    moonDisc.addColorStop(0, isBlood ? '#FFD2C6' : moonP.color);
    moonDisc.addColorStop(0.7, isBlood ? '#D94A4A' : '#DCEAF4');
    moonDisc.addColorStop(1, isBlood ? '#7D1E24' : '#8CB8D0');
    ctx.fillStyle = moonDisc;
    ctx.beginPath();
    ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2);
    ctx.fill();

    if (moonP.phase === 'crescent') {
      ctx.fillStyle = '#071424';
      ctx.beginPath();
      ctx.arc(moonX + moonR * 0.36, moonY - moonR * 0.12, moonR * 0.88, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Drifting clouds
  for (let i = 0; i < 4; i++) {
    const cx = ((seededRand(i * 19.3) * w * 1.4 + globalTime * (8 + i * 3)) % (w * 1.5)) - w * 0.25;
    const cy = h * (0.14 + i * 0.11);
    const cw = w * (0.28 + seededRand(i * 5) * 0.22);
    const ch = h * (0.042 + i * 0.012);
    const cg = ctx.createRadialGradient(cx, cy, ch * 0.2, cx, cy, cw * 0.65);
    cg.addColorStop(0, hexToRgba(bgP.cloudColor, 0.56));
    cg.addColorStop(1, hexToRgba(bgP.cloudColor, 0));
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.ellipse(cx, cy, cw, ch, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Moon reflection path
  if (moonP.visible) {
    const pathGrad = ctx.createLinearGradient(moonX, horizonY, moonX, h);
    pathGrad.addColorStop(0, moonP.phase === 'blood' ? 'rgba(210, 72, 74, 0.26)' : 'rgba(182, 228, 246, 0.28)');
    pathGrad.addColorStop(0.45, moonP.phase === 'blood' ? 'rgba(140, 42, 48, 0.12)' : 'rgba(120, 196, 224, 0.12)');
    pathGrad.addColorStop(1, 'rgba(10, 24, 38, 0)');
    ctx.fillStyle = pathGrad;
    ctx.beginPath();
    ctx.moveTo(moonX - moonR * 0.7, horizonY);
    ctx.lineTo(moonX + moonR * 0.7, horizonY);
    ctx.lineTo(moonX + moonR * 2.8, h);
    ctx.lineTo(moonX - moonR * 2.8, h);
    ctx.closePath();
    ctx.fill();
  }

  // Island + Lighthouse sweeping beacon component
  if (lhP.visible) {
    const lx = w * lhP.xPercent;
    ctx.fillStyle = lhP.islandColor;
    ctx.beginPath();
    ctx.moveTo(lx - w * 0.1, horizonY);
    ctx.lineTo(lx - w * 0.04, horizonY - 26);
    ctx.lineTo(lx, horizonY - 46);
    ctx.lineTo(lx + w * 0.04, horizonY - 22);
    ctx.lineTo(lx + w * 0.11, horizonY - 12);
    ctx.lineTo(lx + w * 0.17, horizonY);
    ctx.closePath();
    ctx.fill();

    const ly = horizonY - 47;
    const sweep = Math.sin(globalTime * lhP.beamSpeed) * 0.42;
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(sweep - 0.16);
    const bg = ctx.createLinearGradient(0, 0, w * 0.24, 0);
    bg.addColorStop(0, hexToRgba(lhP.beamColor, 0.42 * fxFactor));
    bg.addColorStop(1, 'rgba(233,173,82,0)');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(w * 0.24, -18);
    ctx.lineTo(w * 0.24, 18);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = lhP.dotColor || lhP.beamColor;
    ctx.beginPath();
    ctx.arc(lx, ly, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Ocean base
  const sea = ctx.createLinearGradient(0, horizonY, 0, h);
  sea.addColorStop(0, wavesP.color);
  sea.addColorStop(0.55, '#071828');
  sea.addColorStop(1, '#030B13');
  ctx.fillStyle = sea;
  ctx.fillRect(0, horizonY, w, h - horizonY);

  const wAmp = wavesP.amplitude;
  const wSpd = wavesP.speed;
  const drawWaveLayer = (
    yBase: number,
    amp: number,
    freq: number,
    speed: number,
    fill: string,
    crest: string,
    phase: number
  ) => {
    if (!wavesP.visible) return;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w + 16; x += 16) {
      ctx.lineTo(x, waveY(x, yBase, amp * wAmp, freq, speed * wSpd, globalTime, phase));
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();

    ctx.beginPath();
    for (let x = 0; x <= w + 16; x += 16) {
      const yy = waveY(x, yBase, amp * wAmp, freq, speed * wSpd, globalTime, phase);
      if (x === 0) ctx.moveTo(x, yy);
      else ctx.lineTo(x, yy);
    }
    ctx.strokeStyle = crest;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  };

  drawWaveLayer(horizonY + 8, 5.5, 0.015, 0.9, wavesP.midColor, hexToRgba(wavesP.foamColor, 0.25), 0);

  // Pirate ship component positioned using user's exact xPercent, scale & direction!
  const shipX = w * shipP.xPercent + Math.sin(globalTime * 0.16 * shipP.speed) * 24;
  const shipScale = (Math.min(w, h) / 720) * (isHero ? 1.12 : 0.85);
  const midWaveY = horizonY + (isHero ? 36 : 26);
  drawPirateShip(
    ctx,
    shipX,
    midWaveY,
    shipScale,
    globalTime,
    (isHero ? 8.5 : 6.5) * wAmp,
    theme.accent,
    fx.ship,
    isHero
  );

  drawWaveLayer(midWaveY + 12, 8.5, 0.011, 1.35, '#071726', hexToRgba(wavesP.foamColor, 0.26), 1.2);
  drawWaveLayer(midWaveY + 46, 11, 0.0085, 1.75, wavesP.frontColor, hexToRgba(wavesP.foamColor, 0.18), 2.8);

  // Water shimmer glints
  if (moonP.visible) {
    for (let i = 0; i < 16; i++) {
      const sy = horizonY + 10 + seededRand(i * 4.7) * (h - horizonY - 24);
      const spread = ((sy - horizonY) / Math.max(1, h - horizonY)) * moonR * 3.2;
      const sx = moonX + (seededRand(i * 13.1) - 0.5) * spread + Math.sin(globalTime * 1.6 + i) * 14;
      const len = 10 + seededRand(i * 2.9) * 28;
      const al = (0.14 + Math.sin(globalTime * 3 + i * 2) * 0.1) * fxFactor;
      ctx.fillStyle = `rgba(210, 238, 250, ${Math.max(0.02, al)})`;
      ctx.fillRect(sx - len / 2, sy, len, 1.5);
    }
  }

  // Horizon sea mist
  const mist = ctx.createLinearGradient(0, horizonY - 36, 0, horizonY + 56);
  mist.addColorStop(0, 'rgba(140, 195, 220, 0)');
  mist.addColorStop(0.5, `rgba(110, 165, 195, ${0.12 * fxFactor})`);
  mist.addColorStop(1, 'rgba(6, 16, 26, 0)');
  ctx.fillStyle = mist;
  ctx.fillRect(0, horizonY - 36, w, 92);

  if (showParticles) {
    const count = Math.round(30 * fxFactor);
    for (let i = 0; i < count; i++) {
      const px = (seededRand(i * 17.3) * w + globalTime * (12 + seededRand(i * 3) * 16)) % w;
      const py = (seededRand(i * 9.7) * h - globalTime * (14 + seededRand(i * 5) * 16) + h * 10) % h;
      const r = 1 + seededRand(i * 2.1) * 2.2;
      const isEmber = i % 3 !== 0;
      const alpha = (0.28 + Math.sin(globalTime * 2.6 + i) * 0.2) * Math.min(1, fxFactor);
      ctx.fillStyle = isEmber
        ? hexToRgba(theme.accent, alpha)
        : `rgba(185, 230, 248, ${alpha * 0.7})`;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  theme: EffectiveTheme,
  globalTime: number,
  activeScene: StoryboardScene,
  atmosphere: Exclude<AtmosphereMode, 'auto'>,
  fxFactor: number,
  showParticles: boolean,
  fx: SceneFxOptions
) {
  if (atmosphere === 'night-sea') {
    drawNightSeaBackdrop(ctx, w, h, theme, globalTime, activeScene, fxFactor, showParticles, fx);
    return;
  }

  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, w, h);

  if (atmosphere === 'minimal') return;

  // Ambient drifting mesh lights + subtle architectural grid lines for Midnight Studio
  const driftA = Math.sin(globalTime * 0.28) * w * 0.06;
  const driftB = Math.cos(globalTime * 0.22) * h * 0.05;

  const g1 = ctx.createRadialGradient(
    w * 0.8 + driftA,
    h * 0.2 + driftB,
    0,
    w * 0.8 + driftA,
    h * 0.2 + driftB,
    Math.max(w, h) * 0.54
  );
  g1.addColorStop(0, hexToRgba(theme.accent, 0.22 * fxFactor));
  g1.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, w, h);

  const g2 = ctx.createRadialGradient(
    w * 0.16 - driftA * 0.6,
    h * 0.82 - driftB * 0.6,
    0,
    w * 0.16 - driftA * 0.6,
    h * 0.82 - driftB * 0.6,
    Math.max(w, h) * 0.5
  );
  g2.addColorStop(0, hexToRgba(theme.accentAlt, 0.18 * fxFactor));
  g2.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, w, h);

  if (atmosphere === 'midnight-studio') {
    ctx.save();
    ctx.strokeStyle = hexToRgba(theme.text, 0.04);
    ctx.lineWidth = 1;
    const step = 64;
    const offset = (globalTime * 8) % step;
    for (let x = offset; x < w; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    ctx.restore();
  }

  if (showParticles) {
    const count = Math.round(24 * fxFactor);
    for (let i = 0; i < count; i++) {
      const px = (seededRand(i * 11.3) * w + globalTime * 8) % w;
      const py = (seededRand(i * 6.9) * h - globalTime * 10 + h * 10) % h;
      const alpha = 0.22 + Math.sin(globalTime * 2 + i) * 0.14;
      ctx.fillStyle = hexToRgba(theme.accent, alpha);
      ctx.beginPath();
      ctx.arc(px, py, 1.2 + seededRand(i) * 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawVignetteAndGrain(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  globalTime: number,
  useVignette: boolean,
  useGrain: boolean,
  fxFactor: number,
  isDark: boolean
) {
  if (useVignette && isDark) {
    const vig = ctx.createRadialGradient(
      w / 2,
      h / 2,
      Math.min(w, h) * 0.34,
      w / 2,
      h / 2,
      Math.max(w, h) * 0.72
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, `rgba(2,5,10,${Math.min(0.58, 0.42 * fxFactor)})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);
  }

  if (useGrain) {
    ctx.save();
    const frameSeed = Math.floor(globalTime * 12);
    const specks = Math.round(80 * fxFactor);
    for (let i = 0; i < specks; i++) {
      const gx = seededRand(frameSeed * 13.7 + i * 3.9) * w;
      const gy = seededRand(frameSeed * 7.1 + i * 5.3) * h;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.04)';
      ctx.fillRect(gx, gy, 2, 2);
    }
    ctx.restore();
  }
}

/**
 * Translucent glass motion card matching the active theme luminance with zero flat white bleed.
 */
function drawGlassCard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  theme: EffectiveTheme,
  highlight = false
) {
  ctx.save();
  if (theme.isDark) {
    ctx.shadowColor = 'rgba(0,0,0,0.42)';
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 8;
  }
  roundedRect(ctx, x, y, w, h, r);
  ctx.fillStyle = theme.isDark
    ? hexToRgba(theme.surface, highlight ? 0.88 : 0.76)
    : hexToRgba(theme.surface, 0.94);
  ctx.fill();
  ctx.shadowColor = 'transparent';

  ctx.lineWidth = highlight ? 2 : 1.25;
  ctx.strokeStyle = highlight
    ? theme.accent
    : hexToRgba(theme.surfaceBorder, theme.isDark ? 0.36 : 0.25);
  ctx.stroke();

  // Top luminous glass specular edge
  if (theme.isDark) {
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + r, y + 1);
    ctx.lineTo(x + w - r, y + 1);
    ctx.stroke();
  }

  // Brass corner ticks
  const inset = 9;
  ctx.fillStyle = hexToRgba(highlight ? theme.accent : theme.accentAlt, 0.72);
  for (const [rx, ry] of [
    [x + inset, y + inset],
    [x + w - inset, y + inset],
    [x + inset, y + h - inset],
    [x + w - inset, y + h - inset],
  ]) {
    ctx.beginPath();
    ctx.arc(rx, ry, 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawFilmGateChrome(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  theme: EffectiveTheme,
  storyboard: Storyboard,
  timings: SceneTiming[],
  currentTime: number,
  activeScene: StoryboardScene,
  activeIndex: number
) {
  const pad = Math.round(Math.min(w, h) * 0.045);
  const total = timings[timings.length - 1]?.endSec || storyboard.totalDurationSec;
  const progress = Math.max(0, Math.min(1, currentTime / Math.max(1, total)));

  ctx.save();
  ctx.strokeStyle = hexToRgba(theme.accent, 0.55);
  ctx.lineWidth = 1.6;
  const tick = 16;
  ctx.beginPath();
  ctx.moveTo(pad, pad + tick);
  ctx.lineTo(pad, pad);
  ctx.lineTo(pad + tick, pad);
  ctx.moveTo(w - pad - tick, pad);
  ctx.lineTo(w - pad, pad);
  ctx.lineTo(w - pad, pad + tick);
  ctx.stroke();

  // Kicker chip (high contrast guaranteed)
  ctx.font = `600 ${Math.round(Math.min(w, h) * 0.0155)}px "JetBrains Mono", monospace`;
  ctx.fillStyle = theme.accent;
  ctx.textBaseline = 'top';
  ctx.fillText(activeScene.kicker.toUpperCase(), pad + 24, pad - 1);

  // Timecode on right (guaranteed high contrast!)
  ctx.font = `500 ${Math.round(Math.min(w, h) * 0.0155)}px "JetBrains Mono", monospace`;
  ctx.fillStyle = hexToRgba(theme.text, 0.82);
  ctx.textAlign = 'right';
  ctx.fillText(
    `${String(activeIndex + 1).padStart(2, '0')} / ${String(timings.length).padStart(2, '0')}  ·  ${formatTimecode(currentTime)} / ${formatTimecode(total)}`,
    w - pad - 24,
    pad - 1
  );
  ctx.textAlign = 'left';

  // Bottom progress scrubber bar
  const barY = h - Math.round(pad * 0.72);
  const barX = pad;
  const barW = w - pad * 2;
  ctx.fillStyle = hexToRgba(theme.text, 0.16);
  ctx.fillRect(barX, barY, barW, 3);
  ctx.fillStyle = theme.accent;
  ctx.fillRect(barX, barY, barW * progress, 3);

  for (const t of timings) {
    const tx = barX + (t.startSec / total) * barW;
    ctx.fillStyle = hexToRgba(theme.text, 0.58);
    ctx.fillRect(tx, barY - 3, 1.5, 9);
  }
  ctx.restore();
}

function drawSubtitles(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  theme: EffectiveTheme,
  scene: StoryboardScene,
  localProgress: number
) {
  const narration = scene.narration?.trim();
  if (!narration) return;

  const words = narration.split(/\s+/);
  const chunkSize = w < h ? 6 : 10;
  const chunkCount = Math.max(1, Math.ceil(words.length / chunkSize));
  const chunkIdx = Math.min(chunkCount - 1, Math.floor(localProgress * chunkCount));
  const captionText = words.slice(chunkIdx * chunkSize, (chunkIdx + 1) * chunkSize).join(' ');

  const fontSize = Math.round(Math.min(w, h) * (w < h ? 0.03 : 0.023));
  ctx.save();
  ctx.font = `500 ${fontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
  const lines = wrapTextLines(ctx, captionText, w * 0.72, 2);
  const lineH = fontSize * 1.38;
  const boxH = lines.length * lineH + 14;
  const maxLineW = Math.max(...lines.map((l) => ctx.measureText(l).width), 100);
  const boxW = Math.min(w * 0.82, maxLineW + 38);
  const boxX = (w - boxW) / 2;
  const boxY = h - Math.round(Math.min(w, h) * 0.088) - boxH;

  roundedRect(ctx, boxX, boxY, boxW, boxH, 10);
  ctx.fillStyle = theme.pillBg;
  ctx.fill();
  ctx.strokeStyle = hexToRgba(theme.accent, 0.34);
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#F7FAFC';
  lines.forEach((line, idx) => {
    ctx.fillText(line, w / 2, boxY + 7 + lineH * (idx + 0.5));
  });
  ctx.restore();
}

function drawMotionHeader(
  ctx: CanvasRenderingContext2D,
  padX: number,
  topY: number,
  maxW: number,
  headline: string,
  subline: string,
  theme: EffectiveTheme,
  localTime: number,
  portrait: boolean
) {
  const enter = easeOutCubic(Math.min(1, localTime / 0.58));
  const hSize = Math.round(Math.min(maxW, portrait ? 720 : 1080) * (portrait ? 0.068 : 0.044));

  ctx.save();
  ctx.textBaseline = 'top';
  ctx.font = `700 ${hSize}px "Space Grotesk", "Plus Jakarta Sans", system-ui, sans-serif`;
  if (theme.isDark) {
    ctx.shadowColor = 'rgba(0,0,0,0.68)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 2;
  }
  ctx.globalAlpha = enter;
  ctx.fillStyle = theme.text;
  ctx.fillText(headline, padX, topY + (1 - enter) * 14, maxW);

  // Crisp animated accent underline under headline
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = theme.accent;
  ctx.fillRect(padX, topY + hSize + 8, Math.round(56 * enter), 3);

  if (subline) {
    ctx.globalAlpha = easeOutCubic(Math.max(0, Math.min(1, (localTime - 0.16) / 0.5)));
    ctx.font = `400 ${Math.round(hSize * 0.43)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillStyle = theme.muted;
    ctx.fillText(subline, padX, topY + hSize + 19, maxW);
  }
  ctx.restore();

  return topY + hSize + (subline ? 56 : 28);
}

function drawSceneContent(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  theme: EffectiveTheme,
  storyboard: Storyboard,
  scene: StoryboardScene,
  localTime: number,
  durationSec: number,
  globalTime: number,
  images: Map<string, HTMLImageElement>,
  atmosphere: Exclude<AtmosphereMode, 'auto'>,
  compassOverlay: boolean,
  compassCfg?: CompassComponentProps,
  titleTextCfg?: TitleTextComponentProps
) {
  const p = Math.max(0, Math.min(1, localTime / Math.max(0.1, durationSec)));
  const enterEase =
    storyboard.selectedLook === 'punchy'
      ? easeOutBack(Math.min(1, localTime / 0.65))
      : storyboard.selectedLook === 'calm'
        ? easeInOutCubic(Math.min(1, localTime / 1.0))
        : easeOutCubic(Math.min(1, localTime / 0.72));

  const portrait = h > w;
  const padX = Math.round(w * 0.075);
  const contentTop = Math.round(h * (portrait ? 0.12 : 0.135));
  const contentW = w - padX * 2;
  const isNight = atmosphere === 'night-sea';

  // Camera motion rig
  ctx.save();
  let scale = 1;
  let tx = 0;
  if (scene.cameraMove === 'push-in') scale = 1 + p * 0.032;
  else if (scene.cameraMove === 'zoom-out') scale = 1.036 - p * 0.036;
  else if (scene.cameraMove === 'pan-right') tx = (p - 0.5) * -14;
  else if (scene.cameraMove === 'pan-left') tx = (p - 0.5) * 14;
  ctx.translate(w / 2 + tx, h / 2);
  ctx.scale(scale, scale);
  ctx.translate(-w / 2, -h / 2);

  if (scene.layout === 'title-card') {
    if (compassOverlay) {
      drawCompassRose(
        ctx,
        w * (portrait ? 0.5 : 0.24),
        h * (portrait ? 0.3 : 0.39),
        Math.min(w, h) * 0.24 * (compassCfg?.scale ?? 1),
        compassCfg?.color || theme.accent,
        globalTime * (compassCfg?.spinSpeed ?? 1),
        compassCfg?.opacity ?? 0.2,
        compassCfg?.labelColor
      );
    }

    const tt = { ...DEFAULT_TITLE_TEXT_PROPS, ...titleTextCfg };
    const headlineSize = Math.round(Math.min(w, h) * (portrait ? 0.088 : 0.1) * tt.scale);
    const maxTitleW = isNight && !portrait ? contentW * 0.6 : contentW * 0.88;
    const tPadX = padX + tt.offsetX;
    ctx.font = `700 ${headlineSize}px "Space Grotesk", system-ui, sans-serif`;
    ctx.textBaseline = 'top';
    const lines = wrapTextLines(ctx, scene.headline, maxTitleW, 2);
    const totalH = lines.length * headlineSize * 1.06;
    const startY = Math.round(h * (isNight ? 0.37 : 0.42) - totalH / 2 + tt.offsetY);

    const wipeP = easeOutCubic(Math.min(1, localTime / 0.72));
    ctx.save();
    ctx.beginPath();
    ctx.rect(tPadX - 12, startY - 38, maxTitleW + 40, totalH + 64);
    ctx.clip();

    // Accent bar + moving specular flare
    ctx.fillStyle = tt.ruleColor || theme.accent;
    ctx.fillRect(tPadX, startY - 22, Math.round(92 * wipeP), 4.5);

    ctx.shadowColor = tt.shadowColor || (theme.isDark ? 'rgba(0,0,0,0.72)' : 'rgba(0,0,0,0)');
    ctx.shadowBlur = theme.isDark ? 22 : 0;
    ctx.fillStyle = tt.color || theme.text;
    lines.forEach((l, i) => {
      ctx.fillText(l, tPadX, startY + i * headlineSize * 1.04 + (1 - wipeP) * 44);
    });
    ctx.restore();

    // Minimal subtitle accent (keeps hero uncluttered & motion-led!)
    const subAlpha = easeOutCubic(Math.max(0, Math.min(1, (localTime - 0.35) / 0.5)));
    ctx.globalAlpha = subAlpha;
    const subSize = Math.round(Math.min(w, h) * 0.026);
    ctx.font = `400 ${subSize}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillStyle = tt.sublineColor || theme.muted;
    ctx.fillText(scene.subline, tPadX, startY + totalH + 18, maxTitleW);

    // Compact theme lockup pill
    const chipY = startY + totalH + 58;
    const chipText = `${storyboard.selectedThemeTitle.toUpperCase()}  ·  ${storyboard.selectedType.toUpperCase()}`;
    ctx.font = `600 12px "JetBrains Mono", monospace`;
    const chipW = ctx.measureText(chipText).width + 24;
    roundedRect(ctx, padX, chipY, chipW, 28, 999);
    ctx.fillStyle = hexToRgba(theme.accent, 0.16);
    ctx.fill();
    ctx.strokeStyle = hexToRgba(theme.accent, 0.48);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = theme.accent;
    ctx.textBaseline = 'middle';
    ctx.fillText(chipText, padX + 12, chipY + 14);
  } else if (scene.layout === 'diagram-flow') {
    if (compassOverlay) {
      drawCompassRose(ctx, w * 0.88, h * 0.25, Math.min(w, h) * 0.1, theme.accent, globalTime, 0.18);
    }

    const afterHead = drawMotionHeader(
      ctx,
      padX,
      contentTop,
      contentW * 0.82,
      scene.headline,
      scene.subline,
      theme,
      localTime,
      portrait
    );

    const nodes =
      scene.diagramNodes && scene.diagramNodes.length >= 2
        ? scene.diagramNodes
        : [
            { id: 'n1', label: 'Origin', sublabel: 'Launch point', kind: 'source' as const },
            { id: 'n2', label: 'Passage', sublabel: 'Main route', kind: 'process' as const },
            { id: 'n3', label: 'Hazard', sublabel: 'Key obstacle', kind: 'store' as const },
            { id: 'n4', label: 'Target', sublabel: 'Destination', kind: 'output' as const },
          ];
    const edges =
      scene.diagramEdges && scene.diagramEdges.length
        ? scene.diagramEdges
        : nodes.slice(0, -1).map((n, i) => ({
            from: n.id,
            to: nodes[i + 1].id,
            label: '',
          }));

    const diagH = h * 0.42;
    const areaW = contentW;
    const positions = new Map<string, { x: number; y: number; w: number; h: number }>();

    // Determine which node is "currently active" as motion progress advances across the beat!
    const activeNodeIdx = Math.min(
      nodes.length - 1,
      Math.floor(Math.max(0, (localTime - 0.5) / Math.max(0.8, (durationSec - 1.2) / nodes.length)))
    );

    if (portrait) {
      const boxW = Math.min(contentW * 0.86, 440);
      const boxH = Math.min(104, (diagH - (nodes.length - 1) * 34) / nodes.length);
      nodes.forEach((n, i) => {
        positions.set(n.id, { x: (w - boxW) / 2, y: afterHead + 22 + i * (boxH + 34), w: boxW, h: boxH });
      });
    } else {
      const gap = Math.max(46, Math.round(areaW * 0.068)); // generous gap so edge labels never clip!
      const boxW = Math.min(220, Math.floor((areaW - gap * (nodes.length - 1)) / nodes.length));
      const totalRowW = nodes.length * boxW + (nodes.length - 1) * gap;
      const startX = (w - totalRowW) / 2;
      const boxH = 152;
      const midY = afterHead + 34 + (diagH - 34) / 2 - boxH / 2;
      nodes.forEach((n, i) => {
        positions.set(n.id, { x: startX + i * (boxW + gap), y: midY, w: boxW, h: boxH });
      });
    }

    // Animated Bezier sea-route connectors + glowing light pulse + clean pill edge labels ABOVE line
    edges.forEach((edge, i) => {
      const fromPos = positions.get(edge.from);
      const toPos = positions.get(edge.to);
      if (!fromPos || !toPos) return;
      const edgeP = easeOutCubic(Math.max(0, Math.min(1, (localTime - 0.45 - i * 0.35) / 0.55)));
      if (edgeP <= 0) return;

      const x1 = portrait ? fromPos.x + fromPos.w / 2 : fromPos.x + fromPos.w + 4;
      const y1 = portrait ? fromPos.y + fromPos.h + 4 : fromPos.y + fromPos.h / 2;
      const x2 = portrait ? toPos.x + toPos.w / 2 : toPos.x - 4;
      const y2 = portrait ? toPos.y - 4 : toPos.y + toPos.h / 2;
      const curX = x1 + (x2 - x1) * edgeP;
      const curY = y1 + (y2 - y1) * edgeP;

      ctx.save();
      ctx.strokeStyle = i < activeNodeIdx ? theme.accent : theme.accentAlt;
      ctx.lineWidth = 2.4;
      ctx.setLineDash([7, 5]);
      ctx.lineDashOffset = -globalTime * 18; // marching dash motion!
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(curX, curY);
      ctx.stroke();
      ctx.setLineDash([]);

      // Arrowhead
      if (edgeP > 0.85) {
        ctx.fillStyle = i < activeNodeIdx ? theme.accent : theme.accentAlt;
        ctx.beginPath();
        if (portrait) {
          ctx.moveTo(x2, y2);
          ctx.lineTo(x2 - 6, y2 - 10);
          ctx.lineTo(x2 + 6, y2 - 10);
        } else {
          ctx.moveTo(x2, y2);
          ctx.lineTo(x2 - 10, y2 - 6);
          ctx.lineTo(x2 - 10, y2 + 6);
        }
        ctx.closePath();
        ctx.fill();
      }

      // Travelling energy pulse orb along connector
      if (edgeP >= 1) {
        const pulseT = (globalTime * 0.9 + i * 0.35) % 1;
        const bx = x1 + (x2 - x1) * pulseT;
        const by = y1 + (y2 - y1) * pulseT;
        const pg = ctx.createRadialGradient(bx, by, 1, bx, by, 12);
        pg.addColorStop(0, theme.accent);
        pg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = pg;
        ctx.beginPath();
        ctx.arc(bx, by, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(bx, by, 3, 0, Math.PI * 2);
        ctx.fill();
      }

      // Non-overlapping compact pill label cleanly ABOVE the connector!
      if (edge.label && edgeP > 0.7 && !portrait) {
        const shortLbl = edge.label.split(' ').slice(0, 2).join(' ').slice(0, 12);
        ctx.font = `600 10.5px "JetBrains Mono", monospace`;
        const lw = ctx.measureText(shortLbl).width + 14;
        const lx = (x1 + x2) / 2 - lw / 2;
        const ly = (y1 + y2) / 2 - 30;
        roundedRect(ctx, lx, ly, lw, 20, 6);
        ctx.fillStyle = theme.pillBg;
        ctx.fill();
        ctx.strokeStyle = hexToRgba(theme.accentAlt, 0.38);
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = theme.accentAlt;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(shortLbl, (x1 + x2) / 2, ly + 10);
      }
      ctx.restore();
    });

    // Translucent dark-glass component nodes with animated vector icons & active sonar highlight
    nodes.forEach((n, i) => {
      const pos = positions.get(n.id);
      if (!pos) return;
      const np = easeOutCubic(Math.max(0, Math.min(1, (localTime - 0.12 - i * 0.25) / 0.52)));
      if (np <= 0) return;
      const isActive = i === activeNodeIdx;
      const oy = (1 - np) * 18;

      ctx.save();
      ctx.globalAlpha = np;

      // Active node expanding sonar ring behind card
      if (isActive) {
        const ringP = (globalTime * 0.85) % 1;
        roundedRect(
          ctx,
          pos.x - ringP * 10,
          pos.y + oy - ringP * 10,
          pos.w + ringP * 20,
          pos.h + ringP * 20,
          16
        );
        ctx.strokeStyle = hexToRgba(theme.accent, (1 - ringP) * 0.52);
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      drawGlassCard(ctx, pos.x, pos.y + oy, pos.w, pos.h, 14, theme, isActive);

      // Animated vector icon badge
      const iconColor = isActive ? theme.accent : theme.accentAlt;
      drawNodeIcon(ctx, pos.x + 30, pos.y + oy + 32, 13, i, iconColor, globalTime);

      // Step counter tag
      ctx.font = `600 10.5px "JetBrains Mono", monospace`;
      ctx.fillStyle = iconColor;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(`0${i + 1}`, pos.x + pos.w - 18, pos.y + oy + 32);

      // Title
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.font = `700 ${Math.round(Math.min(pos.w, pos.h) * (portrait ? 0.22 : 0.13))}px "Space Grotesk", sans-serif`;
      ctx.fillStyle = theme.text;
      ctx.fillText(n.label, pos.x + 18, pos.y + oy + 62, pos.w - 36);

      if (n.sublabel) {
        ctx.font = `400 ${Math.round(Math.min(pos.w, pos.h) * (portrait ? 0.13 : 0.088))}px "Plus Jakarta Sans", sans-serif`;
        ctx.fillStyle = theme.muted;
        wrapTextLines(ctx, n.sublabel, pos.w - 36, 2).forEach((line, li) => {
          ctx.fillText(line, pos.x + 18, pos.y + oy + 92 + li * 18);
        });
      }

      // Live animated bottom fill meter inside active node
      if (isActive) {
        const seg = (durationSec - 1.2) / nodes.length;
        const fillP = Math.max(0.1, Math.min(1, ((localTime - 0.5) - i * seg) / Math.max(0.5, seg)));
        ctx.fillStyle = hexToRgba(theme.accent, 0.22);
        ctx.fillRect(pos.x + 18, pos.y + oy + pos.h - 14, pos.w - 36, 3);
        ctx.fillStyle = theme.accent;
        ctx.fillRect(pos.x + 18, pos.y + oy + pos.h - 14, (pos.w - 36) * fillP, 3);
      }

      ctx.restore();
    });
  } else if (scene.layout === 'key-points') {
    // Upgraded: visual horizontal telemetry cards with live radial gauge & icon motion!
    const afterHead = drawMotionHeader(
      ctx,
      padX,
      contentTop,
      contentW * 0.78,
      scene.headline,
      scene.subline,
      theme,
      localTime,
      portrait
    );

    const bullets = scene.bullets && scene.bullets.length ? scene.bullets : [scene.subline];
    const cols = portrait ? 1 : Math.min(3, bullets.length);
    const gap = 22;
    const cardW = (contentW * (isNight && !portrait ? 0.88 : 1) - gap * (cols - 1)) / cols;
    const cardH = portrait ? 102 : 206;
    const topY = afterHead + 34;

    bullets.slice(0, 3).forEach((b, idx) => {
      const bp = easeOutCubic(Math.max(0, Math.min(1, (localTime - 0.2 - idx * 0.28) / 0.58)));
      if (bp <= 0) return;

      const x = portrait ? padX : padX + idx * (cardW + gap);
      const y = (portrait ? topY + idx * (cardH + 16) : topY) + (1 - bp) * 20;
      const highlight = idx === Math.floor((localTime * 0.4) % bullets.length);

      ctx.save();
      ctx.globalAlpha = bp;
      drawGlassCard(ctx, x, y, cardW, cardH, 16, theme, highlight);

      // Animated circular gauge meter / waveform graphic at top of each visual tile
      const cx = x + (portrait ? 54 : 52);
      const cy = y + (portrait ? cardH / 2 : 58);
      const rad = 26;
      ctx.strokeStyle = hexToRgba(theme.text, 0.14);
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.stroke();

      const arcSweep = (0.35 + idx * 0.22) * Math.PI * 2 * easeOutCubic(Math.min(1, (localTime - 0.35) / 1.1));
      ctx.strokeStyle = idx % 2 === 0 ? theme.accent : theme.accentAlt;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, -Math.PI / 2, -Math.PI / 2 + arcSweep);
      ctx.stroke();

      drawNodeIcon(ctx, cx, cy, 11, idx, idx % 2 === 0 ? theme.accent : theme.accentAlt, globalTime);

      // Concise animated equalizer bars on landscape tiles
      if (!portrait) {
        const bxStart = x + cardW - 64;
        for (let bi = 0; bi < 4; bi++) {
          const bh = 8 + (0.5 + 0.5 * Math.sin(globalTime * (3 + bi) + idx)) * 24;
          ctx.fillStyle = hexToRgba(idx % 2 === 0 ? theme.accent : theme.accentAlt, 0.65);
          ctx.fillRect(bxStart + bi * 11, y + 72 - bh, 6, bh);
        }
      }

      const textX = portrait ? x + 98 : x + 24;
      const textY = portrait ? y + cardH / 2 : y + 114;
      ctx.font = `600 ${Math.round(Math.min(w, h) * 0.025)}px "Space Grotesk", sans-serif`;
      ctx.fillStyle = theme.text;
      ctx.textBaseline = portrait ? 'middle' : 'top';
      wrapTextLines(ctx, b, cardW - (portrait ? 120 : 48), 3).forEach((line, li) => {
        ctx.fillText(line, textX, textY + li * 26);
      });

      ctx.restore();
    });
  } else if (scene.layout === 'comparison') {
    const afterHead = drawMotionHeader(
      ctx,
      padX,
      contentTop,
      contentW * 0.82,
      scene.headline,
      scene.subline,
      theme,
      localTime,
      portrait
    );

    const areaW = isNight && !portrait ? contentW * 0.84 : contentW;
    const gap = 28;
    const colW = portrait ? contentW : (areaW - gap) / 2;
    const colH = portrait ? 200 : 280;
    const top = afterHead + 28;

    const leftData = scene.comparisonLeft ?? { label: 'Side A', points: ['Agility', 'Stealth', 'Speed'] };
    const rightData = scene.comparisonRight ?? { label: 'Side B', points: ['Armor', 'Firepower', 'Control'] };

    const drawSide = (
      x: number,
      y: number,
      data: { label: string; points: string[] },
      color: string,
      delay: number,
      barSeed: number
    ) => {
      const cp = easeOutCubic(Math.max(0, Math.min(1, (localTime - delay) / 0.58)));
      if (cp <= 0) return;
      ctx.save();
      ctx.globalAlpha = cp;
      drawGlassCard(ctx, x, y + (1 - cp) * 18, colW, colH, 16, theme, barSeed > 0);

      ctx.font = `600 13px "JetBrains Mono", monospace`;
      ctx.fillStyle = color;
      ctx.textBaseline = 'top';
      ctx.fillText(data.label.toUpperCase(), x + 26, y + (1 - cp) * 18 + 26);

      // Animated motion power bars paired with each point!
      data.points.slice(0, 3).forEach((pt, idx) => {
        const py = y + (1 - cp) * 18 + 72 + idx * (portrait ? 38 : 62);
        ctx.font = `500 ${Math.round(Math.min(w, h) * 0.022)}px "Plus Jakarta Sans", sans-serif`;
        ctx.fillStyle = theme.text;
        ctx.fillText(pt, x + 26, py, colW - 52);

        const meterY = py + 26;
        const meterW = colW - 52;
        const fillRatio = (0.55 + seededRand(barSeed + idx * 4.3) * 0.4) * easeOutCubic(Math.min(1, (localTime - delay - 0.25 - idx * 0.15) / 0.8));
        ctx.fillStyle = hexToRgba(theme.text, 0.12);
        roundedRect(ctx, x + 26, meterY, meterW, 6, 999);
        ctx.fill();
        ctx.fillStyle = color;
        roundedRect(ctx, x + 26, meterY, meterW * fillRatio, 6, 999);
        ctx.fill();
      });
      ctx.restore();
    };

    drawSide(padX, top, leftData, theme.accentAlt, 0.2, 1.5);
    drawSide(
      portrait ? padX : padX + colW + gap,
      portrait ? top + colH + 20 : top,
      rightData,
      theme.accent,
      0.55,
      9.2
    );

    // Animated VS badge on center seam
    if (!portrait) {
      const vx = padX + colW + gap / 2;
      const vy = top + colH / 2;
      ctx.save();
      ctx.fillStyle = theme.pillBg;
      ctx.strokeStyle = theme.accent;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(vx, vy, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = theme.text;
      ctx.font = `700 12px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('VS', vx, vy);
      ctx.restore();
    }
  } else if (scene.layout === 'code-focus') {
    const afterHead = drawMotionHeader(ctx, padX, contentTop, contentW, scene.headline, scene.subline, theme, localTime, portrait);
    const codeTop = afterHead + 22;
    const codeH = h * 0.44;
    drawGlassCard(ctx, padX, codeTop, contentW, codeH, 14, theme, false);

    // Window dots
    ['#E05A54', '#E9AD52', '#43D3A6'].forEach((dot, i) => {
      ctx.fillStyle = dot;
      ctx.beginPath();
      ctx.arc(padX + 24 + i * 16, codeTop + 20, 4.5, 0, Math.PI * 2);
      ctx.fill();
    });

    const lines = (scene.codeSnippet || '// Source excerpt').split('\n').slice(0, 9);
    const activeLine = Math.min(lines.length - 1, Math.max(0, scene.codeHighlightLine ?? 1));
    const lineH = Math.min(34, Math.floor((codeH - 58) / Math.max(1, lines.length)));

    lines.forEach((line, idx) => {
      const ly = codeTop + 44 + idx * lineH;
      if (idx === activeLine) {
        ctx.fillStyle = hexToRgba(theme.accent, 0.2);
        ctx.fillRect(padX + 10, ly - 4, contentW - 20, lineH);
        ctx.fillStyle = theme.accent;
        ctx.fillRect(padX + 10, ly - 4, 3, lineH);
      }
      ctx.font = `400 ${Math.round(lineH * 0.5)}px "JetBrains Mono", monospace`;
      ctx.fillStyle = hexToRgba(theme.muted, 0.65);
      ctx.fillText(String(idx + 1).padStart(2, '0'), padX + 26, ly + 4);
      ctx.fillStyle = idx === activeLine ? '#FFFFFF' : theme.text;
      ctx.fillText(line.slice(0, 72), padX + 64, ly + 4);
    });
  } else if (scene.layout === 'quote-stat') {
    const statVal = scene.statValue || scene.headline;
    const statLbl = scene.statLabel || scene.subline;
    ctx.globalAlpha = easeOutCubic(Math.min(1, localTime / 0.55));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const big = Math.round(Math.min(w, h) * 0.13);
    ctx.font = `700 ${big}px "Space Grotesk", sans-serif`;
    ctx.fillStyle = theme.accent;
    ctx.fillText(statVal, w / 2, h * 0.4);
    ctx.font = `500 ${Math.round(Math.min(w, h) * 0.03)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillStyle = theme.text;
    wrapTextLines(ctx, statLbl, contentW * 0.78, 2).forEach((l, i) => {
      ctx.fillText(l, w / 2, h * 0.54 + i * 38);
    });
    ctx.textAlign = 'left';
  } else if (scene.layout === 'image-showcase') {
    const afterHead = drawMotionHeader(ctx, padX, contentTop, contentW, scene.headline, scene.subline, theme, localTime, portrait);
    const frameTop = afterHead + 18;
    const frameH = h * 0.46;
    roundedRect(ctx, padX, frameTop, contentW, frameH, 14);
    ctx.save();
    ctx.clip();
    const img = scene.imageResourceId ? images.get(scene.imageResourceId) : undefined;
    if (img && img.complete && img.naturalWidth > 0) {
      const ratio = Math.max(contentW / img.naturalWidth, frameH / img.naturalHeight);
      const drawW = img.naturalWidth * ratio * (1 + p * 0.05);
      const drawH = img.naturalHeight * ratio * (1 + p * 0.05);
      ctx.drawImage(img, padX + (contentW - drawW) / 2, frameTop + (frameH - drawH) / 2, drawW, drawH);
    } else {
      ctx.fillStyle = theme.surface;
      ctx.fillRect(padX, frameTop, contentW, frameH);
    }
    ctx.restore();
    roundedRect(ctx, padX, frameTop, contentW, frameH, 14);
    ctx.strokeStyle = hexToRgba(theme.accent, 0.45);
    ctx.lineWidth = 1.5;
    ctx.stroke();
  } else {
    // closing-cta with rotating emblem lockup
    if (compassOverlay) {
      drawCompassRose(ctx, w * (portrait ? 0.5 : 0.25), h * 0.42, Math.min(w, h) * 0.26, theme.accent, globalTime, 0.22);
    }

    const leftAlign = isNight && !portrait;
    ctx.textAlign = leftAlign ? 'left' : 'center';
    ctx.textBaseline = 'middle';
    const txPos = leftAlign ? padX : w / 2;
    const alpha = easeOutCubic(Math.min(1, localTime / 0.58));
    ctx.globalAlpha = alpha;

    ctx.fillStyle = theme.accent;
    ctx.fillRect(leftAlign ? padX : w / 2 - 42, h * 0.3, 84, 4);

    const hSize = Math.round(Math.min(w, h) * 0.072);
    ctx.font = `700 ${hSize}px "Space Grotesk", sans-serif`;
    ctx.fillStyle = theme.text;
    const maxW = leftAlign ? contentW * 0.58 : contentW * 0.85;
    wrapTextLines(ctx, scene.headline, maxW, 2).forEach((l, i) => {
      ctx.fillText(l, txPos, h * 0.4 + i * hSize * 1.1);
    });

    ctx.font = `400 ${Math.round(Math.min(w, h) * 0.025)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillStyle = theme.muted;
    wrapTextLines(ctx, scene.subline, maxW, 2).forEach((l, i) => {
      ctx.fillText(l, txPos, h * 0.54 + i * 34);
    });

    ctx.font = `600 13px "JetBrains Mono", monospace`;
    ctx.fillStyle = theme.accent;
    ctx.fillText('SNOW STUDIO', txPos, h * 0.65);
    ctx.textAlign = 'left';
  }

  ctx.restore();
}

/**
 * Draws an editor-only bounding box, glowing rim trace, corner handles, and component tag
 * directly on the live preview canvas when a layer is selected (hidden during MP4 export!).
 */
function drawLayerSelectionHighlight(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  layer: Exclude<HighlightLayerId, null>,
  activeScene: StoryboardScene,
  fx: SceneFxOptions,
  t: number,
  atmosphere: Exclude<AtmosphereMode, 'auto'>
) {
  if (atmosphere !== 'night-sea') return;

  const isHero = activeScene.layout === 'title-card' || activeScene.layout === 'closing-cta';
  const horizonY = Math.round(h * (isHero ? 0.67 : 0.74));
  const pulse = 0.72 + Math.sin(t * 4.5) * 0.25;

  const lockedTag = fx.selectedLayerLocked ? ' [LOCKED]' : '';

  const drawBox = (x: number, y: number, bw: number, bh: number, label: string, color: string) => {
    const drawColor = fx.selectedLayerLocked ? '#E07A5F' : color;
    ctx.save();
    // Soft tinted interior highlight
    ctx.fillStyle = hexToRgba(drawColor, 0.08);
    ctx.fillRect(x, y, bw, bh);

    // Solid frame when locked, marching dashed frame when unlocked
    ctx.strokeStyle = hexToRgba(drawColor, pulse);
    ctx.lineWidth = fx.selectedLayerLocked ? 2.4 : 2.2;
    if (!fx.selectedLayerLocked) {
      ctx.setLineDash([8, 6]);
      ctx.lineDashOffset = -t * 22;
    }
    ctx.strokeRect(x, y, bw, bh);
    ctx.setLineDash([]);

    // Corner anchor handles
    ctx.fillStyle = drawColor;
    for (const [hx, hy] of [
      [x, y],
      [x + bw, y],
      [x, y + bh],
      [x + bw, y + bh],
    ]) {
      ctx.fillRect(hx - 4, hy - 4, 8, 8);
    }

    // Floating component tag pill
    const fullLabel = `${label}${lockedTag}`;
    ctx.font = '700 12px "JetBrains Mono", monospace';
    const tw = ctx.measureText(fullLabel).width + 16;
    const tx = Math.max(8, Math.min(w - tw - 8, x));
    const ty = Math.max(8, y - 26);
    roundedRect(ctx, tx, ty, tw, 22, 5);
    ctx.fillStyle = drawColor;
    ctx.fill();
    ctx.fillStyle = '#071019';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(fullLabel, tx + 8, ty + 11);
    ctx.restore();
  };

  if (layer === 'waves') {
    const wavesP = { ...DEFAULT_WAVES_PROPS, ...fx.waves };
    const midWaveY = horizonY + (isHero ? 36 : 26);
    // Highlight the full ocean wave zone
    drawBox(8, horizonY - 2, w - 16, h - horizonY - 6, `<OceanWaves amp={${wavesP.amplitude.toFixed(1)}} spd={${wavesP.speed.toFixed(1)}} />`, '#57C4D8');
    // Glowing crest trace following the LIVE wave height & speed!
    ctx.save();
    ctx.strokeStyle = '#7CE8FA';
    ctx.lineWidth = 3;
    ctx.shadowColor = '#57C4D8';
    ctx.shadowBlur = 12;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 12) {
      const yy = waveY(x, midWaveY + 12, 8.5 * wavesP.amplitude, 0.011, 1.35 * wavesP.speed, t, 1.2);
      if (x === 0) ctx.moveTo(x, yy);
      else ctx.lineTo(x, yy);
    }
    ctx.stroke();
    ctx.restore();
  } else if (layer === 'ship') {
    const sp = { ...DEFAULT_SHIP_PROPS, ...fx.ship };
    const shipX = w * sp.xPercent + Math.sin(t * 0.16 * sp.speed) * 24;
    const midWaveY = horizonY + (isHero ? 36 : 26);
    const s = (Math.min(w, h) / 720) * (isHero ? 1.12 : 0.85) * sp.scale;
    const bw = 240 * s;
    const bh = 205 * s;
    drawBox(
      shipX - bw / 2,
      midWaveY - bh + 28 * s,
      bw,
      bh,
      `<PirateShip masts={${sp.masts}} scale={${sp.scale.toFixed(1)}} />`,
      '#E9AD52'
    );
  } else if (layer === 'moon') {
    const mp = { ...DEFAULT_MOON_PROPS, ...fx.moon };
    const mx = w * mp.xPercent;
    const my = h * mp.yPercent;
    const mr = Math.min(w, h) * (isHero ? 0.088 : 0.068) * mp.scale;
    const pad = mr * 1.35;
    drawBox(mx - pad, my - pad, pad * 2, pad * 2, `<Moon phase="${mp.phase}" scale={${mp.scale.toFixed(1)}} />`, '#DCEAF4');
  } else if (layer === 'lighthouse') {
    const lp = { ...DEFAULT_LIGHTHOUSE_PROPS, ...fx.lighthouse };
    const lx = w * lp.xPercent;
    const bw = w * 0.28;
    const bh = 110;
    drawBox(lx - w * 0.11, horizonY - 82, bw, bh, `<Lighthouse speed={${lp.beamSpeed.toFixed(1)}} />`, '#F2C14E');
  } else if (layer === 'compass') {
    const portrait = h > w;
    const cx = w * (portrait ? 0.5 : 0.24);
    const cy = h * (portrait ? 0.3 : 0.39);
    const r = Math.min(w, h) * 0.26 * (fx.compass?.scale ?? 1);
    drawBox(cx - r, cy - r, r * 2, r * 2, '<CompassRose />', '#5BC092');
  } else if (layer === 'stars') {
    const sp = { ...DEFAULT_STARS_PROPS, ...fx.stars };
    drawBox(14, 14, w - 28, horizonY * 0.62, `<Stars count={${sp.count}} />`, '#A8C7E8');
  } else if (layer === 'text') {
    const tt = { ...DEFAULT_TITLE_TEXT_PROPS, ...fx.titleText };
    const tx = w * 0.075 + tt.offsetX;
    const ty = h * (isHero ? 0.24 : 0.12) + tt.offsetY;
    drawBox(tx, ty, w * 0.56, h * (isHero ? 0.28 : 0.16), '<TitleText />', '#F5D08A');
  } else if (layer === 'caption') {
    const capH = Math.round(Math.min(w, h) * 0.082);
    const capY = h - Math.round(Math.min(w, h) * 0.088) - capH;
    drawBox(w * 0.16, capY, w * 0.68, capH, '<Captions />', '#5BC092');
  } else if (layer === 'background') {
    drawBox(10, 10, w - 20, h - 20, '<BackgroundTheme />', '#7AA6D8');
  }
}

export interface OverlayRenderState {
  width: number;
  height: number;
  timeSec: number;
  progress: number;
  sceneIndex: number;
  scene: StoryboardScene;
  palette: StudioPalette;
  isNightSea: boolean;
}

export function renderStoryboardFrame(options: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  storyboard: Storyboard;
  currentTimeSec: number;
  images?: Map<string, HTMLImageElement>;
  showSubtitles?: boolean;
  fx?: SceneFxOptions;
  customOverlay?: (ctx: CanvasRenderingContext2D, state: OverlayRenderState) => void;
}) {
  const { ctx, width: w, height: h, storyboard, currentTimeSec } = options;
  const images = options.images ?? new Map<string, HTMLImageElement>();
  const timings = buildSceneTimings(storyboard);
  if (!timings.length) return;

  const total = timings[timings.length - 1].endSec;
  const t = Math.max(0, Math.min(total - 0.001, currentTimeSec));
  const activeTiming =
    timings.find((item) => t >= item.startSec && t < item.endSec) ?? timings[timings.length - 1];
  const localTime = Math.max(0, t - activeTiming.startSec);
  const localProgress = localTime / Math.max(0.1, activeTiming.durationSec);

  // Saved studio layers apply everywhere (watch page, player, export); live editor props win.
  const fx: SceneFxOptions = { ...(storyboard.studio?.layers as SceneFxOptions), ...options.fx };
  const pack = resolveStylePack(storyboard);
  const atmosphere = resolveAtmosphere(storyboard, fx.atmosphere);
  const baseTheme = resolveEffectiveTheme(storyboard, atmosphere, fx.palettePreset ?? 'auto');
  const theme =
    pack === 'cel-boil'
      ? { ...baseTheme, bg: '#F1E4CC', surface: '#FFF8E8', text: '#2B1E17', muted: '#5C4A3E', isDark: false }
      : baseTheme;
  const fxFactor = intensityFactor(fx.intensity ?? 'cinematic');
  const showParticles = fx.particles !== false;
  const compassP = { ...DEFAULT_COMPASS_PROPS, color: theme.accent, ...fx.compass };
  const showCompass =
    fx.compassOverlay !== false && compassP.visible && atmosphere === 'night-sea' && pack === 'none';

  const picture = scratch('picture', w, h);
  const pctx = picture.ctx;
  const content = (timing: SceneTiming, time: number) =>
    drawSceneContent(pctx, w, h, theme, storyboard, timing.scene, time, timing.durationSec, t, images, atmosphere, showCompass, compassP, fx.titleText);

  const art = storyboard.studio?.art?.[activeTiming.scene.id]?.components;
  if (art?.length) {
    pctx.fillStyle = storyboard.palette.background;
    pctx.fillRect(0, 0, w, h);
    drawComponents(pctx, art, activeTiming.scene, storyboard.palette, w, h, localTime);
    // Short dip from the background colour between scenes.
    if (activeTiming.index > 0 && localTime < 0.35 && activeTiming.scene.transition !== 'cut') {
      pctx.save();
      pctx.globalAlpha = 1 - localTime / 0.35;
      pctx.fillStyle = storyboard.palette.background;
      pctx.fillRect(0, 0, w, h);
      pctx.restore();
    }
  } else if (pack === 'arena-fps') {
    drawArenaScene(pctx, w, h, activeTiming.scene, activeTiming.index, timings.length, localTime, `${storyboard.projectTitle} ${storyboard.summary}`);
  } else {
    if (!drawPackBackdrop(pctx, pack, w, h, localTime)) {
      drawBackdrop(pctx, w, h, theme, t, activeTiming.scene, atmosphere, fxFactor, showParticles, fx);
    }
    const transDur = 0.5;
    if (activeTiming.index > 0 && localTime < transDur && activeTiming.scene.transition !== 'cut') {
      const prev = timings[activeTiming.index - 1];
      const tp = easeInOutCubic(localTime / transDur);

      pctx.save();
      pctx.globalAlpha = 1 - tp;
      content(prev, prev.durationSec - 0.05);
      pctx.restore();

      pctx.save();
      if (activeTiming.scene.transition === 'slide-left') pctx.translate((1 - tp) * w * 0.14, 0);
      else if (activeTiming.scene.transition === 'wipe-up') pctx.translate(0, (1 - tp) * h * 0.08);
      pctx.globalAlpha = tp;
      content(activeTiming, localTime);
      pctx.restore();
    } else {
      content(activeTiming, localTime);
    }
  }

  const look = resolveFx(storyboard, activeTiming.scene.id);

  if (options.customOverlay) {
    pctx.save();
    pctx.globalCompositeOperation = look.blend;
    try {
      options.customOverlay(pctx, {
        width: w,
        height: h,
        timeSec: t,
        progress: localProgress,
        sceneIndex: activeTiming.index,
        scene: activeTiming.scene,
        palette: {
          background: theme.bg,
          surface: theme.surface,
          text: theme.text,
          muted: theme.muted,
          accent: theme.accent,
          accentAlt: theme.accentAlt,
        },
        isNightSea: atmosphere === 'night-sea',
      });
    } catch {
      // swallow runtime overlay errors so editor stays responsive
    }
    pctx.restore();
  }

  const recipe = storyboard.studio?.recipes?.[activeTiming.scene.id];
  const shot = recipe
    ? shotTransform(recipe, localTime, activeTiming.durationSec, look.easing)
    : { scale: 1, x: 0, y: 0, rotate: 0, blur: 0, trail: 0 };
  composite(ctx, picture.canvas, look, shot, t, localTime, activeTiming.durationSec);
  if (pack === 'pixel-world') pixelate(ctx, w, h);

  const classic = pack === 'none' && !art?.length;
  drawVignetteAndGrain(ctx, w, h, t, classic && fx.vignette !== false, classic && fx.grain !== false, fxFactor, theme.isDark);
  if (pack !== 'arena-fps' && !art?.length) {
    drawFilmGateChrome(ctx, w, h, theme, storyboard, timings, t, activeTiming.scene, activeTiming.index);
  }
  drawLetterbox(ctx, w, h, look.letterbox);

  if (options.showSubtitles !== false) {
    const words = storyboard.studio?.words?.[activeTiming.scene.id];
    // Stored timings only apply while the narration text is unchanged.
    const current = words && words.map((x) => x.w).join(' ') === activeTiming.scene.narration.trim().split(/\s+/).join(' ');
    if (current && storyboard.studio?.karaoke !== false) {
      drawKaraoke(ctx, w, h, words, localTime, {
        activeColor: '#E9AD52',
        textColor: '#F7FAFC',
        pillColor: '#050D18',
        borderColor: '#E9AD52',
        ...fx.captions,
      });
    } else {
      drawSubtitles(ctx, w, h, theme, activeTiming.scene, localProgress);
    }
  }

  // Editor-only real-time component highlight (omitted automatically when exporting MP4!)
  if (fx.selectedLayer) {
    drawLayerSelectionHighlight(
      ctx,
      w,
      h,
      fx.selectedLayer,
      activeTiming.scene,
      fx,
      t,
      atmosphere
    );
  }
}
