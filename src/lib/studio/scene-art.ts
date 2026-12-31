/** Draws a scene from its AI-written components, through the sandbox. */
import type { StoryboardScene, StudioPalette } from '../schemas';
import { compileDraw, type Draw } from './sandbox';

export interface ArtComponent {
  name: string;
  code: string;
  hidden?: boolean;
}

// Only these reach scene code. No canvas element, no image or filter URLs, no pixel reads.
const METHODS = [
  'save', 'restore', 'translate', 'rotate', 'scale', 'transform', 'beginPath', 'closePath', 'moveTo', 'lineTo',
  'quadraticCurveTo', 'bezierCurveTo', 'arc', 'arcTo', 'ellipse', 'rect', 'roundRect', 'fill', 'stroke', 'clip',
  'fillRect', 'strokeRect', 'clearRect', 'fillText', 'strokeText', 'measureText', 'setLineDash',
  'createLinearGradient', 'createRadialGradient', 'createConicGradient',
] as const;
const PROPS = [
  'fillStyle', 'strokeStyle', 'lineWidth', 'lineCap', 'lineJoin', 'lineDashOffset', 'globalAlpha',
  'globalCompositeOperation', 'font', 'textAlign', 'textBaseline', 'shadowColor', 'shadowBlur',
  'shadowOffsetX', 'shadowOffsetY',
] as const;

const FONT = '"Inter Tight", "Plus Jakarta Sans", system-ui, sans-serif';

function facade(ctx: CanvasRenderingContext2D) {
  const target = ctx as unknown as Record<string, unknown>;
  const safe: Record<string, unknown> = {};
  for (const name of METHODS) safe[name] = (target[name] as (...a: unknown[]) => unknown)?.bind(ctx);
  for (const prop of PROPS) {
    Object.defineProperty(safe, prop, {
      get: () => target[prop],
      set: (v) => {
        target[prop] = v;
      },
    });
  }
  return Object.freeze(safe);
}

interface TextOptions {
  size?: number;
  maxWidth?: number;
  maxLines?: number;
  align?: CanvasTextAlign;
  color?: string;
  weight?: number;
  alpha?: number;
}

function helpers(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
  return {
    clamp,
    lerp: (a: number, b: number, t: number) => a + (b - a) * t,
    easeOut: (t: number) => 1 - (1 - clamp(t)) ** 3,
    easeInOut: (t: number) => (clamp(t) < 0.5 ? 4 * clamp(t) ** 3 : 1 - (-2 * clamp(t) + 2) ** 3 / 2),
    spring: (t: number) => 1 - Math.exp(-6 * clamp(t)) * Math.cos(10 * clamp(t)),
    rand: (seed: number) => {
      const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
      return x - Math.floor(x);
    },
    /** Wrapped text that always fits its width. Returns the height used. */
    text: (value: unknown, x: number, y: number, o: TextOptions = {}) => {
      const size = clamp(o.size ?? 32, 8, Math.min(w, h) * 0.3);
      const maxWidth = clamp(o.maxWidth ?? w * 0.8, 40, w);
      ctx.save();
      ctx.font = `${o.weight ?? 700} ${size}px ${FONT}`;
      ctx.textAlign = o.align ?? 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = o.color ?? '#FFFFFF';
      ctx.globalAlpha *= clamp(o.alpha ?? 1);
      const lines: string[] = [];
      let line = '';
      for (const word of String(value ?? '').split(/\s+/)) {
        const next = line ? `${line} ${word}` : word;
        if (line && ctx.measureText(next).width > maxWidth) {
          lines.push(line);
          line = word;
        } else line = next;
      }
      if (line) lines.push(line);
      const shown = lines.slice(0, o.maxLines ?? 3);
      shown.forEach((l, i) => ctx.fillText(l, x, y + i * size * 1.15, maxWidth));
      ctx.restore();
      return shown.length * size * 1.15;
    },
  };
}

const cache = new Map<string, Draw | null>();

function compiled(code: string): Draw | null {
  let draw = cache.get(code);
  if (draw === undefined) {
    try {
      draw = compileDraw(code);
    } catch (err) {
      console.error(err instanceof Error ? err.message : err);
      draw = null;
    }
    if (cache.size > 200) cache.clear();
    cache.set(code, draw);
  }
  return draw;
}

export function sceneState(scene: StoryboardScene, palette: StudioPalette, w: number, h: number, time: number) {
  const duration = Math.max(4, scene.durationSec);
  return {
    w,
    h,
    t: time,
    d: duration,
    p: Math.max(0, Math.min(1, time / duration)),
    headline: scene.headline,
    subline: scene.subline,
    kicker: scene.kicker,
    bullets: [...(scene.bullets || [])],
    stat: scene.statValue || '',
    statLabel: scene.statLabel || '',
    nodes: (scene.diagramNodes || []).map((n) => ({ label: n.label, sublabel: n.sublabel || '' })),
    left: { label: scene.comparisonLeft?.label || '', points: [...(scene.comparisonLeft?.points || [])] },
    right: { label: scene.comparisonRight?.label || '', points: [...(scene.comparisonRight?.points || [])] },
    palette: {
      bg: palette.background,
      surface: palette.surface,
      text: palette.text,
      muted: palette.muted,
      accent: palette.accent,
      accentAlt: palette.accentAlt,
    },
  };
}

/** Returns the names of components that failed to draw. */
export function drawComponents(
  ctx: CanvasRenderingContext2D,
  components: ArtComponent[],
  scene: StoryboardScene,
  palette: StudioPalette,
  w: number,
  h: number,
  time: number
): string[] {
  const safe = facade(ctx);
  const failed: string[] = [];
  for (const component of components) {
    if (component.hidden) continue;
    const draw = compiled(component.code);
    ctx.save();
    try {
      if (!draw) throw new Error('invalid');
      const state = { ...sceneState(scene, palette, w, h, time), ...helpers(ctx, w, h) };
      draw(safe, state);
    } catch {
      failed.push(component.name);
    }
    ctx.restore();
  }
  return failed;
}
