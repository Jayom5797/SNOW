// Every built-in template must pass the sandbox and draw every kind of scene.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { StoryboardScene, StudioPalette } from '../src/lib/schemas';
import { drawComponents } from '../src/lib/studio/scene-art';
import { randomTemplate, TEMPLATE_NAMES, templateComponents } from '../src/lib/studio/templates';

const palette: StudioPalette = { background: '#081018', surface: '#122030', text: '#F4F8FC', muted: '#A9BCCF', accent: '#39C2C9', accentAlt: '#E9AD52' };
const gradient = { addColorStop() {} };
const drawn: string[] = [];
const ctx = new Proxy({} as Record<string, unknown>, {
  get: (t, name: string) => {
    if (name in t) return t[name];
    if (name.startsWith('create')) return () => gradient;
    if (name === 'measureText') return (s: string) => ({ width: s.length * 10 });
    if (name === 'fillText') return (s: string) => void drawn.push(s);
    return () => undefined;
  },
}) as unknown as CanvasRenderingContext2D;

const base = { id: 's', index: 0, title: 'T', kicker: 'K', durationSec: 8, headline: 'The sky ocean', subline: 'A wave above the dunes', narration: 'n', cameraMove: 'hold', transition: 'cut', visualPrompt: '', snowCueAction: '' };
const scenes = {
  title: { ...base, layout: 'title-card' },
  bullets: { ...base, layout: 'key-points', bullets: ['First point', 'Second point'] },
  diagram: { ...base, layout: 'diagram-flow', diagramNodes: [{ id: 'a', label: 'Alpha' }, { id: 'b', label: 'Beta' }] },
  stat: { ...base, layout: 'quote-stat', statValue: '42%', statLabel: 'of the sky' },
  compare: { ...base, layout: 'comparison', comparisonLeft: { label: 'Before', points: ['Dry'] }, comparisonRight: { label: 'After', points: ['Wet'] } },
} as unknown as Record<string, StoryboardScene>;

test('there are several templates and all draw every scene kind without errors', () => {
  assert.ok(TEMPLATE_NAMES.length >= 8);
  for (const name of TEMPLATE_NAMES) {
    const components = templateComponents(name);
    assert.ok(components.every((c) => c.code.length <= 8000));
    for (const [kind, scene] of Object.entries(scenes)) {
      for (const [w, h] of [[1280, 720], [720, 1280]]) {
        for (const time of [0, 0.7, 4, 7.9]) {
          assert.deepEqual(drawComponents(ctx, components, scene, palette, w, h, time), [], `${name} ${kind}`);
        }
      }
    }
  }
});

test('scene text and data appear in the drawing', () => {
  drawn.length = 0;
  for (const scene of Object.values(scenes)) drawComponents(ctx, templateComponents('Waves'), scene, palette, 1280, 720, 6);
  const text = drawn.join(' ');
  for (const word of ['sky', 'First point', 'Alpha', '42%', 'Before', 'Wet']) assert.ok(text.includes(word), word);
});

test('the random choice covers the whole list', () => {
  assert.equal(randomTemplate(() => 0), TEMPLATE_NAMES[0]);
  assert.equal(randomTemplate(() => 0.999999), TEMPLATE_NAMES.at(-1));
});
