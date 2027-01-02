// Local check of the engine's toolbox for designed scenes and of the model shot, on a stand-in 2D context (no browser).
// A scene that calls every toolbox function must run at many times without throwing; text must be recorded in the boxes.
// Run: node film-infra/worker/scene-check.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = path.dirname(fileURLToPath(import.meta.url));
function fakeContext() {
  const state = { font: '16px x', globalAlpha: 1, fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, filter: 'none' };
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

// a scene that uses every tool
const code = `
s.grid('blueprint', { spacing: 48, alpha: 0.14 });
s.glow(s.w * 0.5, s.h * 0.4, 380 * s.U, 'accent', 0.22);
s.particles(7, 120, s.t, { speed: 10 });
const enter = s.ease.out(s.at(s.t, 0, 0.9));
s.kinetic(s.data.words, s.w * 0.08, s.h * 0.12, s.t, { size: 72, highlight: ['unknown'], maxWidth: s.w * 0.7 });
s.text(s.data.heading, s.w * 0.08, s.h * 0.38, { size: 88, weight: 700, color: 'accent', maxWidth: s.w * 0.8, alpha: enter });
s.text(s.data.text, s.w * 0.08, s.h * 0.55, { size: 40, color: 'muted', maxWidth: s.w * 0.7, maxLines: 3 });
s.counter('1,200', s.w * 0.7, s.h * 0.2, s.at(s.t, 0.3, 1.8), { size: 120 });
s.bars(s.w * 0.6, s.h * 0.5, 600 * s.U, 200 * s.U, [3, 7, 5], ['a', 'b', 'c'], s.p, { focus: 1 });
s.ring(s.w * 0.06, s.h * 0.34, 500 * s.U, 140 * s.U, s.at(s.t, 0.5, 1.5), {});
s.arrow(s.w * 0.1, s.h * 0.7, s.w * 0.4, s.h * 0.7, s.at(s.t, 0.4, 1.4), {});
s.isoBox(0, 0, 2, 2, 90, { ox: s.w * 0.8, oy: s.h * 0.62 });
s.codeBlock(['const a = 1;', 'run(a);'], s.w * 0.06, s.h * 0.6, { size: 24, p: s.p, highlight: [1], width: 700 * s.U });
s.image('pic', s.w * 0.62, s.h * 0.08, 520 * s.U, 300 * s.U, { fit: 'cover', radius: 16 });
s.grain(s.t, 0.05);
s.vignette(0.4);
`;
const timeline = {
  durationSec: 12,
  width: 1920,
  height: 1080,
  palette: { bg: '#0b0a10', surface: '#15131d', text: '#f4f1ff', muted: '#a9a4bd', accent: '#a78bfa', accent2: '#5eead4' },
  events: [
    { id: 'bg', type: 'background', start: 0, end: 12 },
    { id: 's1', type: 'scene', start: 0, end: 6, scene: 's1' },
    { id: 'm1', type: 'model', start: 6, end: 12, model: 'mdl', rpm: 9, startAngle: 0.4, elevation: 0.28 },
  ],
  words: [],
  scenes: { s1: { code, data: { heading: 'Unknown stays unknown', text: 'keeps unknown as unknown and reports a score interval', words: 'Unknown stays unknown'.split(' ').map((w, i) => ({ w, t: 0.3 + i * 0.4 })) } } },
};
const drawn = [];
const modelCanvas = { width: 1920, height: 1080 };
const film = sandbox.SnowFilm.createFilm(canvas(1920, 1080), timeline, { images: { pic: { width: 1600, height: 900 } }, points: {}, diagrams: {}, models: { mdl: { draw: (angle, t, el) => (drawn.push([angle, t, el]), modelCanvas) } } });
assert.equal(JSON.stringify(film.sceneErrors), '{}', 'the scene compiles');

let frames = 0;
let texts = 0;
for (let f = 0; f < 12 * 30; f += 3) {
  const boxes = film.seek(f / 30);
  frames++;
  if (f / 30 < 6) texts += boxes.filter((b) => b.id === 'scene').length;
}
assert.equal(JSON.stringify(film.sceneErrors), '{}', 'the scene ran without errors');
assert.ok(texts > 40, `scene text is recorded in the boxes (${texts})`);
assert.ok(drawn.length > 20, 'the model was drawn on every frame of its shot');
assert.ok(drawn.every(([a, t]) => t >= 0 && a > 0), 'model angle grows with time');
assert.ok(drawn[drawn.length - 1][0] > drawn[0][0], 'the model turns');

// a scene that throws is skipped, counted, and does not stop the film
const broken = sandbox.SnowFilm.createFilm(canvas(1920, 1080), { ...timeline, scenes: { s1: { code: 's.nothing.here();', data: {} } } }, { images: {}, points: {}, diagrams: {}, models: {} });
for (let f = 0; f < 60; f += 10) broken.seek(f / 30);
assert.ok(broken.sceneErrors.s1, 'the error is counted');
console.log(`scene checks: all passed (${frames} frames, ${texts} scene texts, ${drawn.length} model draws)`);
