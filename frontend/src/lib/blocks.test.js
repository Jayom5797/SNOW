import { describe, expect, it } from "vitest";
import { emptyScene, validateTour } from "../../../shared/tour-schema.js";
import { addBlockLayer, rowValue, setLayerHeat, updateBlock } from "./layers.js";

const IMAGE = { key: "layer-1", kind: "image", asset: "5b1f0d6e-0000-4000-8000-0000000000aa", x: 1000, y: 1000, w: 3000 };
const sceneWith = (layers) => ({ ...emptyScene("s1", "One"), layers });
const valid = (scene) => validateTour({ schema: 2, scenes: [scene] }).errors;

describe("addBlockLayer", () => {
  it("adds a result card, step cards and figures, each a layer the schema accepts", () => {
    for (const kind of ["result", "steps", "stats"]) {
      const made = addBlockLayer(emptyScene("s1", "One"), kind);
      expect(made.key).toBe("layer-1");
      expect(valid(made.scene)).toEqual([]);
      expect(made.scene.layers[0].kind).toBe(kind);
    }
  });
  it("refuses a kind that does not exist and stops at the layer limit", () => {
    expect(addBlockLayer(emptyScene("s1", "One"), "chart").key).toBeNull();
    const full = sceneWith(Array.from({ length: 30 }, (_, i) => ({ key: `layer-${i + 1}`, kind: "text", text: "x", size: "small", style: "plain", x: 0, y: 0, w: 1000 })));
    expect(addBlockLayer(full, "stats").reason).toMatch(/at most 30/);
  });
  it("staggers a second block so two do not sit exactly on top of each other", () => {
    const first = addBlockLayer(emptyScene("s1", "One"), "stats").scene;
    const second = addBlockLayer(first, "stats").scene;
    expect(second.layers[1].y).toBeGreaterThan(second.layers[0].y);
  });
});

describe("updateBlock on a result card", () => {
  const card = () => addBlockLayer(emptyScene("s1", "One"), "result").scene;
  it("changes the heading and takes the badge and note off when they are emptied", () => {
    let scene = updateBlock(card(), "layer-1", { heading: "Glioma", badge: "Confident", note: "Set: Glioma only." });
    expect(scene.layers[0]).toMatchObject({ heading: "Glioma", badge: "Confident", note: "Set: Glioma only." });
    scene = updateBlock(scene, "layer-1", { badge: "", note: "" });
    expect("badge" in scene.layers[0]).toBe(false);
    expect("note" in scene.layers[0]).toBe(false);
    expect(valid(scene)).toEqual([]);
  });
  it("cuts every field to the schema's limit, so a long paste is still valid", () => {
    const scene = updateBlock(card(), "layer-1", { heading: "x".repeat(200), badge: "y".repeat(80), rows: [{ label: "l".repeat(90), value: 50, text: "9".repeat(30) }] });
    expect(valid(scene)).toEqual([]);
    expect(scene.layers[0].heading).toHaveLength(60);
    expect(scene.layers[0].rows[0].text).toHaveLength(12);
  });
  it("keeps a bar equal to its figure when the figure is a percentage", () => {
    const scene = updateBlock(card(), "layer-1", { rows: [{ label: "Confidence", value: 10, text: "99.08%" }, { label: "Other", value: 42, text: "0.9538" }] });
    expect(scene.layers[0].rows[0].value).toBe(99.08);
    expect(scene.layers[0].rows[1].value).toBe(42);
    expect(rowValue("120%", 0)).toBe(100);
    expect(rowValue("abc", 33)).toBe(33);
  });
  it("allows at most six rows", () => {
    const scene = updateBlock(card(), "layer-1", { rows: Array.from({ length: 9 }, (_, i) => ({ label: `r${i}`, value: i, text: `${i}%` })) });
    expect(scene.layers[0].rows).toHaveLength(6);
  });
  it("ignores fields that belong to another block", () => {
    const scene = updateBlock(card(), "layer-1", { items: [{ label: "x" }], columns: 3 });
    expect("items" in scene.layers[0]).toBe(false);
    expect("columns" in scene.layers[0]).toBe(false);
  });
});

describe("updateBlock on step cards and figures", () => {
  it("edits steps, drops an empty detail, and keeps the columns between two and four", () => {
    let scene = addBlockLayer(emptyScene("s1", "One"), "steps").scene;
    scene = updateBlock(scene, "layer-1", { items: [{ label: "Gate", detail: "" }, { label: "Ensemble", detail: "4 CNNs" }], columns: 9 });
    expect(scene.layers[0].items).toEqual([{ label: "Gate" }, { label: "Ensemble", detail: "4 CNNs" }]);
    expect(scene.layers[0].columns).toBe(4);
    scene = updateBlock(scene, "layer-1", { columns: null });
    expect("columns" in scene.layers[0]).toBe(false);
    expect(valid(scene)).toEqual([]);
  });
  it("allows at most eight steps and four figures", () => {
    const steps = updateBlock(addBlockLayer(emptyScene("s1", "One"), "steps").scene, "layer-1", { items: Array.from({ length: 12 }, (_, i) => ({ label: `s${i}` })) });
    expect(steps.layers[0].items).toHaveLength(8);
    const stats = updateBlock(addBlockLayer(emptyScene("s1", "One"), "stats").scene, "layer-1", { items: Array.from({ length: 7 }, (_, i) => ({ value: `${i}`, label: `l${i}` })) });
    expect(stats.layers[0].items).toHaveLength(4);
    expect(valid(stats)).toEqual([]);
  });
});

describe("setLayerHeat", () => {
  it("puts a heat spot on a picture, rounds it, keeps it inside the limits, and takes it off with null", () => {
    let scene = setLayerHeat(sceneWith([IMAGE]), "layer-1", { x: 51.26, y: 140, r: 2 });
    expect(scene.layers[0].heat).toEqual({ x: 51.3, y: 100, r: 5 });
    expect(valid(scene)).toEqual([]);
    scene = setLayerHeat(scene, "layer-1", null);
    expect("heat" in scene.layers[0]).toBe(false);
  });
  it("does nothing to a layer that is not a picture", () => {
    const text = { key: "layer-1", kind: "text", text: "Hi", size: "small", style: "plain", x: 0, y: 0, w: 1000 };
    expect(setLayerHeat(sceneWith([text]), "layer-1", { x: 1, y: 1, r: 10 }).layers[0]).toEqual(text);
  });
});
