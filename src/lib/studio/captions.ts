import type { TimedWord } from './settings';

export interface CaptionColors {
  activeColor?: string;
  textColor?: string;
  pillColor?: string;
  borderColor?: string;
}

/** Word-synced captions: shows a short group and highlights the word being spoken. */
export function drawKaraoke(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  words: TimedWord[],
  localTime: number,
  colors: Required<CaptionColors>
) {
  if (!words.length || localTime < words[0].s - 0.1 || localTime > words[words.length - 1].e + 0.4) return;
  let active = 0;
  for (let i = 0; i < words.length; i++) if (words[i].s <= localTime) active = i;

  const size = w < h ? 6 : 7;
  const start = Math.floor(active / size) * size;
  const group = words.slice(start, start + size);
  const fontSize = Math.round(Math.min(w, h) * (w < h ? 0.036 : 0.034));
  const font = (scale: number) => `700 ${Math.round(fontSize * scale)}px "Plus Jakarta Sans", system-ui, sans-serif`;

  ctx.save();
  ctx.font = font(1);
  const space = ctx.measureText(' ').width + fontSize * 0.18;
  const widths = group.map((word) => ctx.measureText(word.w).width);
  const total = widths.reduce((a, b) => a + b, 0) + space * (group.length - 1);
  const fit = Math.min(1, (w * 0.88) / total);
  const boxW = total * fit + 36;
  const boxH = fontSize * 1.7;
  const y = h - Math.round(Math.min(w, h) * 0.085) - boxH;

  ctx.globalAlpha = 0.86;
  ctx.fillStyle = colors.pillColor;
  ctx.beginPath();
  ctx.roundRect((w - boxW) / 2, y, boxW, boxH, 12);
  ctx.fill();
  ctx.globalAlpha = 0.45;
  ctx.strokeStyle = colors.borderColor;
  ctx.stroke();
  ctx.globalAlpha = 1;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let x = (w - total * fit) / 2;
  group.forEach((word, i) => {
    const isActive = start + i === active;
    ctx.font = font(fit * (isActive ? 1.08 : 1));
    ctx.fillStyle = isActive ? colors.activeColor : colors.textColor;
    ctx.fillText(word.w, x + (widths[i] * fit) / 2, y + boxH / 2);
    x += (widths[i] + space) * fit;
  });
  ctx.restore();
}
