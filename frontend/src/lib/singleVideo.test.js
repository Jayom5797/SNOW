import { describe, expect, it } from "vitest";
import { DEFAULT_CARD_MS, heardLength, layoutScenes, mediaTimeAt, sceneAtTime } from "./singleVideo.js";

const recorded = (key, recordingMs, extra = {}) => ({ key, recordingMs, durationMs: null, media: { status: "ready" }, ...extra });
const card = (key, durationMs = null) => ({ key, recordingMs: null, durationMs, media: { status: "none" } });

describe("heardLength", () => {
  it("is the recording, less the trim and the cuts", () => {
    expect(heardLength(recorded("a", 10000))).toBe(10000);
    expect(heardLength(recorded("a", 10000, { trim: { start_ms: 1000, end_ms: 9000 } }))).toBe(8000);
    expect(heardLength(recorded("a", 10000, { cuts: [{ start_ms: 2000, end_ms: 3000 }, { start_ms: 5000, end_ms: 5500 }] }))).toBe(8500);
    expect(heardLength(recorded("a", 10000, { trim: { start_ms: 4000, end_ms: 9000 }, cuts: [{ start_ms: 2000, end_ms: 4500 }] }))).toBe(4500);
  });
  it("is the card's own length, or a short default when it has none", () => {
    expect(heardLength(card("c", 6000))).toBe(6000);
    expect(heardLength(card("c"))).toBe(DEFAULT_CARD_MS);
  });
  it("uses the real length of a recording when the tour does not say", () => {
    expect(heardLength(recorded("a", null), 7000)).toBe(7000);
    expect(heardLength(recorded("a", null))).toBe(0);
  });
});

describe("layoutScenes and sceneAtTime", () => {
  const scenes = [recorded("a", 10000, { cuts: [{ start_ms: 2000, end_ms: 3000 }] }), card("b", 4000), recorded("c", 5000)];
  const layout = layoutScenes(scenes);
  it("puts the scenes one after the other", () => {
    expect(layout.lengths).toEqual([9000, 4000, 5000]);
    expect(layout.offsets).toEqual([0, 9000, 13000]);
    expect(layout.total).toBe(18000);
  });
  it("finds the scene a time falls in", () => {
    expect(sceneAtTime(layout, 0)).toEqual({ index: 0, heard: 0 });
    expect(sceneAtTime(layout, 8999)).toEqual({ index: 0, heard: 8999 });
    expect(sceneAtTime(layout, 9000)).toEqual({ index: 1, heard: 0 });
    expect(sceneAtTime(layout, 15000)).toEqual({ index: 2, heard: 2000 });
    expect(sceneAtTime(layout, 99999)).toEqual({ index: 2, heard: 5000 });
    expect(sceneAtTime(layout, -5)).toEqual({ index: 0, heard: 0 });
    expect(sceneAtTime(layoutScenes([]), 10)).toEqual({ index: 0, heard: 0 });
  });
});

describe("mediaTimeAt", () => {
  const scene = recorded("a", 10000, { trim: { start_ms: 1000, end_ms: 9000 }, cuts: [{ start_ms: 3000, end_ms: 4000 }, { start_ms: 6000, end_ms: 6500 }] });
  it("starts at the trim and jumps over each cut", () => {
    expect(mediaTimeAt(scene, 0)).toBe(1000);
    expect(mediaTimeAt(scene, 1999)).toBe(2999);
    expect(mediaTimeAt(scene, 2000)).toBe(4000);
    expect(mediaTimeAt(scene, 4500)).toBe(7000);
  });
  it("is the plain time with nothing cut", () => {
    expect(mediaTimeAt(recorded("a", 5000), 1234)).toBe(1234);
  });
  it("ignores a cut that ends before the trim starts", () => {
    expect(mediaTimeAt(recorded("a", 10000, { trim: { start_ms: 5000, end_ms: 9000 }, cuts: [{ start_ms: 1000, end_ms: 2000 }] }), 500)).toBe(5500);
  });
});
