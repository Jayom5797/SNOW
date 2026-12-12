import { describe, expect, it } from "vitest";
import { DEFAULT_PRESENTER, validateTour } from "../../../shared/tour-schema.js";
import { LOOK_PRESETS, faceFilter, isNeutral, normalizeLook, presetOf, withLook } from "./look.js";

const scene = (presenter) => ({ key: "scene-1", title: "A", notes: "", recording: null, diagram_id: null, highlights: [], presenter });

describe("the camera look", () => {
  it("is untouched at 100 and gives no filter", () => {
    expect(isNeutral({ brightness: 100, contrast: 100, saturation: 100 })).toBe(true);
    expect(isNeutral(undefined)).toBe(true);
    expect(faceFilter(undefined)).toBeUndefined();
    expect(faceFilter({ brightness: 100 })).toBeUndefined();
  });
  it("becomes a CSS filter", () => {
    expect(faceFilter({ brightness: 114, contrast: 104, saturation: 104 })).toBe("brightness(114%) contrast(104%) saturate(104%)");
    expect(faceFilter({ brightness: 120 })).toBe("brightness(120%) contrast(100%) saturate(100%)");
  });
  it("holds each setting inside 50 to 150 and fixes rubbish", () => {
    expect(normalizeLook({ brightness: 999, contrast: 0, saturation: "abc" })).toEqual({ brightness: 150, contrast: 100, saturation: 100 });
    expect(normalizeLook({ brightness: -4 }).brightness).toBe(50);
  });
  it("names a preset when the settings match one, and custom otherwise", () => {
    for (const preset of LOOK_PRESETS) expect(presetOf(preset.look)).toBe(preset.id);
    expect(presetOf({ brightness: 101 })).toBe("custom");
  });
  it("is stored with the layout, and a neutral look is stored as nothing", () => {
    const lit = withLook(DEFAULT_PRESENTER, { brightness: 112 });
    expect(lit.look).toEqual({ brightness: 112, contrast: 100, saturation: 100 });
    expect(withLook(lit, { brightness: 100, contrast: 100, saturation: 100 })).not.toHaveProperty("look");
    expect(lit.shape).toBe(DEFAULT_PRESENTER.shape);
  });
  it("passes the tour format, and is refused outside 50 to 150 or with an unknown setting", () => {
    expect(validateTour({ schema: 2, scenes: [scene(withLook(DEFAULT_PRESENTER, { brightness: 120 }))] }).ok).toBe(true);
    expect(validateTour({ schema: 2, scenes: [scene({ ...DEFAULT_PRESENTER, look: { brightness: 200 } })] }).ok).toBe(false);
    expect(validateTour({ schema: 2, scenes: [scene({ ...DEFAULT_PRESENTER, look: { brightness: 100, hue: 5 } })] }).ok).toBe(false);
    expect(validateTour({ schema: 2, scenes: [scene({ ...DEFAULT_PRESENTER, look: "bright" })] }).ok).toBe(false);
  });
});
