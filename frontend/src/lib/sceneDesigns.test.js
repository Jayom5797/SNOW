import { describe, expect, it, vi } from "vitest";
import { applyDesign, designableIndexes, designedKeysOf, sceneKeyOf } from "./sceneDesigns.js";
import { emptyScene } from "../../../shared/tour-schema.js";
import { encodeCode } from "../../../shared/code-text.js";

const outline = { scenes: [{ layout: "title" }, { layout: "result" }, { layout: "code" }, { layout: "stats" }, { layout: "steps" }, { layout: "end" }] };
const ready = outline.scenes.map(() => ({ status: "ready" }));

describe("designableIndexes", () => {
  it("picks the result, steps and stats scenes that are built and not designed yet", () => {
    expect(designableIndexes(outline, ready, new Set())).toEqual([1, 3, 4]);
  });
  it("leaves out scenes that are still being built, failed, or already designed", () => {
    const states = ready.map((state, i) => (i === 1 ? { status: "building" } : i === 3 ? { status: "failed" } : state));
    expect(designableIndexes(outline, states, new Set([sceneKeyOf(4)]))).toEqual([]);
    expect(designableIndexes(outline, ready, new Set([sceneKeyOf(1)]))).toEqual([3, 4]);
  });
  it("stops at the number of designed scenes a tour may hold", () => {
    const many = { scenes: Array.from({ length: 12 }, () => ({ layout: "result" })) };
    expect(designableIndexes(many, many.scenes.map(() => ({ status: "ready" })), new Set()).length).toBe(10);
    expect(designableIndexes(many, many.scenes.map(() => ({ status: "ready" })), new Set(["a", "b", "c", "d", "e", "f", "g", "h", "i"])).length).toBe(1);
  });
  it("names scenes the way an outline becomes a tour", () => {
    expect(sceneKeyOf(0)).toBe("scene-1");
    expect(designedKeysOf({ scenes: [{ key: "scene-1" }, { key: "scene-2", composition: {} }] })).toEqual(new Set(["scene-2"]));
  });
});

describe("applyDesign", () => {
  const composition = { source: encodeCode("export const Scene = () => null;"), js: encodeCode("exports.Scene = function () { return null; };"), facts: { title: "T" } };
  const layer = { key: "l1", kind: "text", x: 1000, y: 1000, w: 5000, text: "Hello", size: "large", style: "plain" };
  const content = { schema: 2, scenes: [{ ...emptyScene("scene-1", "One"), layers: [layer] }] };
  function fake(drafts) {
    const calls = [];
    const backend = {
      from: () => ({
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: drafts.shift() ?? null }) }) }),
        update: (change) => ({ eq: () => ({ eq: () => ({ select: () => ({ maybeSingle: async () => { calls.push(change); return { data: calls.length >= (fake.failFirst ? 2 : 1) ? { revision: 2 } : null }; } }) }) }) }),
      }),
    };
    return { backend, calls };
  }
  it("says so when the scene is no longer in the tour", async () => {
    const { backend } = fake([{ id: "d", revision: 1, content }]);
    const result = await applyDesign({ tourId: "t", sceneKey: "scene-9", composition }, { backend });
    expect(result).toMatchObject({ ok: false, message: expect.stringMatching(/no longer in the tour/) });
  });
  it("reports a draft that cannot be read", async () => {
    const { backend } = fake([]);
    expect((await applyDesign({ tourId: "t", sceneKey: "scene-1", composition }, { backend })).ok).toBe(false);
  });
  it("puts the designed version on the scene and keeps its layers", async () => {
    const { backend, calls } = fake([{ id: "d", revision: 1, content }]);
    const result = await applyDesign({ tourId: "t", sceneKey: "scene-1", composition }, { backend });
    expect(result).toEqual({ ok: true });
    expect(calls[0].content.scenes[0].composition).toEqual(composition);
    expect(calls[0].content.scenes[0].layers).toHaveLength(1);
  });
  it("reads the draft again and tries once more when somebody saved it first", async () => {
    fake.failFirst = true;
    const { backend, calls } = fake([{ id: "d", revision: 1, content }, { id: "d", revision: 2, content }]);
    const result = await applyDesign({ tourId: "t", sceneKey: "scene-1", composition }, { backend });
    fake.failFirst = false;
    expect(result).toEqual({ ok: true });
    expect(calls).toHaveLength(2);
  });
  it("refuses a designed version the tour format does not accept, and says why", async () => {
    const { backend, calls } = fake([{ id: "d", revision: 1, content }]);
    const result = await applyDesign({ tourId: "t", sceneKey: "scene-1", composition: { source: "!!", js: "!!", facts: {} } }, { backend });
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/designed version/);
    expect(calls).toHaveLength(0);
  });
});