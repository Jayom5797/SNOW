// The presenter's camera frame, placed by hand. A layout is either one of the presets (a corner and a size) or free: x, y and w, all in
// tenths of a percent of the stage. Pure rules, so they are tested on their own; the dragging itself is in PresenterFrame.
import { FACE_RANGE } from "../../../shared/tour-schema.js";

// The widths the presets stand for (the same 16, 24 and 34 percent the style sheet uses).
export const PRESET_W = { small: 1600, medium: 2400, large: 3400 };
export const CORNERS = [
  ["top-left", "Top left"],
  ["top-right", "Top right"],
  ["bottom-left", "Bottom left"],
  ["bottom-right", "Bottom right"],
  ["side", "Beside the diagram"],
];
export const SHAPES = [
  ["round", "Round"],
  ["rounded", "Rounded square"],
  ["rectangle", "Rectangle"],
];

const clamp = (value, min, max) => Math.min(Math.max(Math.round(value), min), max);

export const isFree = (layout) => Number.isInteger(layout?.x) && Number.isInteger(layout?.y) && Number.isInteger(layout?.w);
/** Width over height of the picture frame. */
export const faceAspect = (shape) => (shape === "rectangle" ? 16 / 9 : 1);
/** The frame's width in tenths of a percent of the stage, for a free frame or for the preset's size. */
export const faceWidth = (layout) => (isFree(layout) ? layout.w : (PRESET_W[layout?.size] ?? PRESET_W.medium));
/** The frame's height in tenths of a percent of the stage's height. `stageRatio` is the stage's width over its height. */
export const faceHeight = (layout, width, stageRatio) => Math.round((width * stageRatio) / faceAspect(layout?.shape));

/** Puts the frame at `box` ({x, y, w}, any may be missing), keeping it inside the stage. */
export function placeFace(layout, box, stageRatio = 16 / 9) {
  const width = clamp(box.w ?? faceWidth(layout), FACE_RANGE.minW, FACE_RANGE.maxW);
  const height = faceHeight(layout, width, stageRatio);
  const x = clamp(box.x ?? (isFree(layout) ? layout.x : 0), 0, Math.max(10000 - width, 0));
  const y = clamp(box.y ?? (isFree(layout) ? layout.y : 0), 0, Math.max(10000 - height, 0));
  return { ...layout, x, y, w: width };
}

/** Changes only the width, keeping the frame's top left corner (and inside the stage). */
export const resizeFace = (layout, width, stageRatio) => placeFace(layout, { w: width }, stageRatio);

/** Back to a preset: the frame goes to its corner again at its size. */
export function presetFace(layout) {
  const { x: _x, y: _y, w: _w, ...rest } = layout;
  return rest;
}

/** The nearest preset size for a width, so leaving a free frame keeps roughly the size it had. */
export function nearestSize(width) {
  return Object.entries(PRESET_W).reduce((best, [name, value]) => (Math.abs(value - width) < Math.abs(PRESET_W[best] - width) ? name : best), "medium");
}

/** The frame's box from where it is on screen: a frame in a corner becomes a free one exactly where it is. */
export function boxFromRects(face, stage) {
  if (!stage.width || !stage.height) return { x: 0, y: 0, w: PRESET_W.medium };
  return {
    x: Math.round(((face.left - stage.left) / stage.width) * 10000),
    y: Math.round(((face.top - stage.top) / stage.height) * 10000),
    w: Math.round((face.width / stage.width) * 10000),
  };
}

/** A free frame set in one of the four corners at `width`, with the same small margin the corner presets have. Used when a slider first changes the size. */
export function placeInCorner(layout, width, stageRatio = 16 / 9, corner = layout.corner) {
  const w = clamp(width, FACE_RANGE.minW, FACE_RANGE.maxW);
  const h = faceHeight(layout, w, stageRatio);
  const mx = 140;
  const my = Math.round(mx * stageRatio);
  const right = corner === "top-right" || corner === "bottom-right" || corner === "side";
  const bottom = corner === "bottom-left" || corner === "bottom-right" || corner === "side";
  return placeFace(layout, { x: right ? 10000 - w - mx : mx, y: bottom ? 10000 - h - my : my, w }, stageRatio);
}
