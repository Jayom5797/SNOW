import { describe, expect, it } from "vitest";
import { makeProgress, nextToRecord, voiceScenes, voiceSummary } from "./make.js";

const state = (progress, id) => progress.steps.find((step) => step.id === id).state;

describe("makeProgress", () => {
  it("is on the plan while the helper works", () => {
    const progress = makeProgress({ jobStatus: "running", hasPlan: false, decision: null, hasTour: false });
    expect(progress.current).toBe("plan");
    expect(state(progress, "brief")).toBe("done");
    expect(state(progress, "plan")).toBe("current");
    expect(state(progress, "voice")).toBe("todo");
  });
  it("is on the plan while a finished plan waits for a decision", () => {
    const progress = makeProgress({ jobStatus: "succeeded", hasPlan: true, decision: "pending", hasTour: false });
    expect(progress.current).toBe("plan");
    expect(state(progress, "plan")).toBe("current");
  });
  it("marks the plan as a problem when the run failed, was cancelled, proposed nothing, or the plan was rejected", () => {
    for (const facts of [{ jobStatus: "failed" }, { jobStatus: "cancelled" }, { jobStatus: "succeeded", hasPlan: false }, { jobStatus: "succeeded", hasPlan: true, decision: "rejected" }]) {
      const progress = makeProgress({ hasPlan: false, decision: null, hasTour: false, ...facts });
      expect(state(progress, "plan"), JSON.stringify(facts)).toBe("problem");
      expect(progress.current).toBe("plan");
    }
  });
  it("moves to the voice once the plan is a tour, and counts recordings", () => {
    const progress = makeProgress({ jobStatus: "succeeded", hasPlan: true, decision: "accepted", hasTour: true, recorded: 2, total: 5 });
    expect(state(progress, "plan")).toBe("done");
    expect(state(progress, "voice")).toBe("current");
    expect(state(progress, "share")).toBe("todo");
    expect(progress.current).toBe("voice");
  });
  it("moves to sharing when every scene has a recording", () => {
    const progress = makeProgress({ jobStatus: "succeeded", hasPlan: true, decision: "accepted", hasTour: true, recorded: 5, total: 5 });
    expect(state(progress, "voice")).toBe("done");
    expect(state(progress, "share")).toBe("current");
    expect(progress.current).toBe("share");
  });
  it("waits for the tour to be found before it calls a plan accepted", () => {
    const progress = makeProgress({ jobStatus: "succeeded", hasPlan: true, decision: "accepted", hasTour: false });
    expect(state(progress, "plan")).toBe("current");
  });
});

describe("the voice step", () => {
  const content = {
    scenes: [
      { key: "scene-1", title: "Intro", notes: "  Hello there.  ", recording: { id: "r1", duration_ms: 12400 }, duration_ms: 3000 },
      { key: "scene-2", title: "", notes: "", recording: null, duration_ms: 5000 },
    ],
  };
  it("lists scenes with their script, and the length of the recording or of the card", () => {
    const scenes = voiceScenes(content);
    expect(scenes[0]).toMatchObject({ key: "scene-1", number: 1, title: "Intro", script: "Hello there.", recorded: true, seconds: 12 });
    expect(scenes[1]).toMatchObject({ number: 2, title: "Scene 2", script: "", recorded: false, seconds: 5 });
  });
  it("points at the first scene without a recording", () => {
    expect(nextToRecord(voiceScenes(content)).key).toBe("scene-2");
    expect(nextToRecord(voiceScenes({ scenes: [{ key: "a", recording: { id: "r" } }] }))).toBeNull();
  });
  it("says how many scenes have a voice", () => {
    expect(voiceSummary(0, 0)).toMatch(/no scenes/);
    expect(voiceSummary(0, 4)).toBe("No scene has your voice yet.");
    expect(voiceSummary(2, 4)).toBe("2 of 4 scenes have your voice.");
    expect(voiceSummary(4, 4)).toBe("All 4 scenes have your voice.");
    expect(voiceSummary(1, 1)).toBe("The scene has your voice.");
  });
});
