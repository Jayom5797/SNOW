import { describe, expect, it, vi } from "vitest";
import { CAPTION_STYLES, TRANSITION_TYPES, validateTour } from "../../../shared/tour-schema.js";
import { CAPTION_LABELS, DEFAULT_TRANSITION, TRANSITION_LABELS, enterKeyframes, playEnter, transitionOf, withCaptionStyle, withTransition } from "./transitions.js";

const base = { schema: 2, scenes: [] };

describe("transitionOf", () => {
  it("cuts when the tour says nothing or something unknown", () => {
    expect(transitionOf(base)).toEqual(DEFAULT_TRANSITION);
    expect(transitionOf(null)).toEqual(DEFAULT_TRANSITION);
    expect(transitionOf({ transition: { type: "spin" } })).toEqual(DEFAULT_TRANSITION);
  });
  it("fills in a missing length", () => {
    expect(transitionOf({ transition: { type: "fade" } })).toEqual({ type: "fade", ms: 500 });
    expect(transitionOf({ transition: { type: "wipe", ms: 900 } })).toEqual({ type: "wipe", ms: 900 });
  });
});

describe("withTransition", () => {
  it("stores nothing for a cut, and removes an old setting", () => {
    expect(withTransition({ ...base, transition: { type: "fade", ms: 400 } }, "cut")).toEqual(base);
    expect(withTransition(base, "cut")).toEqual(base);
  });
  it("stores a name and a length inside the allowed range", () => {
    expect(withTransition(base, "zoom", 700).transition).toEqual({ type: "zoom", ms: 700 });
    expect(withTransition(base, "zoom", 5).transition.ms).toBe(200);
    expect(withTransition(base, "zoom", 99999).transition.ms).toBe(2000);
    expect(withTransition(base, "zoom").transition.ms).toBe(500);
  });
  it("does not change the other parts of the tour", () => {
    const content = { ...base, presenter: { shape: "round" }, scenes: [{ key: "a" }] };
    const next = withTransition(content, "slide", 600);
    expect(next.scenes).toBe(content.scenes);
    expect(next.presenter).toBe(content.presenter);
  });
  it("produces a tour the schema accepts", () => {
    for (const type of TRANSITION_TYPES) expect(validateTour(withTransition(base, type, 600)).ok).toBe(true);
  });
});

describe("schema", () => {
  it("refuses a name or length outside the lists", () => {
    expect(validateTour({ ...base, transition: { type: "spin", ms: 500 } }).ok).toBe(false);
    expect(validateTour({ ...base, transition: { type: "fade", ms: 50 } }).ok).toBe(false);
    expect(validateTour({ ...base, transition: { type: "fade", ms: 500.5 } }).ok).toBe(false);
    expect(validateTour({ ...base, transition: { type: "fade", extra: 1 } }).ok).toBe(false);
    expect(validateTour({ ...base, transition: "fade" }).ok).toBe(false);
  });
  it("accepts a name alone", () => {
    expect(validateTour({ ...base, transition: { type: "wipe" } }).ok).toBe(true);
  });
});

describe("enterKeyframes and playEnter", () => {
  it("has frames for every type but a cut", () => {
    for (const type of TRANSITION_TYPES) expect(Boolean(enterKeyframes(type))).toBe(type !== "cut");
    expect(Object.keys(TRANSITION_LABELS).sort()).toEqual([...TRANSITION_TYPES].sort());
  });
  it("animates an element for the stored length", () => {
    const animate = vi.fn(() => "animation");
    expect(playEnter({ animate }, { type: "fade", ms: 700 })).toBe("animation");
    expect(animate).toHaveBeenCalledWith([{ opacity: 0 }, { opacity: 1 }], expect.objectContaining({ duration: 700 }));
  });
  it("does nothing for a cut, for reduced motion, or without an element", () => {
    const animate = vi.fn();
    expect(playEnter({ animate }, { type: "cut", ms: 500 })).toBeNull();
    expect(playEnter({ animate }, { type: "fade", ms: 500 }, { reduced: true })).toBeNull();
    expect(playEnter(null, { type: "fade", ms: 500 })).toBeNull();
    expect(playEnter({}, { type: "fade", ms: 500 })).toBeNull();
    expect(animate).not.toHaveBeenCalled();
  });
});
describe("caption styles", () => {
  it("has a label for each style the schema allows", () => {
    expect(Object.keys(CAPTION_LABELS).sort()).toEqual([...CAPTION_STYLES].sort());
  });
  it("stores plain as nothing, and the others by name", () => {
    expect(withCaptionStyle({ ...base, caption_style: "pop" }, "plain")).toEqual(base);
    expect(withCaptionStyle(base, "karaoke").caption_style).toBe("karaoke");
    for (const style of CAPTION_STYLES) expect(validateTour(withCaptionStyle(base, style)).ok).toBe(true);
    expect(validateTour({ ...base, caption_style: "neon" }).ok).toBe(false);
  });
});
describe("effects", () => {
  it("withFx turns one effect on and off, and leaves no fx when none is left", async () => {
    const { withFx, fxOf } = await import("./transitions.js");
    const on = withFx({ schema: 2, scenes: [] }, "grain", true);
    expect(on.fx).toEqual({ grain: true });
    const two = withFx(on, "backdrop", "aurora");
    expect(fxOf(two)).toEqual({ grain: true, backdrop: "aurora" });
    expect(withFx(two, "grain", false).fx).toEqual({ backdrop: "aurora" });
    expect(withFx(withFx(two, "grain", false), "backdrop", "").fx).toBeUndefined();
  });
});
