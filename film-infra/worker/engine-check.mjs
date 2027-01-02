// Local check of the film engine without a browser: a stand-in 2D context that accepts every call.
// It catches thrown errors and checks text boxes stay inside the frame. It does not check how frames look.
// Run: node film-infra/worker/engine-check.mjs [timeline.json]
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = path.dirname(fileURLToPath(import.meta.url));
const tlFile = process.argv[2] ?? path.join(here, '..', 'test', 'reamplify-timeline.json');
const timeline = JSON.parse(readFileSync(tlFile, 'utf8'));

function fakeContext() {
  const state = { font: '16px x' };
  const fn = () => undefined;
  const grad = { addColorStop: fn };
  return new Proxy(state, {
    get(target, key) {
      if (key === 'measureText') return (s) => ({ width: String(s).length * (parseFloat(/(\d+(\.\d+)?)px/.exec(target.font)?.[1] ?? '16') * 0.52) });
      if (key === 'createRadialGradient' || key === 'createLinearGradient') return () => grad;
      if (key === 'getImageData') return (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) });
      if (key in target) return target[key];
      return fn;
    },
    set(target, key, value) {
      target[key] = value;
      return true;
    },
  });
}
const canvas = (w, h) => ({ width: w, height: h, getContext: () => fakeContext() });
const sandbox = { document: { createElement: () => canvas(1, 1) }, Math, console };
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(readFileSync(path.join(here, '..', '..', 'public', 'film-engine', 'engine.js'), 'utf8'), sandbox);

const W = timeline.width ?? 1920;
const H = timeline.height ?? 1080;
const fakeImg = { width: 1920, height: 5200 };
const images = Object.fromEntries([...Object.keys(timeline.assets?.images ?? {}), ...Object.keys(timeline.assets?.svgs ?? {})].map((k) => [k, fakeImg]));
const points = {};
for (const k of Object.keys(timeline.assets?.points ?? {})) points[k] = Array.from({ length: 5000 }, (_, i) => [Math.sin(i) * 0.8, Math.cos(i * 1.3) * 0.8, 0, i % 30]);
const diagrams = Object.fromEntries(Object.keys(timeline.assets?.diagrams ?? {}).map((k) => [k, { base: fakeImg, layers: [1, 2, 3].map((step) => ({ step, img: fakeImg })) }]));
const film = sandbox.SnowFilm.createFilm(canvas(W, H), timeline, { images, points, diagrams });
console.log(`stand-in assets: ${Object.keys(images).length} images, ${Object.keys(points).length} point sets, ${Object.keys(diagrams).length} designed diagrams`);

const fps = timeline.fps ?? 30;
let frames = 0;
let outside = 0;
let tiny = 0;
const examples = [];
const t0 = performance.now();
for (let f = 0; f < timeline.durationSec * fps; f += 3) {
  const t = f / fps;
  const boxes = film.seek(t);
  frames++;
  for (const b of boxes) {
    if (b.alpha < 0.5) continue;
    if (b.x < W * 0.02 || b.y < H * 0.02 || b.x + b.w > W * 0.98 || b.y + b.h > H * 0.98) {
      outside++;
      if (examples.length < 8) examples.push(`t=${t.toFixed(1)} ${b.id} "${String(b.text).slice(0, 40)}" x=${Math.round(b.x)} w=${Math.round(b.w)} y=${Math.round(b.y)}`);
    }
    if (b.size < 18) tiny++;
  }
}
console.log(`engine ran ${frames} frames without throwing in ${Math.round(performance.now() - t0)} ms (stand-in context).`);
console.log(`text boxes outside the safe area: ${outside}; text under 18 px: ${tiny}`);
for (const e of examples) console.log('  ' + e);
