import type { EasingId, RecipeId } from './settings';

export interface ShotTransform {
  scale: number;
  x: number;
  y: number;
  rotate: number;
  /** Blur in pixels. */
  blur: number;
  /** 0..1 directional trail strength. */
  trail: number;
}

export const RECIPES: Array<{ id: RecipeId; label: string; note: string }> = [
  { id: 'push-in-reveal', label: 'Push-in reveal', note: 'Slow dolly into the subject' },
  { id: 'whip-match-cut', label: 'Whip match cut', note: 'Fast lateral whip into the beat' },
  { id: 'anticipation-pop', label: 'Anticipation pop', note: 'Pull back, overshoot, settle' },
  { id: 'rack-focus-hold', label: 'Rack focus', note: 'Blur to sharp, then hold' },
  { id: 'dutch-drift', label: 'Dutch drift', note: 'Slight tilt with lateral float' },
  { id: 'orbit-parallax', label: 'Orbit drift', note: 'Circular camera float' },
  { id: 'locked-editorial', label: 'Locked editorial', note: 'No movement' },
];

export function ease(id: EasingId, t: number): number {
  const x = Math.max(0, Math.min(1, t));
  if (id === 'linear') return x;
  if (id === 'spring') return 1 - Math.exp(-6 * x) * Math.cos(9 * x);
  if (id === 'cine') return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  if (id === 'hold-snap') return x < 0.7 ? 0 : 1 - Math.pow(1 - (x - 0.7) / 0.3, 3);
  return 1 - Math.pow(1 - x, 3);
}

export function shotTransform(
  recipe: RecipeId,
  localTime: number,
  duration: number,
  easing: EasingId
): ShotTransform {
  const p = ease(easing, localTime / Math.max(0.1, duration));
  const t: ShotTransform = { scale: 1, x: 0, y: 0, rotate: 0, blur: 0, trail: 0 };
  if (recipe === 'push-in-reveal') {
    t.scale = 1 + p * 0.1;
  } else if (recipe === 'whip-match-cut') {
    const whip = Math.max(0, 1 - localTime / 0.32);
    t.x = whip * whip * 260;
    t.trail = whip;
    t.scale = 1.04;
  } else if (recipe === 'anticipation-pop') {
    const k = Math.min(1, localTime / 0.75);
    t.scale = k < 0.25 ? 1 - k * 0.16 : 0.96 + 0.1 * (1 - Math.exp(-7 * (k - 0.25)) * Math.cos(12 * (k - 0.25))) * 0.8;
  } else if (recipe === 'rack-focus-hold') {
    t.blur = Math.max(0, 1 - localTime / 0.9) * 9;
    t.scale = 1.02;
  } else if (recipe === 'dutch-drift') {
    t.rotate = (1.5 * Math.PI) / 180;
    t.x = (p - 0.5) * 30;
    t.scale = 1.07;
  } else if (recipe === 'orbit-parallax') {
    t.x = Math.sin(p * Math.PI * 2) * 22;
    t.y = Math.cos(p * Math.PI * 2) * 11;
    t.scale = 1.06;
  }
  return t;
}
