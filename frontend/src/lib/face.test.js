import { describe, expect, it } from "vitest";
import { DEFAULT_PRESENTER, validateTour } from "../../../shared/tour-schema.js";
import { PRESET_W, boxFromRects, faceHeight, faceWidth, isFree, nearestSize, placeFace, placeInCorner, presetFace, resizeFace } from "./face.js";

const scene = (presenter) => ({ key: "scene-1", title: "A", notes: "", recording: null, diagram_id: null, highlights: [], presenter });
const valid = (presenter) => validateTour({ schema: 2, scenes: [scene(presenter)] }).ok;

describe("a camera frame placed by hand", () => {
  it("is free only when x, y and w are all there", () => {
    expect(isFree(DEFAULT_PRESENTER)).toBe(false);
    expect(isFree({ ...DEFAULT_PRESENTER, x: 100, y: 100 })).toBe(false);
    expect(isFree({ ...DEFAULT_PRESENTER, x: 100, y: 100, w: 2000 })).toBe(true);
  });
  it("uses the preset's width until it is placed", () => {
    expect(faceWidth({ ...DEFAULT_PRESENTER, size: "small" })).toBe(PRESET_W.small);
    expect(faceWidth({ ...DEFAULT_PRESENTER, x: 0, y: 0, w: 4321 })).toBe(4321);
  });
  it("is taller than wide when round, as wide as it is tall in pixels", () => {
    // On a 16 by 9 stage a square frame that is 20% wide is 35.6% tall.
    expect(faceHeight({ shape: "round" }, 2000, 16 / 9)).toBe(3556);
    expect(faceHeight({ shape: "rectangle" }, 2000, 16 / 9)).toBe(2000);
  });
  it("stays inside the stage", () => {
    const placed = placeFace(DEFAULT_PRESENTER, { x: 99999, y: 99999, w: 2400 });
    expect(placed.x).toBe(10000 - 2400);
    expect(placed.y).toBe(10000 - faceHeight(DEFAULT_PRESENTER, 2400, 16 / 9));
    expect(placeFace(DEFAULT_PRESENTER, { x: -50, y: -50, w: 2400 })).toMatchObject({ x: 0, y: 0 });
  });
  it("holds the width between 5% and 60%", () => {
    expect(placeFace(DEFAULT_PRESENTER, { x: 0, y: 0, w: 10 }).w).toBe(500);
    expect(placeFace(DEFAULT_PRESENTER, { x: 0, y: 0, w: 9999 }).w).toBe(6000);
  });
  it("moves a corner frame only after it has a place, and keeps its other settings", () => {
    const placed = placeFace(DEFAULT_PRESENTER, { x: 1000, y: 2000, w: 3000 });
    expect(placed).toMatchObject({ shape: DEFAULT_PRESENTER.shape, mirror: true, x: 1000, y: 2000, w: 3000 });
  });
  it("resizing keeps the top left corner and pulls the frame back inside if it would leave the stage", () => {
    const placed = placeFace(DEFAULT_PRESENTER, { x: 8000, y: 100, w: 1500 });
    const bigger = resizeFace(placed, 4000);
    expect(bigger.w).toBe(4000);
    expect(bigger.x).toBe(6000);
    expect(bigger.y).toBe(100);
  });
  it("sets a frame in a corner at a width, inside the stage", () => {
    const bottomRight = placeInCorner({ ...DEFAULT_PRESENTER, corner: "bottom-right", shape: "rectangle" }, 3000);
    expect(bottomRight.x).toBe(10000 - 3000 - 140);
    expect(bottomRight.y).toBeLessThanOrEqual(10000 - faceHeight({ shape: "rectangle" }, 3000, 16 / 9));
    const topLeft = placeInCorner({ ...DEFAULT_PRESENTER, corner: "top-left" }, 2000);
    expect(topLeft).toMatchObject({ x: 140, w: 2000 });
    expect(topLeft.y).toBeGreaterThan(0);
  });
  it("goes back to a preset by dropping the three numbers", () => {
    const back = presetFace(placeFace(DEFAULT_PRESENTER, { x: 10, y: 10, w: 2000 }));
    expect(isFree(back)).toBe(false);
    expect(back.corner).toBe(DEFAULT_PRESENTER.corner);
  });
  it("finds the nearest preset size for a width", () => {
    expect(nearestSize(1500)).toBe("small");
    expect(nearestSize(2500)).toBe("medium");
    expect(nearestSize(5000)).toBe("large");
  });
  it("turns where a frame is on screen into its box", () => {
    const stage = { left: 100, top: 50, width: 1000, height: 500 };
    expect(boxFromRects({ left: 600, top: 300, width: 250 }, stage)).toEqual({ x: 5000, y: 5000, w: 2500 });
    expect(boxFromRects({ left: 0, top: 0, width: 10 }, { left: 0, top: 0, width: 0, height: 0 }).w).toBe(PRESET_W.medium);
  });
  it("passes the tour format, and is refused when incomplete or out of range", () => {
    expect(valid(placeFace(DEFAULT_PRESENTER, { x: 1000, y: 1000, w: 2400 }))).toBe(true);
    expect(valid({ ...DEFAULT_PRESENTER, x: 1000 })).toBe(false);
    expect(valid({ ...DEFAULT_PRESENTER, x: 1000, y: 1000, w: 100 })).toBe(false);
    expect(valid({ ...DEFAULT_PRESENTER, x: 20000, y: 0, w: 2000 })).toBe(false);
    expect(valid({ ...DEFAULT_PRESENTER, x: 0.5, y: 0, w: 2000 })).toBe(false);
  });
});
