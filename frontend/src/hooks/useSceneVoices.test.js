import { describe, expect, it } from "vitest";
import { voicelessIndexes } from "./useSceneVoices.js";

const content = {
  scenes: [
    { key: "scene-1", notes: "Opening line." },
    { key: "scene-2", notes: "Has a voice already.", recording: { id: "r", duration_ms: 3000, kind: "audio" } },
    { key: "scene-3", notes: "   " },
    { key: "scene-4", notes: "Says something." },
    { key: "scene-5", notes: "Still being built." },
  ],
};
const ready = (n) => Array.from({ length: n }, () => ({ status: "ready" }));

describe("voicelessIndexes", () => {
  it("lists built scenes that have a script and no recording", () => {
    expect(voicelessIndexes(content, ready(5))).toEqual([0, 3, 4]);
  });
  it("leaves out scenes that are not built yet", () => {
    const states = ready(5).map((state, i) => (i === 4 ? { status: "building" } : state));
    expect(voicelessIndexes(content, states)).toEqual([0, 3]);
  });
  it("copes with a draft that is not loaded yet", () => {
    expect(voicelessIndexes(null, ready(3))).toEqual([]);
    expect(voicelessIndexes({ scenes: [] }, ready(3))).toEqual([]);
  });
});