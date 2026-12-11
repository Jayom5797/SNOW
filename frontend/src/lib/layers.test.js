import { describe, expect, it } from "vitest";
import { validateTour } from "../../../shared/tour-schema.js";
import { addImageLayer, addTextLayer, imageAssets, layerVisible, moveLayer, removeLayer, reorderLayer, resizeLayer, setLayerTimes, updateLayer } from "./layers.js";

const ASSET = "5b1f0d6e-0000-4000-8000-0000000000aa";
const scene = (extra = {}) => ({ key: "s1", title: "S", notes: "", recording: null, diagram_id: null, highlights: [], ...extra });
const valid = (s) => validateTour({ schema: 2, scenes: [s] });

describe("adding layers", () => {
  it("adds a picture in the middle, at a third of the width", () => {
    const { scene: next, key } = addImageLayer(scene(), { asset: ASSET, alt: "Architecture" });
    expect(key).toBe("layer-1");
    expect(next.layers[0]).toEqual({ key: "layer-1", kind: "image", asset: ASSET, alt: "Architecture", x: 3300, y: 2500, w: 3300 });
    expect(valid(next).ok).toBe(true);
  });
  it("staggers the next picture so it does not hide the first", () => {
    let s = addImageLayer(scene(), { asset: ASSET }).scene;
    s = addImageLayer(s, { asset: ASSET }).scene;
    expect(s.layers[1].x).toBeGreaterThan(s.layers[0].x);
    expect(valid(s).ok).toBe(true);
  });
  it("adds text, cut to the limit", () => {
    const { scene: next } = addTextLayer(scene(), "x".repeat(500));
    expect(next.layers[0].text).toHaveLength(200);
    expect(valid(next).ok).toBe(true);
  });
  it("refuses a thirty-first layer and says why", () => {
    let s = scene();
    for (let i = 0; i < 30; i += 1) s = addTextLayer(s).scene;
    const result = addTextLayer(s);
    expect(result.key).toBeNull();
    expect(result.reason).toMatch(/at most 30/);
    expect(result.scene).toBe(s);
  });
});

describe("changing layers", () => {
  const base = () => addImageLayer(scene(), { asset: ASSET }).scene;
  it("moves and resizes inside the allowed range", () => {
    const moved = moveLayer(base(), "layer-1", 20000, -5);
    expect(moved.layers[0]).toMatchObject({ x: 10000, y: 0 });
    expect(resizeLayer(base(), "layer-1", 5).layers[0].w).toBe(100);
    expect(resizeLayer(base(), "layer-1", 99999).layers[0].w).toBe(10000);
  });
  it("sets opacity, and full opacity means no opacity field", () => {
    const faded = updateLayer(base(), "layer-1", { opacity: 50 });
    expect(faded.layers[0].opacity).toBe(50);
    expect(updateLayer(faded, "layer-1", { opacity: 100 }).layers[0]).not.toHaveProperty("opacity");
    expect(updateLayer(base(), "layer-1", { opacity: 1 }).layers[0].opacity).toBe(5);
  });
  it("only applies the fields that belong to the kind", () => {
    const image = updateLayer(base(), "layer-1", { text: "no", size: "large", alt: "A picture" });
    expect(image.layers[0]).not.toHaveProperty("text");
    expect(image.layers[0].alt).toBe("A picture");
    const text = updateLayer(addTextLayer(scene()).scene, "layer-1", { text: "Hello", style: "pill", size: "large", alt: "no" });
    expect(text.layers[0]).toMatchObject({ text: "Hello", style: "pill", size: "large" });
    expect(text.layers[0]).not.toHaveProperty("alt");
    expect(valid(text).ok).toBe(true);
  });
  it("sets, orders and clears the times", () => {
    const timed = setLayerTimes(base(), "layer-1", 2000, 5000);
    expect(timed.layers[0]).toMatchObject({ start_ms: 2000, end_ms: 5000 });
    expect(valid(timed).ok).toBe(true);
    expect(setLayerTimes(timed, "layer-1", 6000, 5000).layers[0]).toMatchObject({ start_ms: 6000, end_ms: 7000 });
    expect(setLayerTimes(timed, "layer-1", null, null).layers[0]).not.toHaveProperty("start_ms");
    expect(setLayerTimes(timed, "layer-1", null, 4000).layers[0]).toEqual(expect.objectContaining({ end_ms: 4000 }));
  });
  it("removes a layer and the list when it is empty", () => {
    expect(removeLayer(base(), "layer-1")).not.toHaveProperty("layers");
    const two = addTextLayer(base()).scene;
    expect(removeLayer(two, "layer-1").layers).toHaveLength(1);
  });
  it("brings a layer forward or sends it back", () => {
    const two = addTextLayer(base()).scene;
    expect(reorderLayer(two, "layer-1", 1).layers.map((l) => l.key)).toEqual(["layer-2", "layer-1"]);
    expect(reorderLayer(two, "layer-1", -1)).toBe(two);
  });
  it("lists the pictures a scene uses once each", () => {
    const two = addImageLayer(base(), { asset: ASSET }).scene;
    expect(imageAssets(two)).toEqual([ASSET]);
    expect(imageAssets(scene())).toEqual([]);
  });
});

describe("layerVisible", () => {
  it("is always on without times, and follows start and end", () => {
    expect(layerVisible({}, 0)).toBe(true);
    expect(layerVisible({ start_ms: 1000 }, 500)).toBe(false);
    expect(layerVisible({ start_ms: 1000, end_ms: 2000 }, 1000)).toBe(true);
    expect(layerVisible({ start_ms: 1000, end_ms: 2000 }, 2000)).toBe(false);
  });
});

describe("what the format refuses", () => {
  const base = () => addImageLayer(scene(), { asset: ASSET }).scene;
  const errors = (s) => valid(s).errors.map((e) => e.message).join(" | ");
  it.each([
    [{ x: -1 }, /x must be a whole number/],
    [{ w: 50 }, /width must be a whole number from 100/],
    [{ y: 10001 }, /y must be/],
    [{ opacity: 2 }, /Opacity/],
    [{ start_ms: 3000, end_ms: 2000 }, /must end after it starts/],
    [{ start_ms: -5 }, /start must be/],
    [{ asset: "nope" }, /id of an uploaded image/],
    [{ alt: "x".repeat(201) }, /200 characters or fewer/],
    [{ text: "no" }, /not part of the tour format/],
    [{ kind: "video" }, /A layer is one of/],
  ])("rejects %j", (patch, pattern) => {
    const s = base();
    s.layers[0] = { ...s.layers[0], ...patch };
    expect(errors(s)).toMatch(pattern);
  });
  it("rejects two layers with one key, empty text and a bad style", () => {
    const s = addTextLayer(base()).scene;
    s.layers[1].key = "layer-1";
    expect(errors(s)).toMatch(/used twice/);
    const t = addTextLayer(scene()).scene;
    t.layers[0].text = "  ";
    t.layers[0].style = "neon";
    expect(errors(t)).toMatch(/can't be empty/);
    expect(errors(t)).toMatch(/text style must be one of/);
  });
  it("rejects layers that are not a list", () => {
    expect(errors(scene({ layers: "all" }))).toMatch(/must be a list/);
  });
});
