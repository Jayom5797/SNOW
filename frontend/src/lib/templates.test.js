import { describe, expect, it } from "vitest";
import { TOUR_LIMITS, validateTour } from "../../../shared/tour-schema.js";
import { updateLayer } from "./layers.js";
import { TEMPLATES, applyTemplate } from "./templates.js";

const scene = (extra = {}) => ({ key: "scene-1", title: "Intro", notes: "", recording: null, diagram_id: null, highlights: [], ...extra });
const valid = (s) => validateTour({ schema: 2, scenes: [s] }).ok;

describe("applyTemplate", () => {
  it("adds only layers that pass the tour format, for every template", () => {
    for (const template of TEMPLATES) {
      const result = applyTemplate(scene(), template.id);
      expect(result.keys).toHaveLength(template.layers.length);
      expect(valid(result.scene), template.name).toBe(true);
    }
  });
  it("gives each new layer a key that is not used yet", () => {
    const first = applyTemplate(scene(), "end").scene;
    const second = applyTemplate(first, "end").scene;
    const keys = second.layers.map((layer) => layer.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toHaveLength(6);
  });
  it("keeps the layers that were already there, underneath", () => {
    const existing = { key: "layer-1", kind: "text", text: "Mine", size: "small", style: "card", x: 0, y: 0, w: 2000 };
    const result = applyTemplate(scene({ layers: [existing] }), "caption");
    expect(result.scene.layers[0]).toEqual(existing);
    expect(result.scene.layers[1].kind).toBe("text");
  });
  it("writes no align for left text and align for the others", () => {
    const layers = applyTemplate(scene(), "title").scene.layers;
    expect(layers.every((layer) => layer.align === "center")).toBe(true);
  });
  it("refuses to go over the layer limit and leaves the scene alone", () => {
    const full = scene({ layers: Array.from({ length: TOUR_LIMITS.maxLayers - 1 }, (_, i) => ({ key: `layer-${i + 1}`, kind: "text", text: "x", size: "small", style: "plain", x: 0, y: 0, w: 1000 })) });
    const result = applyTemplate(full, "end");
    expect(result.scene).toBe(full);
    expect(result.keys).toEqual([]);
    expect(result.reason).toMatch(/at most 30 layers/);
  });
  it("says so for an unknown template", () => {
    expect(applyTemplate(scene(), "nope").reason).toMatch(/does not exist/);
  });
});

describe("text alignment", () => {
  it("is stored as center or right and removed again for left", () => {
    const made = applyTemplate(scene(), "caption").scene;
    const key = made.layers[0].key;
    const right = updateLayer(made, key, { align: "right" });
    expect(right.layers[0].align).toBe("right");
    expect(valid(right)).toBe(true);
    expect(updateLayer(right, key, { align: "left" }).layers[0]).not.toHaveProperty("align");
  });
  it("is refused when it is not left, center or right", () => {
    const made = applyTemplate(scene(), "caption").scene;
    const bad = { ...made, layers: [{ ...made.layers[0], align: "justify" }] };
    expect(valid(bad)).toBe(false);
  });
});
