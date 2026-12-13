import { describe, expect, it } from "vitest";
import { BRIEF_IDEAS, LENGTHS, makeProgress, neighbours, nextToRecord, resolveStep, stepAddress, voiceScenes, voiceSummary } from "./make.js";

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

describe("moving between the steps", () => {
  const progressAt = (current) => ({ steps: [], current });
  it("a step that cannot be opened yet falls back to the current one", () => {
    expect(resolveStep("voice", progressAt("plan"), { hasTour: false })).toBe("plan");
    expect(resolveStep("share", progressAt("plan"), { hasTour: false })).toBe("plan");
  });
  it("opens the step that was asked for once the tour exists", () => {
    expect(resolveStep("share", progressAt("voice"), { hasTour: true })).toBe("share");
    expect(resolveStep("plan", progressAt("voice"), { hasTour: true })).toBe("plan");
  });
  it("shows the step the work is at when none is asked for, and never the brief", () => {
    expect(resolveStep(null, progressAt("voice"), { hasTour: true })).toBe("voice");
    expect(resolveStep(null, progressAt("share"), { hasTour: true })).toBe("share");
    expect(resolveStep(null, progressAt("brief"), { hasTour: false })).toBe("plan");
  });
  it("ignores a step name it does not know", () => {
    expect(resolveStep("../../etc", progressAt("voice"), { hasTour: true })).toBe("voice");
    expect(resolveStep("brief", progressAt("plan"), { hasTour: true })).toBe("plan");
  });
  it("makes step addresses, keeping make the whole video on", () => {
    expect(stepAddress("j1", "voice")).toBe("/make/j1?step=voice");
    expect(stepAddress("j1", "share", { auto: true })).toBe("/make/j1?auto=1&step=share");
    expect(stepAddress("j1")).toBe("/make/j1");
  });
  it("knows the step before and after", () => {
    expect(neighbours("plan")).toEqual({ previous: null, next: "voice" });
    expect(neighbours("voice")).toEqual({ previous: "plan", next: "share" });
    expect(neighbours("share")).toEqual({ previous: "voice", next: null });
    expect(neighbours("brief")).toEqual({ previous: null, next: null });
  });
  it("offers lengths the server accepts, and briefs of a fair size", () => {
    for (const length of LENGTHS) {
      if (length.seconds === null) continue;
      expect(length.seconds).toBeGreaterThanOrEqual(6);
      expect(length.seconds).toBeLessThanOrEqual(180);
    }
    for (const idea of BRIEF_IDEAS) {
      expect(idea.text.length).toBeLessThanOrEqual(800);
      expect(idea.text).not.toMatch(/[\u2013\u2014]/);
    }
    expect(new Set(BRIEF_IDEAS.map((idea) => idea.id)).size).toBe(BRIEF_IDEAS.length);
  });
});