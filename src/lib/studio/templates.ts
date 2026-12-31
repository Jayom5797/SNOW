/**
 * Built-in scene designs, used when no AI model can draw a scene. They are ordinary components
 * (run in the same sandbox as AI code), so they can be selected, moved and edited in the editor.
 * Each reads the scene's own text and data, and the video's palette.
 */
import type { ArtComponent } from './scene-art';

const backdrop = (angle: string) => `
const g = ctx.createLinearGradient(0, 0, ${angle});
g.addColorStop(0, s.palette.bg);
g.addColorStop(1, s.palette.surface);
ctx.fillStyle = g;
ctx.fillRect(0, 0, s.w, s.h);
`;

const TITLE = `
const u = Math.min(s.w, s.h);
const hero = s.p >= 0 && !s.bullets.length && !s.nodes.length && !s.stat && !s.left.points.length;
const enter = s.easeOut(s.t / 0.8);
const x = hero ? s.w / 2 : s.w * 0.07;
const y = hero ? s.h * 0.34 : s.h * 0.09;
const align = hero ? 'center' : 'left';
const used = s.text(s.headline, x, y + (1 - enter) * u * 0.05, { size: u * (hero ? 0.11 : 0.072), maxWidth: s.w * 0.84, maxLines: 2, align: align, color: s.palette.text, weight: 800, alpha: enter });
ctx.fillStyle = s.palette.accent;
const line = u * 0.16 * s.easeOut((s.t - 0.35) / 0.7);
ctx.fillRect(hero ? x - line / 2 : x, y + used + u * 0.012, line, u * 0.008);
s.text(s.subline, x, y + used + u * 0.045, { size: u * 0.032, maxWidth: s.w * 0.7, maxLines: 2, align: align, color: s.palette.muted, weight: 500, alpha: s.easeOut((s.t - 0.5) / 0.7) });
`;

const CONTENT = `
const u = Math.min(s.w, s.h);
const tall = s.h > s.w;
function card(cx, cy, cw, ch, k, strong) {
  ctx.save();
  ctx.globalAlpha = k;
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = u * 0.03;
  ctx.fillStyle = s.palette.surface;
  ctx.beginPath();
  ctx.roundRect(cx, cy + (1 - k) * u * 0.04, cw, ch, u * 0.022);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = strong ? s.palette.accent : s.palette.muted;
  ctx.lineWidth = strong ? 3 : 1;
  ctx.stroke();
  ctx.restore();
}
const top = s.h * 0.36;
const left = s.w * 0.07;
const width = s.w * 0.86;
if (s.nodes.length) {
  const n = s.nodes.length;
  const gap = u * 0.035;
  const cw = tall ? width : (width - gap * (n - 1)) / n;
  const ch = tall ? Math.min(u * 0.15, (s.h * 0.44) / n - gap) : u * 0.24;
  const current = Math.floor(s.p * n * 1.05);
  for (let i = 0; i < n; i++) {
    const k = s.easeOut((s.t - 0.6 - i * 0.3) / 0.6);
    const cx = tall ? left : left + i * (cw + gap);
    const cy = tall ? top + i * (ch + gap) : top + u * 0.05;
    card(cx, cy, cw, ch, k, i === Math.min(current, n - 1));
    s.text(s.nodes[i].label, cx + cw / 2, cy + ch * 0.28, { size: u * 0.033, maxWidth: cw * 0.86, maxLines: 2, align: 'center', color: s.palette.text, alpha: k });
    s.text(s.nodes[i].sublabel, cx + cw / 2, cy + ch * 0.68, { size: u * 0.022, maxWidth: cw * 0.86, maxLines: 1, align: 'center', color: s.palette.muted, weight: 500, alpha: k });
    if (i && !tall) {
      ctx.globalAlpha = k;
      ctx.fillStyle = s.palette.accent;
      ctx.fillRect(cx - gap, cy + ch / 2, gap * k, u * 0.006);
      ctx.globalAlpha = 1;
    }
  }
} else if (s.stat) {
  const k = s.spring((s.t - 0.6) / 1.2);
  s.text(s.stat, s.w / 2, top + (1 - k) * u * 0.08, { size: u * 0.22, maxWidth: width, maxLines: 1, align: 'center', color: s.palette.accent, weight: 800, alpha: s.clamp(k) });
  s.text(s.statLabel, s.w / 2, top + u * 0.26, { size: u * 0.036, maxWidth: s.w * 0.6, align: 'center', color: s.palette.text, weight: 500, alpha: s.easeOut((s.t - 1.1) / 0.6) });
} else if (s.left.points.length || s.right.points.length) {
  const sides = [s.left, s.right];
  const gap = u * 0.04;
  const cw = tall ? width : (width - gap) / 2;
  const ch = tall ? s.h * 0.21 : s.h * 0.36;
  for (let i = 0; i < 2; i++) {
    const k = s.easeOut((s.t - 0.6 - i * 0.4) / 0.6);
    const cx = tall ? left : left + i * (cw + gap);
    const cy = tall ? top + i * (ch + gap) : top;
    card(cx, cy, cw, ch, k, i === 1);
    s.text(sides[i].label, cx + u * 0.03, cy + u * 0.03, { size: u * 0.036, maxWidth: cw - u * 0.06, maxLines: 1, color: i ? s.palette.accent : s.palette.muted, alpha: k });
    for (let j = 0; j < Math.min(3, sides[i].points.length); j++) {
      s.text(sides[i].points[j], cx + u * 0.03, cy + u * 0.1 + j * u * 0.065, { size: u * 0.026, maxWidth: cw - u * 0.06, maxLines: 1, color: s.palette.text, weight: 500, alpha: s.easeOut((s.t - 1 - i * 0.4 - j * 0.25) / 0.5) });
    }
  }
} else if (s.bullets.length) {
  const n = Math.min(4, s.bullets.length);
  const ch = Math.min(u * 0.1, (s.h * 0.42) / n - u * 0.02);
  for (let i = 0; i < n; i++) {
    const k = s.easeOut((s.t - 0.6 - i * 0.35) / 0.6);
    const cy = top + i * (ch + u * 0.022);
    card(left + (1 - k) * u * 0.1, cy, tall ? width : width * 0.66, ch, k, false);
    ctx.globalAlpha = k;
    ctx.fillStyle = s.palette.accent;
    ctx.beginPath();
    ctx.arc(left + u * 0.045, cy + ch / 2, u * 0.012, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    s.text(s.bullets[i], left + u * 0.085, cy + ch * 0.32, { size: u * 0.03, maxWidth: (tall ? width : width * 0.66) - u * 0.12, maxLines: 1, color: s.palette.text, weight: 600, alpha: k });
  }
}
`;

