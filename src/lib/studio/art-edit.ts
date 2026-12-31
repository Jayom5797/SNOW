/** Editor-only: find, select and measure the AI components drawn on the canvas. */
import type { Storyboard } from '../schemas';
import { drawComponents, type ArtComponent } from './scene-art';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const SCALE = 0.25; // measuring at quarter size is plenty for selection boxes
let canvas: HTMLCanvasElement | null = null;

/** Renders one component alone and returns its pixels. */
function solo(component: ArtComponent, storyboard: Storyboard, sceneIndex: number, time: number, w: number, h: number) {
  canvas ??= document.createElement('canvas');
  canvas.width = Math.round(w * SCALE);
  canvas.height = Math.round(h * SCALE);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.scale(SCALE, SCALE);
  drawComponents(ctx, [{ ...component, hidden: false }], storyboard.scenes[sceneIndex], storyboard.palette, w, h, time);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

/** Bounds of the visible pixels, in frame coordinates. */
export function componentBox(
  component: ArtComponent,
  storyboard: Storyboard,
  sceneIndex: number,
  time: number,
  w: number,
  h: number
): Box | null {
  const image = solo(component, storyboard, sceneIndex, time, w, h);
  let left = image.width;
  let top = image.height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      if (image.data[(y * image.width + x) * 4 + 3] > 24) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
  }
  if (right < 0) return null;
  return { x: left / SCALE, y: top / SCALE, w: (right - left + 1) / SCALE, h: (bottom - top + 1) / SCALE };
}

const isBackdrop = (box: Box, w: number, h: number) => box.w > w * 0.96 && box.h > h * 0.96;

/** Topmost component under the pointer. A full-frame backdrop is picked only if nothing else is. */
export function hitComponent(
  components: ArtComponent[],
  storyboard: Storyboard,
  sceneIndex: number,
  time: number,
  w: number,
  h: number,
  x: number,
  y: number
): number {
  let backdrop = -1;
  for (let i = components.length - 1; i >= 0; i--) {
    if (components[i].hidden) continue;
    const image = solo(components[i], storyboard, sceneIndex, time, w, h);
    const px = Math.min(image.width - 1, Math.max(0, Math.round(x * SCALE)));
    const py = Math.min(image.height - 1, Math.max(0, Math.round(y * SCALE)));
    // Look a few pixels around the pointer so thin shapes are easy to click.
    let solid = false;
    for (let dy = -2; dy <= 2 && !solid; dy++) {
      for (let dx = -2; dx <= 2 && !solid; dx++) {
        const at = ((py + dy) * image.width + px + dx) * 4 + 3;
        solid = (image.data[at] ?? 0) > 24;
      }
    }
    if (!solid) continue;
    const box = componentBox(components[i], storyboard, sceneIndex, time, w, h);
    if (box && isBackdrop(box, w, h)) backdrop = i;
    else return i;
  }
  return backdrop;
}

export const corners = (b: Box): Array<[number, number]> => [
  [b.x, b.y],
  [b.x + b.w, b.y],
  [b.x, b.y + b.h],
  [b.x + b.w, b.y + b.h],
];

/** Dashed frame, corner handles and a name tag, like the built-in layers have. */
export function drawSelection(ctx: CanvasRenderingContext2D, box: Box, label: string, locked: boolean) {
  const color = locked ? '#E07A5F' : '#E9AD52';
  const w = ctx.canvas.width;
  // Keep the frame and handles on screen even for edge-to-edge components.
  const b = {
    x: Math.max(6, box.x),
    y: Math.max(6, box.y),
    w: Math.min(w - 6, box.x + box.w) - Math.max(6, box.x),
    h: Math.min(ctx.canvas.height - 6, box.y + box.h) - Math.max(6, box.y),
  };
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.setLineDash(locked ? [] : [9, 6]);
  ctx.strokeRect(b.x, b.y, b.w, b.h);
  ctx.setLineDash([]);
  ctx.fillStyle = color;
  for (const [x, y] of corners(b)) ctx.fillRect(x - 7, y - 7, 14, 14);
  ctx.font = '700 15px "JetBrains Mono", monospace';
  const tag = `<${label} />${locked ? ' [LOCKED]' : ''}`;
  const tw = ctx.measureText(tag).width + 18;
  const tx = Math.max(6, Math.min(w - tw - 6, b.x));
  const ty = Math.max(6, b.y - 30);
  ctx.fillRect(tx, ty, tw, 24);
  ctx.fillStyle = '#0B1018';
  ctx.textBaseline = 'middle';
  ctx.fillText(tag, tx + 9, ty + 12);
  ctx.restore();
}

/** Distinct hex colors written in a component, so each can be recolored. */
export function codeColors(code: string): string[] {
  return [...new Set((code.match(/#[0-9a-fA-F]{6}\b/g) || []).map((c) => c.toUpperCase()))].slice(0, 10);
}
