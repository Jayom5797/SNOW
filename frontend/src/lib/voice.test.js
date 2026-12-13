import { describe, expect, it } from "vitest";
import { validateTour } from "../../../shared/tour-schema.js";
import { withMadeVoice, withoutVoiceLabel } from "./voice.js";

const ID = "5b1f0d6e-0000-4000-8000-0000000000aa";
const OLD = "5b1f0d6e-0000-4000-8000-0000000000bb";
const scene = { key: "scene-1", title: "Upload", notes: "Say this.", recording: { id: OLD, duration_ms: 4000, kind: "audio" }, trim: { start_ms: 100, end_ms: 3000 }, cuts: [{ start_ms: 500, end_ms: 900 }], highlights: [{ at_ms: 1000, nodes: ["a"], edges: [] }], diagram_id: null };

describe("withMadeVoice", () => {
  const made = withMadeVoice(scene, { recording_id: ID, duration_ms: 6200 }, "Joanna");
  it("replaces the recording and says a voice service made it", () => {
    expect(made.recording).toEqual({ id: ID, duration_ms: 6200, kind: "audio" });
    expect(made.voice).toEqual({ source: "ai", name: "Joanna" });
    expect(made.notes).toBe("Say this.");
  });
  it("drops what belonged to the old recording's timing", () => {
    expect(made).not.toHaveProperty("trim");
    expect(made).not.toHaveProperty("cuts");
    expect(made.highlights).toEqual([]);
  });
  it("is a scene the tour format accepts", () => {
    expect(validateTour({ schema: 2, scenes: [made] }).ok).toBe(true);
  });
});

describe("withoutVoiceLabel", () => {
  it("removes the label and keeps the rest", () => {
    const made = withMadeVoice(scene, { recording_id: ID, duration_ms: 6200 }, "Joanna");
    const back = withoutVoiceLabel(made);
    expect(back).not.toHaveProperty("voice");
    expect(back.recording.id).toBe(ID);
  });
});

describe("the tour format and a voice label", () => {
  const base = (voice) => ({ schema: 2, scenes: [{ ...scene, voice }] });
  it("refuses a label that is not an ai voice with a name", () => {
    expect(validateTour(base({ source: "human", name: "x" })).ok).toBe(false);
    expect(validateTour(base({ source: "ai", name: "" })).ok).toBe(false);
    expect(validateTour(base({ source: "ai", name: "x".repeat(41) })).ok).toBe(false);
    expect(validateTour(base({ source: "ai", name: "Joanna", extra: 1 })).ok).toBe(false);
    expect(validateTour(base("Joanna")).ok).toBe(false);
  });
});
