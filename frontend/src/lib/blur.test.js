import { describe, expect, it } from "vitest";
import { outputSize, personAlpha, pickPersonMask } from "./blur.js";

describe("personAlpha", () => {
  it("treats low probability as background, high as person, and ramps between", () => {
    const rgba = new Uint8ClampedArray(5 * 4);
    personAlpha(new Float32Array([0, 0.3, 0.5, 0.7, 1]), rgba, null);
    expect([...rgba].filter((_, i) => i % 4 === 3)).toEqual([0, 0, 128, 255, 255]);
  });
  it("leaves the colour channels alone", () => {
    const rgba = new Uint8ClampedArray([9, 8, 7, 0]);
    personAlpha(new Float32Array([1]), rgba, null);
    expect([...rgba]).toEqual([9, 8, 7, 255]);
  });
  it("blends with the previous frame so the edge does not flicker", () => {
    const smooth = new Float32Array([1]);
    const rgba = new Uint8ClampedArray(4);
    personAlpha(new Float32Array([0]), rgba, smooth);
    expect(rgba[3]).toBe(102); // 0.4 of the old person, 0.6 of the new background
    expect(smooth[0]).toBeCloseTo(0.4);
    personAlpha(new Float32Array([0]), rgba, smooth);
    expect(rgba[3]).toBeLessThan(102);
  });
});

describe("pickPersonMask", () => {
  it("uses the mask labelled person", () => {
    expect(pickPersonMask(["background", "person"], 2)).toEqual({ index: 1, invert: false });
    expect(pickPersonMask(["person", "background"], 2)).toEqual({ index: 0, invert: false });
  });
  it("takes the second of two masks when the labels are missing", () => {
    expect(pickPersonMask([], 2)).toEqual({ index: 1, invert: false });
  });
  it("inverts a single background mask and takes a single unlabelled mask as it is", () => {
    expect(pickPersonMask(["background"], 1)).toEqual({ index: 0, invert: true });
    expect(pickPersonMask([], 1)).toEqual({ index: 0, invert: false });
  });
});

describe("outputSize", () => {
  it("keeps the camera's shape and caps the width", () => {
    expect(outputSize(1920, 1080)).toEqual({ width: 960, height: 540 });
    expect(outputSize(640, 480)).toEqual({ width: 640, height: 480 });
  });
});
