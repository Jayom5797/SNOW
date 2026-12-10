import { describe, expect, it } from "vitest";
import { barsFor, computePeaks } from "./waveform.js";

describe("computePeaks", () => {
  it("takes the loudest sample of each part and scales the loudest part to 1", () => {
    const samples = new Float32Array([0.1, -0.2, 0.05, 0.0, 0.5, -0.4, 0.0, 0.0]);
    computePeaks(samples, 4).forEach((value, i) => expect(value).toBeCloseTo([0.4, 0.1, 1, 0][i], 5));
  });
  it("keeps silence flat", () => {
    expect(computePeaks(new Float32Array(100), 10)).toEqual(new Array(10).fill(0));
  });
  it("never makes more buckets than there are samples", () => {
    expect(computePeaks(new Float32Array([0.5, 0.25]), 600)).toEqual([1, 0.5]);
  });
  it("handles empty input", () => {
    expect(computePeaks(new Float32Array(0), 10)).toHaveLength(1);
  });
});

describe("barsFor", () => {
  const peaks = [0, 0.2, 0.4, 0.6, 0.8, 1, 0.8, 0.6, 0.4, 0.2];
  it("shows the whole recording as bars", () => {
    expect(barsFor(peaks, 10000, 0, 10000, 5)).toEqual([0.2, 0.6, 1, 0.8, 0.4]);
  });
  it("shows only the playing part", () => {
    expect(barsFor(peaks, 10000, 5000, 10000, 5)).toEqual([1, 0.8, 0.6, 0.4, 0.2]);
  });
  it("answers nothing without peaks, time or room", () => {
    expect(barsFor(null, 1000, 0, 1000, 5)).toEqual([]);
    expect(barsFor(peaks, 0, 0, 1000, 5)).toEqual([]);
    expect(barsFor(peaks, 1000, 500, 500, 5)).toEqual([]);
    expect(barsFor(peaks, 1000, 0, 1000, 0)).toEqual([]);
  });
  it("copes with more bars than peaks", () => {
    const bars = barsFor([0.5, 1], 1000, 0, 1000, 8);
    expect(bars).toHaveLength(8);
    expect(bars.every((value) => value >= 0.5)).toBe(true);
  });
});
