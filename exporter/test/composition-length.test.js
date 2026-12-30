import { describe, expect, it } from "vitest";
import { resolveScene } from "../../video/src/build.ts";
import { publishedToInput } from "../../video/src/published.ts";

// A scene written as code is timed for the length its director gave it. A voice that is shorter plays at the start and the scene runs on,
// instead of being cut to the voice half way through its own animation.
const scene = (extra = {}) => ({
  key: "s1", title: "One", diagram: null, highlights: [], layers: [], camera: null, trim: null, cuts: null, durationMs: 9000,
  recordingMs: 4000, voiceUrl: "https://example.test/voice", segments: [], code: null,
  ...extra,
});
const composition = { js: "exports.Scene = () => null;", facts: {}, pictures: {} };

describe("the length of a scene written as code", () => {
  it("runs to its planned length when the voice is shorter", () => {
    expect(resolveScene(scene({ composition })).durationMs).toBe(9000);
  });
  it("runs to the voice when the voice is longer", () => {
    expect(resolveScene(scene({ composition, recordingMs: 12000 })).durationMs).toBe(12000);
  });
  it("is still cut to the voice for an ordinary scene", () => {
    expect(resolveScene(scene()).durationMs).toBe(4000);
  });
  it("keeps the planned length when a published tour is read for the export", () => {
    const content = { tour: { schema: 2, scenes: [{ key: "s1", title: "One", duration_ms: 9000, recording: { id: "r1", duration_ms: 4000 }, composition: { source: "QQ==", js: Buffer.from("exports.Scene = () => null;").toString("base64"), facts: {} } }, { key: "s2", title: "Two", duration_ms: 9000, recording: { id: "r1", duration_ms: 4000 } }] }, diagrams: {}, recordings: { r1: { kind: "audio", mime: "audio/mpeg", duration_ms: 4000 } }, transcripts: {}, annotations: {}, files: {} };
    const input = publishedToInput({ title: "x", content }, { voice: { r1: "https://example.test/v" }, pictures: {} }, { designed: true });
    expect(input.scenes[0].durationMs).toBe(9000);
    expect(input.scenes[1].durationMs).toBeNull();
  });
});
