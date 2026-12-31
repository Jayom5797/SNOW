import { z } from 'zod';

/** Everything the v2 studio saves. It travels inside `storyboard.studio`. */

export const STYLE_PACKS = ['auto', 'none', 'paper-cut', 'pixel-world', 'cel-boil', 'arena-fps'] as const;
export type StylePackId = (typeof STYLE_PACKS)[number];

export const EASINGS = ['linear', 'ease-out', 'spring', 'cine', 'hold-snap'] as const;
export type EasingId = (typeof EASINGS)[number];

export const BLEND_MODES = ['source-over', 'screen', 'overlay', 'multiply', 'lighter'] as const;

export const RECIPE_IDS = [
  'push-in-reveal',
  'whip-match-cut',
  'anticipation-pop',
  'rack-focus-hold',
  'dutch-drift',
  'orbit-parallax',
  'locked-editorial',
] as const;
export type RecipeId = (typeof RECIPE_IDS)[number];

const num = (min: number, max: number) => z.number().min(min).max(max);
const keyframe = z.object({
  opacity: num(0, 1),
  scale: num(0.5, 2),
  x: num(-400, 400),
  y: num(-400, 400),
  rotate: num(-30, 30),
});
export type Keyframe = z.infer<typeof keyframe>;
export const NEUTRAL_KEYFRAME: Keyframe = { opacity: 1, scale: 1, x: 0, y: 0, rotate: 0 };

export const FxSchema = z
  .object({
    glow: num(0, 1),
    glowRadius: num(2, 40),
    glowThreshold: num(0, 1),
    exposure: num(0.5, 1.5),
    contrast: num(0.5, 1.6),
    saturation: num(0, 2),
    temperature: num(-1, 1),
    tint: num(-1, 1),
    hue: num(-180, 180),
    rgbSplit: num(0, 12),
    rgbAngle: num(0, 360),
    sweep: num(0, 1),
    sweepColor: z.string().max(9),
    sweepPosition: num(0, 1),
    shake: num(0, 30),
    shakeSpeed: num(1, 30),
    motionBlur: num(0, 1),
    grain: num(0, 1),
    grainSize: num(1, 4),
    vignette: num(0, 1),
    vignetteSoftness: num(0, 1),
    vignetteColor: z.string().max(9),
    letterbox: z.enum(['off', '2.35', '16:9']),
    easing: z.enum(EASINGS),
    blend: z.enum(BLEND_MODES),
    kfStart: keyframe,
    kfEnd: keyframe,
  })
  .partial();
export type FxSettings = z.infer<typeof FxSchema>;

export const FX_DEFAULTS: Required<FxSettings> = {
  glow: 0,
  glowRadius: 14,
  glowThreshold: 0.6,
  exposure: 1,
  contrast: 1,
  saturation: 1,
  temperature: 0,
  tint: 0,
  hue: 0,
  rgbSplit: 0,
  rgbAngle: 0,
  sweep: 0,
  sweepColor: '#FFFFFF',
  sweepPosition: 0.5,
  shake: 0,
  shakeSpeed: 14,
  motionBlur: 0,
  grain: 0,
  grainSize: 2,
  vignette: 0,
  vignetteSoftness: 0.5,
  vignetteColor: '#000000',
  letterbox: 'off',
  easing: 'ease-out',
  blend: 'source-over',
  kfStart: NEUTRAL_KEYFRAME,
  kfEnd: NEUTRAL_KEYFRAME,
};

/** Subtle cinematic look applied to cinematic packs until the user changes it. */
export const CINEMATIC_FX: FxSettings = { glow: 0.3, grain: 0.25, vignette: 0.45 };

export const SfxSchema = z.object({
  whoosh: z.boolean(),
  chime: z.boolean(),
  bed: z.enum(['none', 'surf', 'pad', 'arena']),
});
export type SfxSettings = z.infer<typeof SfxSchema>;

export const WordSchema = z.object({ w: z.string(), s: z.number(), e: z.number() });
export type TimedWord = z.infer<typeof WordSchema>;

export const StudioSchema = z.object({
  stylePack: z.enum(STYLE_PACKS).optional(),
  fx: FxSchema.optional(),
  sceneFx: z.record(z.string(), FxSchema).optional(),
  recipes: z.record(z.string(), z.enum(RECIPE_IDS)).optional(),
  /** Layer props and colors from the editor (ship, moon, waves, captions, ...). */
  layers: z.record(z.string(), z.unknown()).optional(),
  lockedLayers: z.record(z.string(), z.boolean()).optional(),
  karaoke: z.boolean().optional(),
  /** Word timings per scene id, in seconds from the scene start. */
  words: z.record(z.string(), z.array(WordSchema)).optional(),
  sfx: SfxSchema.optional(),
  /** AI-written drawing components per scene id. Only ever run through the sandbox. */
  art: z
    .record(
      z.string(),
      z.object({
        components: z
          .array(
            z.object({
              name: z.string().max(40),
              code: z.string().max(8000),
              hidden: z.boolean().optional(),
              locked: z.boolean().optional(),
              x: num(-2, 2).optional(),
              y: num(-2, 2).optional(),
              scale: num(0.05, 8).optional(),
              rotate: num(-360, 360).optional(),
              opacity: num(0, 1).optional(),
              pivotX: num(-1, 2).optional(),
              pivotY: num(-1, 2).optional(),
              colors: z.record(z.string(), z.string().max(9)).optional(),
            })
          )
          .max(12),
      })
    )
    .optional(),
});
export type StudioSettings = z.infer<typeof StudioSchema>;

