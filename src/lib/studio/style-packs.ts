import { scratch } from './effects';
import type { StylePackId } from './settings';

/** Opt-in backdrops. Scene content is drawn on top by the main renderer. */

const rand = (seed: number) => {
  const x = Math.sin(seed * 57.3 + 3.1) * 43758.5453;
  return x - Math.floor(x);
};

export function drawPackBackdrop(
  ctx: CanvasRenderingContext2D,
  pack: StylePackId,
  w: number,
  h: number,
  t: number
): boolean {
  if (pack === 'paper-cut') {
    ctx.fillStyle = '#243447';
    ctx.fillRect(0, 0, w, h);
    const layers = ['#38506B', '#4F6D7A', '#7A9E9F', '#B8C5B0'];
    layers.forEach((color, i) => {
      // Each sheet folds up from below, one after another.
      const rise = 1 - Math.pow(1 - Math.min(1, Math.max(0, (t - i * 0.12) / 0.7)), 3);
      const base = h * (0.52 + i * 0.12) + (1 - rise) * h * 0.5;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 24;
      ctx.shadowOffsetY = -6;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w + 14; x += 14) {
        ctx.lineTo(x, base + Math.sin(x * 0.006 + i * 2) * 36 + rand(x + i * 99) * 7);
      }
      ctx.lineTo(w, h);
      ctx.fill();
      ctx.restore();
    });
    for (let i = 0; i < 700; i++) {
      ctx.fillStyle = 'rgba(255,245,225,0.08)';
      ctx.fillRect(rand(i) * w, rand(i + 700) * h, 2, 1);
    }
    return true;
  }

  if (pack === 'pixel-world') {
    const px = 16;
    const frame = Math.floor(t * 8);
    ctx.fillStyle = '#1B2A57';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#F4F1BB';
    for (let i = 0; i < 70; i++) {
      if ((i + frame) % 9) ctx.fillRect(Math.floor((rand(i) * w) / px) * px, Math.floor((rand(i + 5) * h * 0.5) / px) * px, px / 4, px / 4);
    }
    ctx.fillStyle = '#C9D6FF';
    for (let c = 0; c < 4; c++) {
      const cx = Math.floor(((rand(c) * w + frame * (2 + c)) % (w + 200)) / px) * px - 160;
      const cy = Math.floor((h * (0.1 + c * 0.09)) / px) * px;
      ctx.fillRect(cx, cy, px * 7, px);
      ctx.fillRect(cx + px, cy - px, px * 4, px);
    }
    const sea = Math.floor((h * 0.72) / px);
    for (let row = sea; row * px < h; row++) {
      for (let col = 0; col * px < w; col++) {
        const wave = (col + row * 2 + frame) % 7 === 0;
        ctx.fillStyle = wave ? '#7FD1F0' : row === sea ? '#3C8FC4' : '#1F5F94';
        ctx.fillRect(col * px, row * px, px, px);
      }
    }
    return true;
  }

  if (pack === 'cel-boil') {
    ctx.fillStyle = '#F1E4CC';
    ctx.fillRect(0, 0, w, h);
    // Three drawings cycling on twos.
    const drawing = Math.floor(t * 12) % 3;
    const jitter = (i: number) => (rand(i * 13 + drawing * 101) - 0.5) * 6;
    ctx.strokeStyle = 'rgba(52,38,30,0.75)';
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    for (const inset of [26, 40]) {
      ctx.beginPath();
      const corners = [[inset, inset], [w - inset, inset], [w - inset, h - inset], [inset, h - inset], [inset, inset]];
      corners.forEach(([x, y], i) => (i ? ctx.lineTo(x + jitter(i + inset), y + jitter(i + inset + 7)) : ctx.moveTo(x + jitter(inset), y + jitter(inset + 7))));
      ctx.stroke();
    }
    for (let i = 0; i < 26; i++) {
      ctx.beginPath();
      const x = rand(i) * w;
      const y = rand(i + 40) * h;
      ctx.arc(x + jitter(i), y + jitter(i + 3), 4 + rand(i + 9) * 22, 0, Math.PI * (0.6 + rand(i + 2)));
      ctx.globalAlpha = 0.18;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    return true;
  }
  return false;
}

/** Pixel pack finishing pass: snaps the whole picture to a coarse grid. */
export function pixelate(ctx: CanvasRenderingContext2D, w: number, h: number, block = 4) {
  const small = scratch('pixel', Math.round(w / block), Math.round(h / block));
  small.ctx.drawImage(ctx.canvas, 0, 0, small.canvas.width, small.canvas.height);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(small.canvas, 0, 0, w, h);
  ctx.restore();
}
