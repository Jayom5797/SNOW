import { describe, expect, it } from "vitest";
import { validateTour } from "../../../shared/tour-schema.js";
import { DRIFT_CHOICES, addImageLayer, addShapeLayer, addTextLayer, driftChoiceOf, imageAssets, layerVisible, moveLayer, removeLayer, reorderLayer, resizeLayer, setLayerAnimation, setLayerTimes, setSceneCamera, updateLayer, stackingOf } from "./layers.js";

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
    // a layer already at the bottom of the front group goes behind the diagram
    expect(reorderLayer(two, "layer-1", -1).layers[0]).toMatchObject({ key: "layer-1", behind: true });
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

describe("stacking: behind the diagram, in front of it", () => {
  const layer = (key, behind = false) => ({ key, kind: "text", text: key, x: 0, y: 0, w: 1000, ...(behind ? { behind: true } : {}) });
  const scene = (...layers) => ({ key: "s", layers });
  const keys = (s) => s.layers.map((item) => `${item.key}${item.behind ? "*" : ""}`).join(",");

  it("swaps with the neighbour in the same group", () => {
    expect(keys(reorderLayer(scene(layer("a"), layer("b")), "a", 1))).toBe("b,a");
    expect(keys(reorderLayer(scene(layer("a"), layer("b")), "b", -1))).toBe("b,a");
  });
  it("sends the bottom layer of the front group behind the diagram", () => {
    expect(keys(reorderLayer(scene(layer("a")), "a", -1))).toBe("a*");
    expect(keys(reorderLayer(scene(layer("a"), layer("b")), "a", -1))).toBe("a*,b");
  });
  it("puts a layer sent behind directly under the diagram, above the layers already behind", () => {
    expect(keys(reorderLayer(scene(layer("old", true), layer("a")), "a", -1))).toBe("old*,a*");
  });
  it("brings the top layer of the behind group in front of the diagram, under the other front layers", () => {
    expect(keys(reorderLayer(scene(layer("a", true), layer("b")), "a", 1))).toBe("a,b");
    expect(keys(reorderLayer(scene(layer("a", true), layer("front1"), layer("front2")), "a", 1))).toBe("a,front1,front2");
  });
  it("does nothing at the very front, and a behind layer at the very back has nowhere to go", () => {
    const front = scene(layer("a"), layer("b"));
    expect(reorderLayer(front, "b", 1)).toBe(front);
    const back = scene(layer("a", true));
    expect(reorderLayer(back, "a", -1)).toBe(back);
  });
  it("ignores a layer that is not there", () => {
    const s = scene(layer("a"));
    expect(reorderLayer(s, "zzz", 1)).toBe(s);
  });
  it("says what each button can do", () => {
    expect(stackingOf(scene(layer("a"), layer("b")), "a")).toEqual({ behind: false, canBack: true, canForward: true, position: "front" });
    expect(stackingOf(scene(layer("a"), layer("b")), "b")).toMatchObject({ canForward: false, canBack: true });
    expect(stackingOf(scene(layer("a", true), layer("b", true)), "a")).toMatchObject({ behind: true, canBack: false, canForward: true, position: "behind" });
    expect(stackingOf(scene(layer("a")), "gone")).toMatchObject({ canBack: false, canForward: false });
  });
});

describe("setLayerAnimation", () => {
  const base = () => addTextLayer(scene()).scene;
  const animate = (s) => s.layers[0].animate;
  it("sets an entrance and keeps what else is there", () => {
    const one = setLayerAnimation(base(), "layer-1", { in: "slide-up" });
    expect(animate(one)).toEqual({ in: "slide-up" });
    const two = setLayerAnimation(one, "layer-1", { ms: 900, ease: "back" });
    expect(animate(two)).toEqual({ in: "slide-up", ms: 900, ease: "back" });
    expect(valid(two).ok).toBe(true);
  });
  it("clears one part with an empty value, and the whole thing when nothing is left", () => {
    const set = setLayerAnimation(setLayerAnimation(base(), "layer-1", { in: "fade", out: "fade", ms: 400 }), "layer-1", { out: "" });
    expect(animate(set)).toEqual({ in: "fade", ms: 400 });
    const none = setLayerAnimation(set, "layer-1", { in: "" });
    expect(none.layers[0]).not.toHaveProperty("animate");
  });
  it("does not keep a speed or a feel with no motion to apply it to", () => {
    expect(setLayerAnimation(base(), "layer-1", { ms: 900 }).layers[0]).not.toHaveProperty("animate");
  });
  it("leaves a layer that was never animated untouched, and other layers alone", () => {
    const two = addTextLayer(base()).scene;
    const out = setLayerAnimation(two, "layer-2", { text: "word" });
    expect(out.layers[0]).toBe(two.layers[0]);
    expect(out.layers[1].animate).toEqual({ text: "word" });
    expect(setLayerAnimation(two, "nope", { in: "fade" })).toEqual(two);
  });
});