export interface ColorControl {
  key: string;
  label: string;
  fallback: string;
}

/** Color controls per editor layer. `key` is the prop name inside `layers[layer]`. */
export const LAYER_COLORS: Record<string, { prop: string; colors: ColorControl[] }> = {
  ship: {
    prop: 'ship',
    colors: [
      { key: 'hullColor', label: 'Hull', fallback: '#060B12' },
      { key: 'trimColor', label: 'Trim / rail', fallback: '#E9AD52' },
      { key: 'sailColor', label: 'Sail base', fallback: '#2C4966' },
      { key: 'sailHighlight', label: 'Sail highlight', fallback: '#6C92B2' },
      { key: 'flagColor', label: 'Flag', fallback: '#C9383D' },
      { key: 'emblemColor', label: 'Flag emblem', fallback: '#FFFFFF' },
      { key: 'lanternColor', label: 'Lantern glow', fallback: '#E9AD52' },
    ],
  },
  moon: {
    prop: 'moon',
    colors: [
      { key: 'color', label: 'Disc', fallback: '#FFFDF6' },
      { key: 'haloColor', label: 'Halo tint', fallback: '#57C4D8' },
    ],
  },
  lighthouse: {
    prop: 'lighthouse',
    colors: [
      { key: 'islandColor', label: 'Island', fallback: '#06111D' },
      { key: 'dotColor', label: 'Tower dot', fallback: '#E9AD52' },
      { key: 'beamColor', label: 'Beam', fallback: '#E9AD52' },
    ],
  },
  waves: {
    prop: 'waves',
    colors: [
      { key: 'color', label: 'Horizon water', fallback: '#0D263C' },
      { key: 'midColor', label: 'Mid wave', fallback: '#0A2033' },
      { key: 'frontColor', label: 'Foreground', fallback: '#040F1A' },
      { key: 'foamColor', label: 'Foam crest', fallback: '#A5DCF0' },
    ],
  },
  compass: {
    prop: 'compass',
    colors: [
      { key: 'color', label: 'Ring / ticks', fallback: '#E9AD52' },
      { key: 'labelColor', label: 'Cardinal labels', fallback: '#E9AD52' },
    ],
  },
  stars: { prop: 'stars', colors: [{ key: 'color', label: 'Stars', fallback: '#E2F0FC' }] },
  text: {
    prop: 'titleText',
    colors: [
      { key: 'color', label: 'Headline', fallback: '#F3F7FC' },
      { key: 'sublineColor', label: 'Subline', fallback: '#9FB6CD' },
      { key: 'ruleColor', label: 'Accent rule', fallback: '#E9AD52' },
      { key: 'shadowColor', label: 'Shadow tint', fallback: '#000000' },
    ],
  },
  caption: {
    prop: 'captions',
    colors: [
      { key: 'activeColor', label: 'Active word', fallback: '#E9AD52' },
      { key: 'textColor', label: 'Text', fallback: '#F7FAFC' },
      { key: 'pillColor', label: 'Pill background', fallback: '#050D18' },
      { key: 'borderColor', label: 'Border', fallback: '#E9AD52' },
    ],
  },
  background: {
    prop: 'background',
    colors: [
      { key: 'skyTop', label: 'Sky top', fallback: '#020710' },
      { key: 'skyMid', label: 'Sky middle', fallback: '#071424' },
      { key: 'skyHorizon', label: 'Sky horizon', fallback: '#183A54' },
      { key: 'cloudColor', label: 'Clouds', fallback: '#050D18' },
    ],
  },
};

export function resolveStylePack(storyboard: {
  projectTitle: string;
  summary: string;
  studio?: StudioSettings;
}): Exclude<StylePackId, 'auto'> {
  const chosen = storyboard.studio?.stylePack;
  if (chosen && chosen !== 'auto') return chosen;
  const hay = `${storyboard.projectTitle} ${storyboard.summary}`.toLowerCase();
  return /\bfps\b|shooter|first-person|deadshot|multiplayer arena/.test(hay) ? 'arena-fps' : 'none';
}

export function resolveFx(
  storyboard: { projectTitle: string; summary: string; studio?: StudioSettings },
  sceneId: string
): Required<FxSettings> {
  const base = resolveStylePack(storyboard) === 'arena-fps' ? CINEMATIC_FX : {};
  return {
    ...FX_DEFAULTS,
    ...base,
    ...storyboard.studio?.fx,
    ...storyboard.studio?.sceneFx?.[sceneId],
  };
}

export function resolveSfx(storyboard: {
  projectTitle: string;
  summary: string;
  studio?: StudioSettings;
}): SfxSettings {
  const arena = resolveStylePack(storyboard) === 'arena-fps';
  return storyboard.studio?.sfx ?? { whoosh: true, chime: true, bed: arena ? 'arena' : 'pad' };
}
