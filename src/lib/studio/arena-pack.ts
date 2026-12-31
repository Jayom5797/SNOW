import type { StoryboardScene } from '../schemas';
import { arenaShots, arenaVariant, WEAPONS } from './arena-timing';

/**
 * Stylized first-person arena drawn entirely in code: perspective floor, neon walls,
 * target bots, weapon view model, muzzle flashes and trailer typography.
 */

const BLUE = '#29B6FF';
const ORANGE = '#FF7A1A';
const DISPLAY = '"Space Grotesk", "Inter Tight", system-ui, sans-serif';

const rand = (seed: number) => {
  const x = Math.sin(seed * 91.7 + 17.3) * 43758.5453;
  return x - Math.floor(x);
};
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const outCubic = (v: number) => 1 - Math.pow(1 - clamp(v), 3);

function poly(ctx: CanvasRenderingContext2D, points: Array<[number, number]>, fill: string, stroke?: string) {
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

function drawArena(ctx: CanvasRenderingContext2D, w: number, h: number, t: number, panX: number, index: number) {
  const horizon = h * 0.46;
  const vx = w / 2 + panX;
  const sky = ctx.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, '#02040A');
  sky.addColorStop(1, index % 2 ? '#2A1230' : '#0B2038');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, horizon);

  // Distant towers
  for (let i = 0; i < 22; i++) {
    const bw = w * (0.025 + rand(i + index) * 0.05);
    const bh = h * (0.05 + rand(i * 3 + index) * 0.24);
    const x = ((i * w) / 18 + panX * 0.3 + w * 1.4) % (w * 1.2) - w * 0.1;
    ctx.fillStyle = '#060B16';
    ctx.fillRect(x, horizon - bh, bw, bh);
    ctx.fillStyle = i % 3 ? BLUE : ORANGE;
    ctx.globalAlpha = 0.7;
    ctx.fillRect(x + bw * 0.4, horizon - bh + 8, 3, bh * 0.6);
    ctx.globalAlpha = 1;
  }

  const floor = ctx.createLinearGradient(0, horizon, 0, h);
  floor.addColorStop(0, '#0C1830');
  floor.addColorStop(1, '#02050B');
  ctx.fillStyle = floor;
  ctx.fillRect(0, horizon, w, h - horizon);

  ctx.save();
  ctx.strokeStyle = BLUE;
  ctx.lineWidth = 1.5;
  for (let i = -12; i <= 12; i++) {
    ctx.globalAlpha = 0.3;
    ctx.beginPath();
    ctx.moveTo(vx, horizon);
    ctx.lineTo(vx + i * w * 0.14, h);
    ctx.stroke();
  }
  // Rows scroll toward the viewer to read as forward movement.
  for (let i = 0; i < 14; i++) {
    const depth = ((i + (t * 1.6) % 1) / 14) ** 2.4;
    ctx.globalAlpha = 0.12 + depth * 0.5;
    ctx.beginPath();
    ctx.moveTo(0, horizon + depth * (h - horizon));
    ctx.lineTo(w, horizon + depth * (h - horizon));
    ctx.stroke();
  }
  ctx.restore();

  // Side walls with light strips
  for (const side of [-1, 1]) {
    const edge = side < 0 ? 0 : w;
    const far = vx + side * w * 0.2;
    poly(ctx, [[edge, h * 0.02], [far, horizon - h * 0.13], [far, horizon + h * 0.08], [edge, h * 0.92]], '#071022', '#15284A');
    for (let i = 0; i < 3; i++) {
      const color = side < 0 ? BLUE : ORANGE;
      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = 18;
      ctx.strokeStyle = color;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(edge, h * (0.18 + i * 0.26));
      ctx.lineTo(far, horizon - h * 0.08 + i * h * 0.06);
      ctx.stroke();
      ctx.restore();
    }
  }
  // Cover blocks
  for (const [ox, s] of [[-0.22, 1], [0.25, 0.8], [-0.05, 0.45]] as const) {
    const x = vx + ox * w;
    const bw = w * 0.09 * s;
    const bh = h * 0.1 * s;
    const y = horizon + h * 0.09 * s;
    ctx.fillStyle = '#0D1B33';
    ctx.fillRect(x - bw / 2, y - bh, bw, bh);
    ctx.fillStyle = ox < 0 ? BLUE : ORANGE;
    ctx.fillRect(x - bw / 2, y - bh, bw, 3);
  }
}

