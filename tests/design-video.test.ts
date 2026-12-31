// One model per video: fake server, no real API calls.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { designVideo } from '../src/lib/design-client';
import type { Storyboard } from '../src/lib/schemas';

const ids = ['a', 'b', 'c', 'd'];
const storyboard = { scenes: ids.map((id) => ({ id })) } as unknown as Storyboard;

/** `fails(scene, model)` decides which requests return an error. */
function fakeServer(fails: (sceneId: string, model: number) => boolean) {
  const calls: Array<{ sceneId: string; attempt: number; save: boolean }> = [];
  globalThis.fetch = (async (_url: unknown, init: { body: string }) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    const data = fails(body.sceneId, body.attempt)
      ? { error: 'busy' }
      : { components: [{ name: `m${body.attempt}`, code: '' }], model: `model-${body.attempt}`, modelIndex: body.attempt, keyNumber: 4 };
    return { ok: true, json: async () => data };
  }) as unknown as typeof fetch;
  return calls;
}
const modelsUsed = (art: Record<string, { components: Array<{ name: string }> }>) => [...new Set(Object.values(art).map((a) => a.components[0].name))];

test('every scene uses the first model, and nothing is saved per scene', async () => {
  const calls = fakeServer(() => false);
  const { art, missing } = await designVideo('job', storyboard, ids, undefined, () => undefined);
  assert.equal(missing, 0);
  assert.deepEqual(modelsUsed(art), ['m0']);
  assert.equal(calls.length, 4);
  assert.ok(calls.every((c) => c.attempt === 0 && c.save === false));
});

test('a scene that fails twice moves the whole video to the next model', async () => {
  const calls = fakeServer((scene, model) => model === 0 && scene === 'b');
  const { art, missing } = await designVideo('job', storyboard, ids, undefined, () => undefined);
  assert.equal(missing, 0);
  assert.deepEqual(modelsUsed(art), ['m1']);
  assert.equal(Object.keys(art).length, 4);
  assert.equal(calls.filter((c) => c.sceneId === 'b' && c.attempt === 0).length, 2);
});

test('one retry that succeeds keeps the video on the same model', async () => {
  let failures = 1;
  fakeServer((scene) => scene === 'c' && failures-- > 0);
  const { art } = await designVideo('job', storyboard, ids, undefined, () => undefined);
  assert.deepEqual(modelsUsed(art), ['m0']);
});

test('when no model finishes every scene, the fullest single-model set is kept', async () => {
  fakeServer((scene, model) => scene === 'd' || model === 2);
  const { art, missing } = await designVideo('job', storyboard, ids, undefined, () => undefined);
  assert.equal(missing, 1);
  const { d, ...drawnByAi } = art;
  assert.equal(modelsUsed(drawnByAi).length, 1);
  assert.equal(d.components.at(-1)?.name, 'Title', 'the unfinished scene gets a built-in template');
});
