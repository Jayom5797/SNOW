import { describe, expect, it } from "vitest";
import { ALERT, MAX_PER_VISIT, QUIET_AFTER_DISMISS_MS, QUIET_AFTER_SHOWN_MS, SETTING_KEY, freshMemory, hintFor, isOn, shouldShow } from "./moodHelp.js";

const calm = { mood: null, reaction: 0 };
const stuck = (mood = "confused", reaction = 0.7) => ({ mood, reaction });

describe("shouldShow", () => {
  it("stays quiet when calm, away, or under the kit's line", () => {
    expect(shouldShow(calm, freshMemory(), 1000)).toBe(false);
    expect(shouldShow(stuck("away", 1), freshMemory(), 1000)).toBe(false);
    expect(shouldShow(stuck("confused", 0.2), freshMemory(), 1000)).toBe(false);
    expect(shouldShow(undefined, freshMemory(), 1000)).toBe(false);
  });
  it("shows for a mood that reached the line, at any strength from 0.3 up", () => {
    expect(shouldShow(stuck("lost", 0.3), freshMemory(), 1000)).toBe(true);
    expect(shouldShow(stuck("frustrated", ALERT), freshMemory(), 1000)).toBe(true);
  });
  it("waits two minutes after one was shown, and ten after Not now", () => {
    const shown = { ...freshMemory(), shown: 1, lastShownAt: 10_000 };
    expect(shouldShow(stuck(), shown, 10_000 + QUIET_AFTER_SHOWN_MS - 1)).toBe(false);
    expect(shouldShow(stuck(), shown, 10_000 + QUIET_AFTER_SHOWN_MS)).toBe(true);
    const dismissed = { ...freshMemory(), dismissedAt: 5_000 };
    expect(shouldShow(stuck(), dismissed, 5_000 + QUIET_AFTER_DISMISS_MS - 1)).toBe(false);
    expect(shouldShow(stuck(), dismissed, 5_000 + QUIET_AFTER_DISMISS_MS)).toBe(true);
  });
  it("never shows more than three in one visit", () => {
    expect(shouldShow(stuck(), { shown: MAX_PER_VISIT, lastShownAt: -Infinity, dismissedAt: -Infinity }, 9e9)).toBe(false);
  });
});

describe("hintFor", () => {
  it("says nothing for calm or away", () => {
    expect(hintFor(null)).toBeNull();
    expect(hintFor("away")).toBeNull();
  });
  it("tells a confused person what the scene needs next, in order", () => {
    expect(hintFor("confused", { hasScene: false }).text).toMatch(/Add a scene/);
    expect(hintFor("confused", { hasScene: true, sceneNeedsDiagram: true }).text).toMatch(/no diagram/);
    expect(hintFor("confused", { hasScene: true, sceneNeedsRecording: true }).text).toMatch(/record this scene/);
    expect(hintFor("confused", { hasScene: true }).text).toMatch(/Next steps/);
  });
  it("offers undo to a frustrated person only when there is something to undo", () => {
    expect(hintFor("frustrated", { canUndo: true }).actions.map((a) => a.id)).toContain("undo");
    expect(hintFor("frustrated", { canUndo: false }).actions.map((a) => a.id)).not.toContain("undo");
  });
  it("does not offer to open a panel that is already open", () => {
    expect(hintFor("confused", { nextStepsOpen: true }).actions.map((a) => a.id)).not.toContain("next-steps");
    expect(hintFor("confused", { nextStepsOpen: false }).actions.map((a) => a.id)).toContain("next-steps");
  });
  it("points a lost person at the rail", () => {
    expect(hintFor("lost").actions.map((a) => a.id)).toEqual(["scenes", "diagrams", "board"]);
  });
  it("never uses a dash as punctuation in what it says", () => {
    for (const mood of ["confused", "frustrated", "lost"]) {
      const hint = hintFor(mood, { hasScene: true, sceneNeedsDiagram: true, canUndo: true });
      expect(JSON.stringify(hint)).not.toMatch(/[\u2013\u2014]/);
    }
  });
});

describe("the opt-in", () => {
  it("is off until the person turns it on", () => {
    const store = new Map();
    const storage = { getItem: (key) => store.get(key) ?? null };
    expect(isOn(storage)).toBe(false);
    store.set(SETTING_KEY, "on");
    expect(isOn(storage)).toBe(true);
    store.set(SETTING_KEY, "off");
    expect(isOn(storage)).toBe(false);
  });
});