// Rules for the layers of a scene: pictures and text laid over the diagram. Pure: each function
// takes a scene and returns a new one. shared/tour-schema.js decides whether the result is valid.
import { CAMERA_LIMITS, CAMERA_MOVES, HEAT_LIMITS, LAYER_CARD_LIMITS, LAYER_FILLS, LAYER_SHAPES, TOUR_LIMITS, nextKey } from "../../../shared/tour-schema.js";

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

/** A plain filled box or oval, a band behind a title for example. Starts as a wide band across the middle. */
export function addShapeLayer(scene, shape = "rect", fill = "flame") {
  const stagger = ((scene.layers ?? []).length % 5) * 300;
  return add(scene, { kind: "shape", shape: LAYER_SHAPES.includes(shape) ? shape : "rect", fill: LAYER_FILLS.includes(fill) ? fill : "flame", x: clamp(2000 + stagger, 0, 10000), y: clamp(4200 + stagger, 0, 10000), w: 6000, h: 1400 });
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
    if (layer.kind === "shape" && LAYER_SHAPES.includes(patch.shape)) next.shape = patch.shape;
    if (layer.kind === "shape" && LAYER_FILLS.includes(patch.fill)) next.fill = patch.fill;
    if (layer.kind === "shape" && patch.h !== undefined) next.h = clamp(patch.h, 100, 10000);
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
/**
 * The pictures and text of a scene are stacked like this, from the back: the layers marked `behind`, then the diagram, then the
 * other layers. Inside each group the order of the list is the order of stacking, later is nearer the front.
 */
export const isBehind = (layer) => layer.behind === true;

/** What "Send back" and "Bring forward" can do for a layer now, so the buttons can say so. */
export function stackingOf(scene, key) {
  const layers = scene.layers ?? [];
  const layer = layers.find((item) => item.key === key);
  if (!layer) return { behind: false, canBack: false, canForward: false, position: "front" };
  const group = layers.filter((item) => isBehind(item) === isBehind(layer));
  const place = group.indexOf(layer);
  return {
    behind: isBehind(layer),
    canBack: isBehind(layer) ? place > 0 : true, // a front layer at the very bottom goes behind the diagram
    canForward: isBehind(layer) ? true : place < group.length - 1, // a behind layer at the very top comes in front of the diagram
    position: isBehind(layer) ? "behind" : "front",
  };
}

/**
 * Moves a layer one step in the stack. Past the bottom of the front group it goes behind the diagram, and past the top of the
 * behind group it comes in front of the diagram. Returns the scene unchanged when there is nothing to do.
 * @param {number} direction 1 for "Bring forward", -1 for "Send back"
 */
export function reorderLayer(scene, key, direction) {
  const layers = [...(scene.layers ?? [])];
  const index = layers.findIndex((layer) => layer.key === key);
  if (index < 0) return scene;
  const layer = layers[index];
  const same = (item) => isBehind(item) === isBehind(layer);
  const neighbours = layers.map((item, at) => (same(item) ? at : -1)).filter((at) => at >= 0);
  const place = neighbours.indexOf(index);
  const target = place + direction;
  if (target >= 0 && target < neighbours.length) {
    const other = neighbours[target];
    [layers[index], layers[other]] = [layers[other], layers[index]];
    return { ...scene, layers };
  }
  if (direction < 0 && !isBehind(layer)) {
    // Behind the diagram, directly under it: after the other layers that are behind.
    layers.splice(index, 1);
    const lastBehind = layers.reduce((found, item, at) => (isBehind(item) ? at : found), -1);
    layers.splice(lastBehind + 1, 0, { ...layer, behind: true });
    return { ...scene, layers };
  }
  if (direction > 0 && isBehind(layer)) {
    // In front of the diagram, directly above it: before the other layers that are in front.
    const { behind: _behind, ...front } = layer;
    layers.splice(index, 1);
    const firstFront = layers.findIndex((item) => !isBehind(item));
    layers.splice(firstFront < 0 ? layers.length : firstFront, 0, front);
    return { ...scene, layers };
  }
  return scene;
}

/**
 * Sets or clears one part of a layer's motion: { in, out, ms, ease, text }. An empty value ("" or null) clears that part, and a
 * layer with nothing left to animate loses its `animate` altogether, so a layer that was never animated stays exactly as it was.
 */
export function setLayerAnimation(scene, key, patch) {
  return change(scene, key, (layer) => {
    const next = { ...(layer.animate ?? {}) };
    for (const [name, value] of Object.entries(patch)) {
      if (value === "" || value === null || value === undefined) delete next[name];
      else next[name] = value;
    }
    // A speed or a feel alone changes nothing, so it is not kept without a motion to apply it to.
    if (!next.in && !next.out && !next.text && !next.drift) {
      delete next.ms;
      delete next.ease;
    }
    const { animate: _old, ...rest } = layer;
    return Object.keys(next).length > 0 ? { ...rest, animate: next } : rest;
  });
}

/** Ids of the uploaded pictures a scene uses: those on its layers, and those its designed version (task 50) was laid out around. */
export function imageAssets(scene) {
  const designed = Object.values(scene.composition?.pictures ?? {}).map((picture) => picture.asset);
  return [...new Set([...(scene.layers ?? []).filter((layer) => layer.kind === "image").map((layer) => layer.asset), ...designed])];
}

/** Sets how long a scene with no recording stays on screen, in seconds. null or 0 clears it (the viewer presses Next). */
export function setSceneLength(scene, seconds) {
  const { duration_ms: _old, ...rest } = scene;
  if (seconds === null || seconds === undefined || !(Number(seconds) > 0)) return rest;
  return { ...rest, duration_ms: clamp(Number(seconds) * 1000, TOUR_LIMITS.minSilentMs, TOUR_LIMITS.maxSceneMs) };
}
/** The slow drift of a layer (a Ken Burns move). `drift` is { from, to, x, y } or null to remove it. */
export function setLayerDrift(scene, key, drift) {
  return setLayerAnimation(scene, key, { drift: drift ?? null });
}
/** A move of the whole scene picture. `move` is one of CAMERA_MOVES, or "" to remove it. */
export function setSceneCamera(scene, move, amount) {
  const { camera: _old, ...rest } = scene;
  if (!CAMERA_MOVES.includes(move)) return rest;
  const size = clamp(amount ?? CAMERA_LIMITS.defaultAmount, CAMERA_LIMITS.min, CAMERA_LIMITS.max);
  return { ...rest, camera: { move, amount: size } };
}
/** Ready-made drifts, so a person picks a name and not four numbers. */
export const DRIFT_CHOICES = [
  { id: "", label: "None", value: null },
  { id: "zoom-in", label: "Slow zoom in", value: { from: 100, to: 125, x: 0, y: 0 } },
  { id: "zoom-out", label: "Slow zoom out", value: { from: 125, to: 100, x: 0, y: 0 } },
  { id: "pan-left", label: "Drift left", value: { from: 115, to: 115, x: -7, y: 0 } },
  { id: "pan-right", label: "Drift right", value: { from: 115, to: 115, x: 7, y: 0 } },
  { id: "rise", label: "Drift up", value: { from: 115, to: 115, x: 0, y: -7 } },
];
/** Which ready-made drift a layer has, or "custom" for numbers that match none, or "" for none. */
export function driftChoiceOf(layer) {
  const d = layer.animate?.drift;
  if (!d) return "";
  const match = DRIFT_CHOICES.find((choice) => choice.value && choice.value.from === d.from && choice.value.to === d.to && (choice.value.x ?? 0) === (d.x ?? 0) && (choice.value.y ?? 0) === (d.y ?? 0));
  return match ? match.id : "custom";
}

/** What each shape is called in the studio. */
export const SHAPE_LABELS = { rect: "Box", ellipse: "Oval", triangle: "Triangle", diamond: "Diamond", star: "Star", ring: "Ring" };

/**
 * The outline of the shapes that are not a plain box or oval, as inline styles. One place for the studio, the player and the video, so
 * a shape looks the same in all of them.
 */
export const SHAPE_STYLE = {
  triangle: { clipPath: "polygon(50% 0, 100% 100%, 0 100%)" },
  diamond: { clipPath: "polygon(50% 0, 100% 50%, 50% 100%, 0 50%)" },
  star: { clipPath: "polygon(50% 0%, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%)" },
  ring: { WebkitMaskImage: "radial-gradient(farthest-side, transparent 62%, #000 64%)", maskImage: "radial-gradient(farthest-side, transparent 62%, #000 64%)", borderRadius: "50%" },
};

// ---- The designed blocks (result card, step cards, figures) and the heat spot on a picture ---------------------------------------------
// Their words and figures are edited here, in the studio, as well as written by the planner. Every field is cut to the schema's limit, so
// what is stored is always something shared/tour-schema.js accepts (apart from an empty required word while someone is still typing it).
const CARD = LAYER_CARD_LIMITS;
const cut = (value, max) => String(value ?? "").slice(0, max);
const number = (value, low, high, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(Math.max(n, low), high) : fallback;
};
/** A bar follows its figure when the figure is a percentage ("96.75%"), so the bar and the number can never disagree. */
export function rowValue(text, fallback = 0) {
  const match = /^\s*(\d+(?:\.\d+)?)\s*%\s*$/.exec(String(text ?? ""));
  return match ? number(match[1], 0, 100, fallback) : number(fallback, 0, 100, 0);
}
export const BLOCK_NAMES = { result: "Result card", steps: "Step cards", stats: "Figures" };
const BLOCK_START = {
  result: { kind: "result", x: 3000, y: 2200, w: 5000, heading: "Result", rows: [{ label: "Confidence", value: 90, text: "90%" }] },
  steps: { kind: "steps", x: 600, y: 3000, w: 8800, columns: 3, items: [{ label: "First step", detail: "What happens" }, { label: "Second step", detail: "What happens next" }, { label: "Third step", detail: "How it ends" }] },
  stats: { kind: "stats", x: 600, y: 4000, w: 8800, items: [{ value: "96%", label: "Accuracy" }, { value: "12", label: "Sources" }] },
};
/** Adds a ready block to the scene, with example words to type over. */
export function addBlockLayer(scene, kind) {
  if (!BLOCK_START[kind]) return { scene, key: null, reason: "That block does not exist." };
  const stagger = ((scene.layers ?? []).length % 4) * 250;
  const start = BLOCK_START[kind];
  return add(scene, { ...start, y: clamp(start.y + stagger, 0, 10000), animate: { in: "fade", ms: 600, ease: "out" } });
}
const cleanRows = (rows) =>
  (Array.isArray(rows) ? rows : []).slice(0, CARD.maxRows).map((row) => {
    const text = cut(row?.text, CARD.figure);
    return { label: cut(row?.label, CARD.label), value: Math.round(rowValue(text, row?.value) * 100) / 100, text };
  });
/** Changes the words of a result, steps or stats block. Only fields that belong to that block are applied. */
export function updateBlock(scene, key, patch) {
  return change(scene, key, (layer) => {
    const next = { ...layer };
    if (layer.kind === "result") {
      if (typeof patch.heading === "string") next.heading = cut(patch.heading, CARD.heading);
      for (const [name, max] of [["badge", CARD.badge], ["note", CARD.note]]) {
        if (typeof patch[name] === "string") {
          if (patch[name] === "") delete next[name];
          else next[name] = cut(patch[name], max);
        }
      }
      if (patch.rows) next.rows = cleanRows(patch.rows);
    }
    if (layer.kind === "steps") {
      if (patch.items) next.items = (Array.isArray(patch.items) ? patch.items : []).slice(0, CARD.maxSteps).map((item) => ({ label: cut(item?.label, CARD.label), ...(item?.detail ? { detail: cut(item.detail, CARD.detail) } : {}) }));
      if (patch.columns !== undefined) {
        if (patch.columns === null || patch.columns === "") delete next.columns;
        else next.columns = Math.round(number(patch.columns, CARD.minColumns, CARD.maxColumns, 3));
      }
    }
    if (layer.kind === "stats" && patch.items) next.items = (Array.isArray(patch.items) ? patch.items : []).slice(0, CARD.maxStats).map((item) => ({ value: cut(item?.value, CARD.figure), label: cut(item?.label, CARD.label) }));
    return next;
  });
}
/** Puts a heat spot on a picture (percent of the picture), or takes it off with null. */
export function setLayerHeat(scene, key, heat) {
  return change(scene, key, (layer) => {
    if (layer.kind !== "image") return layer;
    const { heat: _old, ...rest } = layer;
    if (heat === null) return rest;
    return { ...rest, heat: { x: Math.round(number(heat.x, 0, 100, 50) * 10) / 10, y: Math.round(number(heat.y, 0, 100, 50) * 10) / 10, r: Math.round(number(heat.r, HEAT_LIMITS.minRadius, HEAT_LIMITS.maxRadius, 20) * 10) / 10 } };
  });
}
