import { describe, expect, it } from "vitest";
import { diagramDelta, nextBoxSpot, parseFit, pxToTenthsX, pxToTenthsY, relativeRect, toDiagramPoint, toStagePoint } from "./stageGeometry.js";

describe("pointer moves become tenths of a percent", () => {
  it("scales by the displayed size of the stage", () => {
    expect(pxToTenthsX(96, 960)).toBe(1000);
    expect(pxToTenthsY(27, 540)).toBe(500);
  });
  it("never divides by an unmeasured stage", () => {
    expect(pxToTenthsX(10, 0)).toBe(0);
    expect(pxToTenthsY(10, -3)).toBe(0);
  });
});

describe("the diagram's fit", () => {
  it("reads the three numbers the video writes, and refuses anything else", () => {
    expect(parseFit("1.5 120 -40")).toEqual({ scale: 1.5, tx: 120, ty: -40 });
    expect(parseFit("1.5 120")).toBeNull();
    expect(parseFit("x 1 2")).toBeNull();
    expect(parseFit("0 1 2")).toBeNull();
    expect(parseFit(null)).toBeNull();
  });
  it("turns a screen point into the diagram's units and back through the fit", () => {
    const rect = { left: 100, top: 50, width: 960, height: 540 };
    const stage = toStagePoint(580, 320, rect);
    expect(stage).toEqual({ x: 960, y: 540 });
    const fit = { scale: 2, tx: 100, ty: 40 };
    expect(toDiagramPoint(stage, fit)).toEqual({ x: 430, y: 250 });
    expect(toDiagramPoint(stage, null)).toBeNull();
  });
  it("turns a move in pixels into a move in diagram units", () => {
    // The stage is shown at half its size, so 50 px on screen is 100 px in the video, and a diagram drawn at scale 2 moves 50 units.
    expect(diagramDelta(50, 960, { scale: 2, tx: 0, ty: 0 })).toBe(50);
    expect(diagramDelta(50, 0, { scale: 2, tx: 0, ty: 0 })).toBe(0);
    expect(diagramDelta(50, 960, null)).toBe(0);
  });
});

describe("a new box", () => {
  it("goes under the lowest box, lined up with the left edge, or at the origin of an empty diagram", () => {
    expect(nextBoxSpot({ nodes: [] })).toEqual({ x: 0, y: 0 });
    expect(nextBoxSpot(null)).toEqual({ x: 0, y: 0 });
    expect(nextBoxSpot({ nodes: [{ x: 200, y: 10 }, { x: 80, y: 300 }] })).toEqual({ x: 80, y: 390 });
  });
});

describe("relativeRect", () => {
  it("measures a box from the stage's corner", () => {
    expect(relativeRect({ left: 130, top: 90, width: 40, height: 20 }, { left: 100, top: 50 })).toEqual({ left: 30, top: 40, width: 40, height: 20 });
  });
});