function drawBot(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, color: string, hit: number, lean: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(lean);
  ctx.shadowColor = color;
  ctx.shadowBlur = 16;
  const body = hit > 0 ? '#FFFFFF' : '#131C2E';
  poly(ctx, [[-30 * s, -92 * s], [30 * s, -92 * s], [20 * s, -30 * s], [-20 * s, -30 * s]], body, color);
  poly(ctx, [[-18 * s, -30 * s], [-4 * s, -30 * s], [-12 * s, 34 * s], [-28 * s, 34 * s]], body, color);
  poly(ctx, [[4 * s, -30 * s], [18 * s, -30 * s], [28 * s, 34 * s], [12 * s, 34 * s]], body, color);
  poly(ctx, [[20 * s, -80 * s], [62 * s, -66 * s], [60 * s, -56 * s], [18 * s, -62 * s]], '#05080F', color);
  ctx.beginPath();
  ctx.arc(0, -112 * s, 18 * s, 0, Math.PI * 2);
  ctx.fillStyle = body;
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.fillRect(-11 * s, -117 * s, 22 * s, 5 * s);
  ctx.restore();
}

function drawWeapon(ctx: CanvasRenderingContext2D, w: number, h: number, weapon: number, recoil: number, bob: number, raise: number) {
  const s = Math.min(w, h) / 720;
  ctx.save();
  ctx.translate(w * 0.7 + bob * 10 * s + recoil * 14 * s, h * 0.99 + Math.abs(bob) * 8 * s + recoil * 20 * s + (1 - raise) * 320 * s);
  ctx.rotate(-0.06 - recoil * 0.07);
  ctx.scale(s, s);
  const metal = ctx.createLinearGradient(0, -220, 0, 40);
  metal.addColorStop(0, '#32415C');
  metal.addColorStop(1, '#090D16');
  const fill = metal as unknown as string;
  if (weapon === 2) {
    // Sniper
    poly(ctx, [[-430, -205], [-120, -196], [-110, -168], [-425, -188]], fill, '#4C6188');
    poly(ctx, [[-190, -200], [70, -170], [160, 40], [10, 60], [-60, -90], [-190, -145]], fill, '#4C6188');
    poly(ctx, [[-170, -262], [-10, -244], [-8, -206], [-172, -222]], '#0A0F1A', BLUE);
  } else if (weapon === 1) {
    // Shotgun
    poly(ctx, [[-300, -180], [-60, -168], [-52, -112], [-295, -140]], fill, '#4C6188');
    poly(ctx, [[-290, -138], [-90, -115], [-96, -80], [-288, -108]], '#141B2A', ORANGE);
    poly(ctx, [[-80, -180], [80, -150], [150, 50], [0, 60], [-40, -70], [-90, -96]], fill, '#4C6188');
  } else {
    // Rifle
    poly(ctx, [[-340, -176], [-150, -172], [-150, -148], [-338, -160]], fill, '#4C6188');
    poly(ctx, [[-170, -200], [60, -176], [140, 50], [0, 60], [-50, -80], [-168, -116]], fill, '#4C6188');
    poly(ctx, [[-70, -96], [-20, -86], [-44, 20], [-100, 8]], '#101726', ORANGE);
    poly(ctx, [[-90, -232], [-30, -224], [-28, -194], [-92, -202]], '#0A0F1A', BLUE);
  }
  ctx.fillStyle = weapon === 1 ? ORANGE : BLUE;
  ctx.shadowColor = ctx.fillStyle;
  ctx.shadowBlur = 14;
  ctx.fillRect(-140, -158, 150, 6);
  // Gloved hand
  ctx.shadowBlur = 0;
  poly(ctx, [[10, -40], [90, -50], [190, 80], [40, 110]], '#0B111D', '#22314D');
  ctx.restore();
}