describe("shapes", () => {
  const scene = { key: "a", title: "t", notes: "", recording: null, diagram_id: null, highlights: [] };
  const valid = (s) => validateTour({ schema: 2, scenes: [s] });
  it("adds a wide band that the schema accepts", () => {
    const made = addShapeLayer(scene);
    expect(made.key).toBeTruthy();
    const layer = made.scene.layers[0];
    expect(layer).toMatchObject({ kind: "shape", shape: "rect", fill: "flame" });
    expect(valid(made.scene).ok).toBe(true);
  });
  it("falls back to a box and the flame fill for names it does not know", () => {
    const layer = addShapeLayer(scene, "hexagon", "pink").scene.layers[0];
    expect(layer).toMatchObject({ shape: "rect", fill: "flame" });
  });
  it("changes shape, fill and height, and keeps them in range", () => {
    const made = addShapeLayer(scene);
    const key = made.key;
    let next = updateLayer(made.scene, key, { shape: "ellipse", fill: "cream", h: 99999 });
    expect(next.layers[0]).toMatchObject({ shape: "ellipse", fill: "cream", h: 10000 });
    next = updateLayer(next, key, { fill: "pink", shape: "hexagon", h: 1 });
    expect(next.layers[0]).toMatchObject({ shape: "ellipse", fill: "cream", h: 100 });
    expect(valid(next).ok).toBe(true);
  });
  it("refuses a colour that is not in the palette", () => {
    const layer = { ...addShapeLayer(scene).scene.layers[0], fill: "#ff00ff" };
    expect(valid({ ...scene, layers: [layer] }).ok).toBe(false);
    expect(valid({ ...scene, layers: [{ ...layer, fill: "flame", h: 5 }] }).ok).toBe(false);
    expect(valid({ ...scene, layers: [{ ...layer, fill: "flame", text: "x" }] }).ok).toBe(false);
  });
  it("can take the same motion as other layers", () => {
    const made = addShapeLayer(scene);
    const next = setLayerAnimation(made.scene, made.key, { in: "wipe" });
    expect(valid(next).ok).toBe(true);
  });
});

describe("drift and camera helpers", () => {
  const scene = { key: "a", title: "t", notes: "", recording: null, diagram_id: null, highlights: [] };
  it("lists each ready-made drift once, and finds which one a layer has", () => {
    const ids = DRIFT_CHOICES.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const item of DRIFT_CHOICES) {
      const layer = item.value ? { animate: { drift: item.value } } : {};
      expect(driftChoiceOf(layer)).toBe(item.id);
    }
    expect(driftChoiceOf({ animate: { drift: { from: 101, to: 133 } } })).toBe("custom");
  });
  it("a drift alone is kept, and removing it removes the whole motion", () => {
    const made = addImageLayer(scene, { asset: "11111111-1111-1111-1111-111111111111" });
    const withDrift = setLayerAnimation(made.scene, made.key, { drift: DRIFT_CHOICES[1].value });
    expect(withDrift.layers[0].animate).toEqual({ drift: DRIFT_CHOICES[1].value });
    expect(validateTour({ schema: 2, scenes: [withDrift] }).ok).toBe(true);
    expect(setLayerAnimation(withDrift, made.key, { drift: null }).layers[0].animate).toBeUndefined();
  });
  it("sets and clears a camera move within its range", () => {
    expect(setSceneCamera(scene, "push-in", 20).camera).toEqual({ move: "push-in", amount: 20 });
    expect(setSceneCamera(scene, "push-in", 999).camera.amount).toBe(40);
    expect(setSceneCamera(scene, "pan-left").camera.amount).toBe(12);
    expect(setSceneCamera({ ...scene, camera: { move: "push-in", amount: 20 } }, "").camera).toBeUndefined();
    expect(setSceneCamera(scene, "spin").camera).toBeUndefined();
    expect(validateTour({ schema: 2, scenes: [setSceneCamera(scene, "pan-up", 15)] }).ok).toBe(true);
  });
});