import { describe, expect, it } from "vitest";
import { LIGHT_IDS, validateTour } from "../../../shared/tour-schema.js";
import { LIGHTS, faceFilterFor, lightLayers, lightOf, withLight } from "./light.js";

const layout = { shape: "round", corner: "bottom-right", size: "medium", mirror: true };
const tourWith = (presenter) => ({ schema: 2, scenes: [], presenter });

describe("the list of looks", () => {
  it("has the same names as the tour format, in the same order", () => {
    expect(LIGHTS.map((light) => light.id)).toEqual(LIGHT_IDS);
  });
  it("gives every look a name, a sentence about it, a small adjustment and at least one overlay", () => {
    for (const light of LIGHTS) {
      expect(light.name.length).toBeGreaterThan(3);
      expect(light.hint.length).toBeGreaterThan(20);
      expect(light.layers.length).toBeGreaterThan(0);
      for (const name of ["brightness", "contrast", "saturation"]) expect(light.adjust[name]).toBeGreaterThanOrEqual(50);
    }
  });
  it("writes no dash as punctuation in what a person reads", () => {
    for (const light of LIGHTS) expect(`${light.name} ${light.hint}`).not.toMatch(/[—–]/);
  });
});

describe("withLight and lightOf", () => {
  it("sets a look by name and reads it back", () => {
    const lit = withLight(layout, "neon");
    expect(lit.light).toBe("neon");
    expect(lightOf(lit).name).toBe("Red and blue neon");
    expect(lit.shape).toBe("round");
  });
  it("stores nothing for none or for a name nothing draws", () => {
    expect(withLight({ ...layout, light: "neon" }, "none")).toEqual(layout);
    expect("light" in withLight(layout, "sepia")).toBe(false);
    expect(lightOf({ light: "sepia" })).toBeNull();
    expect(lightOf(undefined)).toBeNull();
  });
});

describe("faceFilterFor", () => {
  it("is the plain camera look when there is no lighting look", () => {
    expect(faceFilterFor(layout)).toBeUndefined();
    expect(faceFilterFor({ ...layout, look: { brightness: 114, contrast: 104, saturation: 104 } })).toBe("brightness(114%) contrast(104%) saturate(104%)");
  });
  it("applies the look's own adjustment", () => {
    expect(faceFilterFor(withLight(layout, "neon"))).toBe("brightness(78%) contrast(122%) saturate(112%)");
  });
  it("multiplies the camera look and the lighting look", () => {
    const both = { ...withLight(layout, "neon"), look: { brightness: 120, contrast: 100, saturation: 100 } };
    expect(faceFilterFor(both)).toBe("brightness(94%) contrast(122%) saturate(112%)");
  });
});

describe("lightLayers", () => {
  it("is empty without a look", () => {
    expect(lightLayers(layout)).toEqual([]);
  });
  it("gives one style per overlay, with its blend mode", () => {
    const layers = lightLayers(withLight(layout, "neon"));
    expect(layers).toHaveLength(2);
    expect(layers.every((layer) => layer.mixBlendMode === "screen" && layer.background.includes("radial-gradient"))).toBe(true);
  });
  it("adds a mask where a look fades out across the picture", () => {
    const layers = lightLayers(withLight(layout, "window"));
    expect(layers.some((layer) => layer.maskImage?.includes("linear-gradient"))).toBe(true);
  });
});

describe("the tour format", () => {
  it("accepts a named look and refuses anything else", () => {
    expect(validateTour(tourWith(withLight(layout, "golden"))).ok).toBe(true);
    const bad = validateTour(tourWith({ ...layout, light: "sepia" }));
    expect(bad.ok).toBe(false);
    expect(bad.errors.some((error) => /lighting look must be one of/.test(error.message))).toBe(true);
  });
});