function crosshair(ctx: CanvasRenderingContext2D, x: number, y: number, spread: number, hit: number) {
  ctx.save();
  ctx.strokeStyle = hit > 0 ? ORANGE : '#E8F7FF';
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    ctx.moveTo(x + dx * (10 + spread), y + dy * (10 + spread));
    ctx.lineTo(x + dx * (24 + spread), y + dy * (24 + spread));
  }
  ctx.stroke();
  if (hit > 0) {
    ctx.beginPath();
    for (const [dx, dy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      ctx.moveTo(x + dx * 12, y + dy * 12);
      ctx.lineTo(x + dx * 30, y + dy * 30);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** Large trailer type that punches in and shrinks to fit. */
function title(ctx: CanvasRenderingContext2D, text: string, cx: number, cy: number, size: number, maxW: number, appear: number, color = '#FFFFFF') {
  if (appear <= 0) return;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${size}px ${DISPLAY}`;
  const fit = Math.min(1, maxW / Math.max(1, ctx.measureText(text).width));
  const pop = 1 + (1 - outCubic(appear)) * 0.55;
  ctx.translate(cx, cy);
  ctx.scale(fit * pop, fit * pop);
  ctx.globalAlpha = clamp(appear * 2);
  ctx.fillStyle = BLUE;
  const fringe = size * 0.035;
  ctx.fillText(text, -fringe, 0);
  ctx.fillStyle = ORANGE;
  ctx.fillText(text, fringe, 0);
  ctx.fillStyle = color;
  ctx.shadowColor = 'rgba(0,0,0,0.85)';
  ctx.shadowBlur = 24;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

function logo(ctx: CanvasRenderingContext2D, w: number, h: number, cy: number, appear: number) {
  if (appear <= 0) return;
  const size = Math.round(Math.min(w, h) * 0.19);
  ctx.save();
  ctx.globalAlpha = clamp(appear);
  ctx.strokeStyle = ORANGE;
  ctx.lineWidth = 6;
  ctx.shadowColor = ORANGE;
  ctx.shadowBlur = 30;
  const r = size * (0.95 + (1 - outCubic(appear)) * 1.6);
  ctx.beginPath();
  ctx.arc(w / 2, cy, r, 0, Math.PI * 2);
  for (const a of [0, 1, 2, 3]) {
    const c = Math.cos((a * Math.PI) / 2);
    const s = Math.sin((a * Math.PI) / 2);
    ctx.moveTo(w / 2 + c * r * 0.82, cy + s * r * 0.82);
    ctx.lineTo(w / 2 + c * r * 1.2, cy + s * r * 1.2);
  }
  ctx.stroke();
  ctx.restore();
  title(ctx, 'DEADSHOT.IO', w / 2, cy, size, w * 0.84, appear);
}

export function drawArenaScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  scene: StoryboardScene,
  index: number,
  total: number,
  t: number,
  brand: string
) {
  const duration = Math.max(4, scene.durationSec);
  const variant = arenaVariant(index, total);
  const s = Math.min(w, h) / 720;
  const isLogo = /deadshot/i.test(brand);

  // Rapid cuts for the combat scenes: the camera jumps to a new angle each segment.
  const cutLength = variant === 'chaos' ? 1.25 : variant === 'skill' ? 1.7 : duration;
  const cut = Math.floor(t / cutLength);
  const cutTime = t - cut * cutLength;
  const panX = Math.sin(t * 0.8 + cut * 2.3) * w * 0.07 + (rand(cut + index * 7) - 0.5) * w * 0.16 * (cut ? 1 : 0);

  const shots = arenaShots(variant, duration);
  const last = [...shots].reverse().find((shot) => shot <= t);
  const sinceShot = last === undefined ? 9 : t - last;
  const recoil = Math.max(0, 1 - sinceShot / 0.14);
  const shotNumber = last === undefined ? 0 : shots.indexOf(last);

  drawArena(ctx, w, h, t * (variant === 'skill' ? 2.4 : 1), panX, index + cut);

  const horizon = h * 0.46;
  const bots = variant === 'intro' ? 0 : variant === 'chaos' ? 5 : variant === 'finale' ? 1 : 3;
  let aimX = w / 2;
  let aimY = h * 0.47;
  for (let i = 0; i < bots; i++) {
    const seed = index * 31 + cut * 13 + i;
    const depth = 0.55 + rand(seed) * 0.75;
    const strafe = Math.sin(t * (1.4 + rand(seed + 1) * 2) + i * 2) * w * 0.07;
    const x = w * (0.2 + ((i + rand(seed + 2) * 0.6) / Math.max(1, bots)) * 0.62) + strafe + panX * 0.6;
    const y = horizon + depth * 62 * s;
    const jump = variant === 'skill' ? Math.max(0, Math.sin(t * 4 + i * 1.7)) * 80 * s : 0;
    const hit = sinceShot < 0.1 && shotNumber % bots === i ? 1 : 0;
    drawBot(ctx, x, y - jump, depth * s, i % 2 ? ORANGE : BLUE, hit, Math.sin(t * 3 + i) * 0.1);
    if (i === shotNumber % bots) {
      aimX = x;
      aimY = y - jump - 70 * depth * s;
    }
    // Enemy return fire
    if (variant === 'chaos' && (t * 3 + i) % 1 < 0.12) {
      ctx.save();
      ctx.strokeStyle = i % 2 ? ORANGE : BLUE;
      ctx.lineWidth = 3;
      ctx.shadowColor = ctx.strokeStyle;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.moveTo(x, y - jump - 62 * depth * s);
      ctx.lineTo(rand(seed + Math.floor(t * 3)) * w, h);
      ctx.stroke();
      ctx.restore();
    }
  }

  if (variant !== 'intro') {
    const weapon = variant === 'action' ? Math.floor(t / (duration / 3)) % 3 : variant === 'finale' ? 2 : (index + cut) % 3;
    const sinceSwap = variant === 'action' ? t % (duration / 3) : cutTime;
    const raise = outCubic(sinceSwap / 0.28);

    if (sinceShot < 0.08) {
      const mx = w * 0.7 - (weapon === 2 ? 430 : weapon === 1 ? 300 : 340) * s;
      const my = h * 0.99 - (weapon === 2 ? 196 : 170) * s;
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.strokeStyle = '#FFE2A8';
      ctx.lineWidth = 4 * s;
      ctx.beginPath();
      ctx.moveTo(mx, my);
      ctx.lineTo(aimX, aimY);
      ctx.stroke();
      const flash = ctx.createRadialGradient(mx, my, 0, mx, my, 130 * s);
      flash.addColorStop(0, '#FFFFFF');
      flash.addColorStop(0.25, ORANGE);
      flash.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = flash;
      ctx.fillRect(mx - 130 * s, my - 130 * s, 260 * s, 260 * s);
      ctx.restore();
    }
    drawWeapon(ctx, w, h, weapon, recoil, Math.sin(t * 7), raise);
    crosshair(ctx, aimX, aimY, recoil * 14, sinceShot < 0.18 && bots ? 1 : 0);

    // HUD
    ctx.save();
    ctx.font = `700 ${Math.round(24 * s)}px ${DISPLAY}`;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(4,10,20,0.7)';
    ctx.fillRect(w * 0.05, h * 0.86, 210 * s, 44 * s);
    ctx.fillStyle = BLUE;
    ctx.fillRect(w * 0.05 + 12 * s, h * 0.86 + 17 * s, 120 * s, 10 * s);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(WEAPONS[weapon], w * 0.05 + 140 * s, h * 0.86 + 22 * s);
    if (variant === 'chaos' || variant === 'skill' || variant === 'finale') {
      ctx.textAlign = 'right';
      const kills = shots.filter((shot, i) => shot <= t && i % 4 === 3).length;
      for (let k = 0; k < Math.min(3, kills); k++) {
        ctx.fillStyle = k ? 'rgba(255,255,255,0.55)' : ORANGE;
        ctx.fillText(`YOU  ▸  BOT_${(index * 7 + kills - k) % 90}`, w * 0.95, h * 0.14 + k * 34 * s);
      }
    }
    ctx.restore();

    // Damage flash in the thick of the fight
    if ((variant === 'chaos' || variant === 'finale') && (t * 1.3) % 1 < 0.08) {
      const red = ctx.createRadialGradient(w / 2, h / 2, h * 0.3, w / 2, h / 2, w * 0.65);
      red.addColorStop(0, 'rgba(255,0,0,0)');
      red.addColorStop(1, 'rgba(255,40,20,0.45)');
      ctx.fillStyle = red;
      ctx.fillRect(0, 0, w, h);
    }
  }

  const headline = scene.headline.toUpperCase();
  const size = Math.round(Math.min(w, h) * 0.095);

  if (variant === 'intro') {
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(0, 0, w, h);
    if (isLogo) {
      logo(ctx, w, h, h * 0.45, (t - 0.9) / 0.7);
      title(ctx, headline.replace(/DEADSHOT(\.IO)?/g, '').trim(), w / 2, h * 0.72, size * 0.7, w * 0.8, (t - 2.4) / 0.4, BLUE);
    } else title(ctx, headline, w / 2, h * 0.45, size * 1.4, w * 0.86, (t - 0.8) / 0.6);
  } else if (variant === 'finale') {
    // Fight first, then the end card.
    const card = duration * 0.45;
    if (t > card) {
      ctx.fillStyle = `rgba(1,3,8,${clamp((t - card) / 0.5) * 0.86})`;
      ctx.fillRect(0, 0, w, h);
      if (isLogo) logo(ctx, w, h, h * 0.36, (t - card - 0.2) / 0.6);
      title(ctx, 'ENTER THE ARENA.', w / 2, h * 0.66, size * 0.8, w * 0.86, (t - card - 1.1) / 0.4);
      title(ctx, 'PROVE YOUR SKILL.', w / 2, h * 0.77, size * 0.8, w * 0.86, (t - card - 1.8) / 0.4, ORANGE);
    } else title(ctx, headline, w / 2, h * 0.2, size, w * 0.8, (t - 0.3) / 0.35);
  } else {
    const gone = t > Math.min(3.2, duration * 0.45);
    if (!gone) title(ctx, headline, w / 2, h * 0.2, size, w * 0.8, (t - 0.25) / 0.35);
    else if (isLogo) title(ctx, 'DEADSHOT.IO', w * 0.13, h * 0.09, size * 0.34, w * 0.2, 1);
  }

  // The trailer opens from black; later scenes and rapid cuts start on a white flash.
  if (variant === 'intro' && t < 0.8) {
    ctx.fillStyle = `rgba(0,0,0,${1 - t / 0.8})`;
    ctx.fillRect(0, 0, w, h);
  }
  const flash = variant === 'intro' ? 0 : Math.max(0, 1 - cutTime / 0.14);
  if (flash > 0) {
    ctx.fillStyle = `rgba(200,235,255,${flash * 0.65})`;
    ctx.fillRect(0, 0, w, h);
  }
}
