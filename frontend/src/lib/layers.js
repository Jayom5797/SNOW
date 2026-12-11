// Rules for the layers of a scene: pictures and text laid over the diagram. Pure: each function
// takes a scene and returns a new one. shared/tour-schema.js decides whether the result is valid.
import { TOUR_LIMITS, nextKey } from "../../../shared/tour-schema.js";

const clamp = (value, min, max) => Math.min(Math.max(Math.round(value), min), max);

/** Is the layer on screen at `ms` (time in the scene's recording)? With no start or end it always is. */
export function layerVisible(layer, ms) {
  if (layer.start_ms !== undefined && ms < layer.start_ms) return false;
  if (layer.end_ms !== undefined && ms >= layer.end_ms) return false;
  return true;
}

function add(scene, layer) {
  const layers = scene.layers ?? [];
  if (layers.length >= TOUR_LIMITS.maxLayers) return { scene, key: null, reason: `A scene can have at most ${TOUR_LIMITS.maxLayers} layers.` };
  const key = nextKey("layer", layers.map((item) => item.key));
  return { scene: { ...scene, layers: [...layers, { key, ...layer }] }, key };
}

/** A picture, placed in the middle of the stage at about a third of its width. */
export function addImageLayer(scene, { asset, alt = "" }) {
  const stagger = ((scene.layers ?? []).length % 5) * 300;
  return add(scene, { kind: "image", asset, alt: String(alt).slice(0, TOUR_LIMITS.layerAltLength), x: clamp(3300 + stagger, 0, 10000), y: clamp(2500 + stagger, 0, 10000), w: 3300 });
}

/** Text near the top of the stage. */
export function addTextLayer(scene, text = "Your text", style = "card") {
  return add(scene, { kind: "text", text: String(text).slice(0, TOUR_LIMITS.layerTextLength), size: "medium", style, x: 3000, y: 1000, w: 4000 });
}

function change(scene, key, apply) {
  return { ...scene, layers: (scene.layers ?? []).map((layer) => (layer.key === key ? apply(layer) : layer)) };
}

export function moveLayer(scene, key, x, y) {
  return change(scene, key, (layer) => ({ ...layer, x: clamp(x, 0, 10000), y: clamp(y, 0, 10000) }));
}

export function resizeLayer(scene, key, w) {
  return change(scene, key, (layer) => ({ ...layer, w: clamp(w, 100, 10000) }));
}

/** Changes text, alt, size, style or opacity. Only known, valid fields are applied. */
export function updateLayer(scene, key, patch) {
  return change(scene, key, (layer) => {
    const next = { ...layer };
    if (layer.kind === "text" && typeof patch.text === "string") next.text = patch.text.slice(0, TOUR_LIMITS.layerTextLength);
    if (layer.kind === "text" && patch.size) next.size = patch.size;
    if (layer.kind === "text" && patch.style) next.style = patch.style;
    if (layer.kind === "text" && patch.align) {
      if (patch.align === "left") delete next.align;
      else next.align = patch.align;
    }
    if (layer.kind === "image" && typeof patch.alt === "string") next.alt = patch.alt.slice(0, TOUR_LIMITS.layerAltLength);
    if (patch.opacity !== undefined) {
      if (patch.opacity >= 100) delete next.opacity;
      else next.opacity = clamp(patch.opacity, 5, 100);
    }
    return next;
  });
}

/** Sets when the layer shows. Passing null for a side clears it. An end before the start moves the other side along. */
export function setLayerTimes(scene, key, startMs, endMs) {
  return change(scene, key, (layer) => {
    const { start_ms: _s, end_ms: _e, ...rest } = layer;
    const start = startMs === null || startMs === undefined ? null : clamp(startMs, 0, TOUR_LIMITS.maxSceneMs);
    let end = endMs === null || endMs === undefined ? null : clamp(endMs, 0, TOUR_LIMITS.maxSceneMs);
    if (start !== null && end !== null && end <= start) end = Math.min(start + 1000, TOUR_LIMITS.maxSceneMs);
    return { ...rest, ...(start !== null ? { start_ms: start } : {}), ...(end !== null ? { end_ms: end } : {}) };
  });
}

export function removeLayer(scene, key) {
  const layers = (scene.layers ?? []).filter((layer) => layer.key !== key);
  const { layers: _old, ...rest } = scene;
  return layers.length > 0 ? { ...rest, layers } : rest;
}

/** Moves a layer one step towards the front (+1) or the back (-1). Later layers are drawn on top. */
export function reorderLayer(scene, key, direction) {
  const layers = [...(scene.layers ?? [])];
  const index = layers.findIndex((layer) => layer.key === key);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= layers.length) return scene;
  [layers[index], layers[target]] = [layers[target], layers[index]];
  return { ...scene, layers };
}

/** Ids of the uploaded pictures a scene uses. */
export function imageAssets(scene) {
  return [...new Set((scene.layers ?? []).filter((layer) => layer.kind === "image").map((layer) => layer.asset))];
}

/** Sets how long a scene with no recording stays on screen, in seconds. null or 0 clears it (the viewer presses Next). */
export function setSceneLength(scene, seconds) {
  const { duration_ms: _old, ...rest } = scene;
  if (seconds === null || seconds === undefined || !(Number(seconds) > 0)) return rest;
  return { ...rest, duration_ms: clamp(Number(seconds) * 1000, TOUR_LIMITS.minSilentMs, TOUR_LIMITS.maxSceneMs) };
}