const MOTIFS: Record<string, string> = {
  Waves: `
for (let layer = 0; layer < 4; layer++) {
  ctx.globalAlpha = 0.14 + layer * 0.07;
  ctx.fillStyle = layer % 2 ? s.palette.accentAlt : s.palette.accent;
  ctx.beginPath();
  ctx.moveTo(0, s.h);
  for (let x = 0; x <= s.w + 24; x += 24) {
    ctx.lineTo(x, s.h * (0.7 + layer * 0.07) + Math.sin(x * 0.006 + s.t * (0.8 + layer * 0.3) + layer) * s.h * 0.035);
  }
  ctx.lineTo(s.w, s.h);
  ctx.fill();
}
`,
  Constellation: `
const stars = [];
for (let i = 0; i < 46; i++) {
  stars.push({ x: s.rand(i) * s.w + Math.sin(s.t * 0.4 + i) * 14, y: s.rand(i + 90) * s.h + Math.cos(s.t * 0.3 + i) * 14 });
}
ctx.strokeStyle = s.palette.accentAlt;
ctx.lineWidth = 1;
for (let i = 0; i < stars.length; i++) {
  for (let j = i + 1; j < stars.length; j++) {
    const d = Math.hypot(stars[i].x - stars[j].x, stars[i].y - stars[j].y);
    if (d < s.w * 0.11) {
      ctx.globalAlpha = (1 - d / (s.w * 0.11)) * 0.45;
      ctx.beginPath();
      ctx.moveTo(stars[i].x, stars[i].y);
      ctx.lineTo(stars[j].x, stars[j].y);
      ctx.stroke();
    }
  }
}
ctx.fillStyle = s.palette.accent;
for (let i = 0; i < stars.length; i++) {
  ctx.globalAlpha = 0.4 + 0.4 * Math.abs(Math.sin(s.t * 2 + i));
  ctx.beginPath();
  ctx.arc(stars[i].x, stars[i].y, 1.5 + s.rand(i + 7) * 2.5, 0, Math.PI * 2);
  ctx.fill();
}
`,
  Orbits: `
const cx = s.w * 0.82;
const cy = s.h * 0.5;
const u = Math.min(s.w, s.h);
for (let i = 1; i <= 4; i++) {
  ctx.globalAlpha = 0.22;
  ctx.strokeStyle = s.palette.muted;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.ellipse(cx, cy, u * 0.13 * i, u * 0.085 * i, -0.35, 0, Math.PI * 2);
  ctx.stroke();
  const a = s.t * (0.9 / i) + i * 1.7;
  ctx.globalAlpha = 0.85;
  ctx.fillStyle = i % 2 ? s.palette.accent : s.palette.accentAlt;
  ctx.beginPath();
  ctx.arc(cx + Math.cos(a) * u * 0.13 * i * 0.94 + Math.sin(a) * u * 0.02 * i, cy + Math.sin(a) * u * 0.085 * i - Math.cos(a) * u * 0.045 * i, u * 0.012 + i * 2, 0, Math.PI * 2);
  ctx.fill();
}
const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, u * 0.11);
core.addColorStop(0, s.palette.accent);
core.addColorStop(1, 'rgba(0,0,0,0)');
ctx.globalAlpha = 0.6;
ctx.fillStyle = core;
ctx.fillRect(cx - u * 0.11, cy - u * 0.11, u * 0.22, u * 0.22);
`,
  Horizon: `
const line = s.h * 0.62;
ctx.strokeStyle = s.palette.accentAlt;
ctx.lineWidth = 1.5;
for (let i = -12; i <= 12; i++) {
  ctx.globalAlpha = 0.25;
  ctx.beginPath();
  ctx.moveTo(s.w / 2, line);
  ctx.lineTo(s.w / 2 + i * s.w * 0.13, s.h);
  ctx.stroke();
}
for (let i = 0; i < 12; i++) {
  const d = Math.pow((i + ((s.t * 0.7) % 1)) / 12, 2.2);
  ctx.globalAlpha = 0.1 + d * 0.45;
  ctx.beginPath();
  ctx.moveTo(0, line + d * (s.h - line));
  ctx.lineTo(s.w, line + d * (s.h - line));
  ctx.stroke();
}
const sun = ctx.createRadialGradient(s.w / 2, line, 0, s.w / 2, line, s.w * 0.3);
sun.addColorStop(0, s.palette.accent);
sun.addColorStop(1, 'rgba(0,0,0,0)');
ctx.globalAlpha = 0.28;
ctx.fillStyle = sun;
ctx.fillRect(0, 0, s.w, line);
`,
  PaperHills: `
const colors = [s.palette.surface, s.palette.accentAlt, s.palette.accent];
for (let layer = 0; layer < 3; layer++) {
  const rise = s.easeOut((s.t - layer * 0.15) / 0.9);
  ctx.save();
  ctx.globalAlpha = 0.35 + layer * 0.12;
  ctx.shadowColor = 'rgba(0,0,0,0.4)';
  ctx.shadowBlur = 24;
  ctx.fillStyle = colors[layer];
  ctx.beginPath();
  ctx.moveTo(0, s.h);
  for (let x = 0; x <= s.w + 40; x += 40) {
    ctx.lineTo(x, s.h * (0.74 + layer * 0.08) + (1 - rise) * s.h * 0.3 + Math.sin(x * 0.005 + layer * 2.1) * s.h * 0.05 + s.rand(x + layer) * 8);
  }
  ctx.lineTo(s.w, s.h);
  ctx.fill();
  ctx.restore();
}
`,
  Sunburst: `
const cx = s.w * 0.5;
const cy = s.h * 1.02;
const r = Math.hypot(s.w, s.h);
for (let i = 0; i < 24; i++) {
  const a = (i / 24) * Math.PI * 2 + s.t * 0.08;
  ctx.globalAlpha = i % 2 ? 0.07 : 0.14;
  ctx.fillStyle = i % 2 ? s.palette.accentAlt : s.palette.accent;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.arc(cx, cy, r, a, a + Math.PI / 24);
  ctx.closePath();
  ctx.fill();
}
`,
  Bubbles: `
for (let i = 0; i < 30; i++) {
  const r = (0.01 + s.rand(i + 3) * 0.05) * s.w;
  const y = s.h + r - ((s.t * (18 + s.rand(i) * 40) + s.rand(i + 40) * s.h * 1.2) % (s.h + r * 2));
  const x = s.rand(i + 11) * s.w + Math.sin(s.t + i) * 16;
  ctx.globalAlpha = 0.08 + s.rand(i + 5) * 0.12;
  ctx.fillStyle = i % 3 ? s.palette.accent : s.palette.accentAlt;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha *= 2;
  ctx.strokeStyle = s.palette.text;
  ctx.lineWidth = 1;
  ctx.stroke();
}
`,
  Ribbons: `
for (let i = 0; i < 5; i++) {
  const y = s.h * (0.15 + i * 0.2);
  ctx.globalAlpha = 0.12 + (i % 2) * 0.08;
  ctx.strokeStyle = i % 2 ? s.palette.accentAlt : s.palette.accent;
  ctx.lineWidth = s.h * 0.05;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-s.w * 0.1, y + Math.sin(s.t * 0.6 + i) * s.h * 0.06);
  ctx.bezierCurveTo(s.w * 0.3, y - s.h * 0.18, s.w * 0.65, y + s.h * 0.2, s.w * 1.1, y - s.h * 0.08 + Math.cos(s.t * 0.5 + i) * s.h * 0.06);
  ctx.stroke();
}
`,
};

const ANGLES: Record<string, string> = {
  Waves: '0, s.h', Constellation: 's.w, s.h', Orbits: 's.w, 0', Horizon: '0, s.h',
  PaperHills: '0, s.h', Sunburst: 's.w, s.h', Bubbles: '0, s.h', Ribbons: 's.w, s.h',
};

export const TEMPLATE_NAMES = Object.keys(MOTIFS);

export function templateComponents(name: string): ArtComponent[] {
  const motif = MOTIFS[name] ? name : TEMPLATE_NAMES[0];
  return [
    { name: 'Backdrop', code: backdrop(ANGLES[motif]) },
    { name: motif, code: MOTIFS[motif] },
    { name: 'Content', code: CONTENT },
    { name: 'Title', code: TITLE },
  ];
}

export function randomTemplate(random: () => number = Math.random): string {
  return TEMPLATE_NAMES[Math.floor(random() * TEMPLATE_NAMES.length)] ?? TEMPLATE_NAMES[0];
}
