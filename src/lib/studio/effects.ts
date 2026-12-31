import { NEUTRAL_KEYFRAME, type FxSettings } from './settings';
import { ease, type ShotTransform } from './shot-recipes';

/** Canvas 2D post-processing. Runs in the browser, so preview and export match. */

const buffers = new Map<string, HTMLCanvasElement>();

export function scratch(name: string, w: number, h: number) {
  let c = buffers.get(name);
  if (!c) {
    c = document.createElement('canvas');
    buffers.set(name, c);
  }
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  const ctx = c.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
  ctx.imageSmoothingEnabled = true;
  ctx.clearRect(0, 0, w, h);
  return { canvas: c, ctx };
}

const rand = (seed: number) => {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/** Draws the finished picture onto `ctx` with camera motion, grade, glow and lens effects. */
export function composite(
  ctx: CanvasRenderingContext2D,
  picture: HTMLCanvasElement,
  fx: Required<FxSettings>,
  shot: ShotTransform,
  time: number,
  localTime: number,
  duration: number
) {
  const { width: w, height: h } = picture;
  const p = ease(fx.easing, localTime / Math.max(0.1, duration));
  const a = fx.kfStart ?? NEUTRAL_KEYFRAME;
  const b = fx.kfEnd ?? NEUTRAL_KEYFRAME;
  const mix = (from: number, to: number) => from + (to - from) * p;

  const sx = fx.shake ? Math.sin(time * fx.shakeSpeed * 2.1) * fx.shake * rand(Math.floor(time * fx.shakeSpeed)) : 0;
  const sy = fx.shake ? Math.cos(time * fx.shakeSpeed * 1.7) * fx.shake * rand(Math.floor(time * fx.shakeSpeed) + 9) : 0;
  const scale = shot.scale * mix(a.scale, b.scale) * (1 + (fx.shake * 2) / Math.min(w, h));

  const grade = `brightness(${fx.exposure}) contrast(${fx.contrast}) saturate(${fx.saturation}) hue-rotate(${fx.hue}deg)`;
  const graded = grade !== 'brightness(1) contrast(1) saturate(1) hue-rotate(0deg)';

  const place = (target: CanvasRenderingContext2D, dx: number, dy: number) => {
    target.save();
    target.translate(w / 2 + shot.x + mix(a.x, b.x) + sx + dx, h / 2 + shot.y + mix(a.y, b.y) + sy + dy);
    target.rotate(shot.rotate + (mix(a.rotate, b.rotate) * Math.PI) / 180);
    target.scale(scale, scale);
    target.drawImage(picture, -w / 2, -h / 2);
    target.restore();
  };

  ctx.save();
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha = mix(a.opacity, b.opacity);
  ctx.filter = [graded ? grade : '', shot.blur > 0.2 ? `blur(${shot.blur.toFixed(1)}px)` : ''].join(' ').trim() || 'none';
  place(ctx, 0, 0);

  const trail = Math.max(shot.trail, localTime < 0.3 ? fx.motionBlur * (1 - localTime / 0.3) : 0);
  if (trail > 0.02) {
    for (let i = 1; i <= 4; i++) {
      ctx.globalAlpha = 0.18 * trail;
      place(ctx, i * 26 * trail, 0);
    }
  }
  ctx.restore();

  if (fx.rgbSplit > 0.2) {
    const angle = (fx.rgbAngle * Math.PI) / 180;
    const dx = Math.cos(angle) * fx.rgbSplit;
    const dy = Math.sin(angle) * fx.rgbSplit;
    const frame = scratch('rgb-src', w, h);
    frame.ctx.drawImage(ctx.canvas, 0, 0);
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    for (const [color, ox, oy] of [['#f00', dx, dy], ['#0f0', 0, 0], ['#00f', -dx, -dy]] as const) {
      const channel = scratch('rgb-channel', w, h);
      channel.ctx.drawImage(frame.canvas, 0, 0);
      channel.ctx.globalCompositeOperation = 'multiply';
      channel.ctx.fillStyle = color;
      channel.ctx.fillRect(0, 0, w, h);
      ctx.drawImage(channel.canvas, ox, oy);
    }
    ctx.restore();
  }

  if (fx.glow > 0) {
    const small = scratch('glow', Math.round(w / 4), Math.round(h / 4));
    // High contrast after darkening keeps only pixels above the threshold.
    small.ctx.filter = `brightness(${1.1 - fx.glowThreshold * 0.6}) contrast(${1.6 + fx.glowThreshold * 2}) blur(${fx.glowRadius / 4}px)`;
    small.ctx.drawImage(ctx.canvas, 0, 0, small.canvas.width, small.canvas.height);
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = fx.glow;
    ctx.drawImage(small.canvas, 0, 0, w, h);
    ctx.restore();
  }

  const overlay = (color: string, alpha: number, mode: GlobalCompositeOperation) => {
    ctx.save();
    ctx.globalCompositeOperation = mode;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  };
  if (fx.temperature) overlay(fx.temperature > 0 ? '#ff8a2a' : '#2a7bff', Math.abs(fx.temperature) * 0.35, 'soft-light');
  if (fx.tint) overlay(fx.tint > 0 ? '#ff2ad4' : '#2aff6a', Math.abs(fx.tint) * 0.3, 'soft-light');

  if (fx.sweep > 0) {
    const x = ((fx.sweepPosition + time * 0.28) % 1.6 - 0.3) * w;
    const g = ctx.createLinearGradient(x - w * 0.09, 0, x + w * 0.09, h * 0.18);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.5, fx.sweepColor);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = fx.sweep * 0.5;
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  if (fx.vignette > 0) {
    const inner = Math.min(w, h) * (0.2 + fx.vignetteSoftness * 0.35);
    const g = ctx.createRadialGradient(w / 2, h / 2, inner, w / 2, h / 2, Math.hypot(w, h) * 0.56);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, fx.vignetteColor);
    ctx.save();
    ctx.globalAlpha = fx.vignette;
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  if (fx.grain > 0) {
    const seed = Math.floor(time * 24);
    ctx.save();
    ctx.globalAlpha = fx.grain * 0.22;
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = i % 2 ? '#fff' : '#000';
      ctx.fillRect(rand(seed * 13 + i * 3.9) * w, rand(seed * 7 + i * 5.3) * h, fx.grainSize, fx.grainSize);
    }
    ctx.restore();
  }
}

export function drawLetterbox(ctx: CanvasRenderingContext2D, w: number, h: number, mode: string) {
  if (mode === 'off') return;
  const ratio = mode === '2.35' ? 2.35 : 16 / 9;
  const bar = Math.max(0, (h - w / ratio) / 2);
  if (!bar) return;
  ctx.save();
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, bar);
  ctx.fillRect(0, h - bar, w, bar);
  ctx.restore();
}
