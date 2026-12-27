import { describe, expect, it } from "vitest";
import { resolveScene } from "../../video/src/build.ts";
import { publishedToInput } from "../../video/src/published.ts";
// The presenter's camera picture and the pointer and pen are part of the video: what a viewer sees in the player is what the file shows.
const scene = (extra = {}) => ({
  key: "s1", title: "One", diagram: null, highlights: [], layers: [], camera: null, trim: null, cuts: null, durationMs: null,
  recordingMs: 10_000, voiceUrl: "https://example.test/voice", segments: [], code: null,
  ...extra,
});
const LAYOUT = { shape: "round", corner: "bottom-right", size: "medium", mirror: true };
describe("a scene with a camera recording", () => {
  it("keeps the face layout, and drops it when there is no sound file to play", () => {
    expect(resolveScene(scene({ face: LAYOUT })).face).toEqual(LAYOUT);
    expect(resolveScene(scene({ face: LAYOUT, voiceUrl: null })).face).toBeNull();
    expect(resolveScene(scene()).face).toBeNull();
  });
  it("has no face and no pointer on a card", () => {
    const card = resolveScene(scene({ recordingMs: null, voiceUrl: null, durationMs: 4000, face: LAYOUT, annotations: [["m", 100, 5, 5]] }));
    expect(card.face).toBeNull();
    expect(card.annotations).toEqual([]);
  });
});
describe("the pointer and pen in the scene's own time", () => {
  it("moves each event to the heard time after a trim and a cut, and drops what is not heard", () => {
    const events = [
      ["m", 500, 1000, 1000], // before the trim
      ["c", 2500, 2000, 2000], // 500 ms into the trimmed scene
      ["m", 4500, 3000, 3000], // inside the cut
      ["s", 6000, "#ff9a3d", [[0, 10, 10], [200, 20, 20]]], // after the cut: 6000 - 2000 - 1000 = 3000
      ["m", 9500, 4000, 4000], // after the trim end
    ];
    const out = resolveScene(scene({ trim: { start_ms: 2000, end_ms: 9000 }, cuts: [{ start_ms: 4000, end_ms: 5000 }], annotations: events })).annotations;
    expect(out.map((event) => [event[0], event[1]])).toEqual([["c", 500], ["s", 3000]]);
    expect(out[1][3]).toEqual([[0, 10, 10], [200, 20, 20]]);
  });
});
describe("a published tour", () => {
  const content = (kind) => ({
    tour: { presenter: { shape: "rectangle", corner: "top-left", size: "large", mirror: false }, scenes: [{ key: "a", title: "A", recording: { id: "r1", duration_ms: 5000 } }, { key: "b", title: "B", presenter: LAYOUT, recording: { id: "r2" } }] },
    diagrams: {},
    transcripts: {},
    recordings: { r1: { duration_ms: 5000, kind }, r2: { duration_ms: 3000, kind } },
    annotations: { r1: { v: 1, events: [["m", 100, 500, 500]] } },
  });
  const urls = { voice: { r1: "https://example.test/r1", r2: "https://example.test/r2" }, pictures: {} };
  it("draws the camera in the scene's own layout, else the tour's, and brings its pointer along", () => {
    const input = publishedToInput({ title: "T", content: content("video") }, urls);
    expect(input.scenes[0].face).toMatchObject({ shape: "rectangle", corner: "top-left" });
    expect(input.scenes[1].face).toMatchObject(LAYOUT);
    expect(input.scenes[0].annotations).toEqual([["m", 100, 500, 500]]);
    expect(input.scenes[1].annotations).toEqual([]);
  });
  it("draws no face for an audio recording", () => {
    const input = publishedToInput({ title: "T", content: content("audio") }, urls);
    expect(input.scenes.map((s) => s.face)).toEqual([null, null]);
  });
});
