import { describe, expect, it } from "vitest";
import { audioFilter, frameCount, playSegments, rawTimeAt, segmentsLength } from "../scripts/export-plan.mjs";

describe("playSegments", () => {
  it("is the whole recording with no trim and no cuts", () => expect(playSegments({ durationMs: 10000 })).toEqual([[0, 10000]]));
  it("follows the trim", () => expect(playSegments({ trim: { start_ms: 2000, end_ms: 7000 }, durationMs: 10000 })).toEqual([[2000, 7000]]));
  it("never runs past the recording", () => expect(playSegments({ trim: { start_ms: 0, end_ms: 99000 }, durationMs: 10000 })).toEqual([[0, 10000]]));
  it("leaves out the cuts", () => {
    const segments = playSegments({ cuts: [{ start_ms: 3000, end_ms: 4000 }, { start_ms: 6000, end_ms: 6500 }], durationMs: 10000 });
    expect(segments).toEqual([[0, 3000], [4000, 6000], [6500, 10000]]);
    expect(segmentsLength(segments)).toBe(8500);
  });
  it("handles a cut at the start, at the end, and outside the trim", () => {
    expect(playSegments({ cuts: [{ start_ms: 0, end_ms: 500 }], durationMs: 2000 })).toEqual([[500, 2000]]);
    expect(playSegments({ cuts: [{ start_ms: 1500, end_ms: 2000 }], durationMs: 2000 })).toEqual([[0, 1500]]);
    expect(playSegments({ trim: { start_ms: 4000, end_ms: 6000 }, cuts: [{ start_ms: 0, end_ms: 1000 }, { start_ms: 8000, end_ms: 9000 }], durationMs: 10000 })).toEqual([[4000, 6000]]);
  });
  it("is empty when nothing is left", () => {
    expect(playSegments({ durationMs: 0 })).toEqual([]);
    expect(playSegments({ cuts: [{ start_ms: 0, end_ms: 2000 }], durationMs: 2000 })).toEqual([]);
  });
  it("copes with cuts given out of order", () => {
    expect(playSegments({ cuts: [{ start_ms: 6000, end_ms: 7000 }, { start_ms: 1000, end_ms: 2000 }], durationMs: 8000 })).toEqual([[0, 1000], [2000, 6000], [7000, 8000]]);
  });
});

describe("rawTimeAt", () => {
  const segments = [[0, 3000], [4000, 6000]];
  it("is the same time before the first cut", () => expect(rawTimeAt(segments, 1500)).toBe(1500));
  it("jumps over a cut", () => {
    expect(rawTimeAt(segments, 3000)).toBe(4000);
    expect(rawTimeAt(segments, 4000)).toBe(5000);
  });
  it("stays on the last moment past the end", () => expect(rawTimeAt(segments, 99000)).toBe(6000));
  it("is zero when nothing plays", () => expect(rawTimeAt([], 500)).toBe(0));
});

describe("frameCount", () => {
  it("rounds up and gives at least one frame", () => {
    expect(frameCount(2000, 24)).toBe(48);
    expect(frameCount(2010, 24)).toBe(49);
    expect(frameCount(0, 24)).toBe(1);
  });
});

describe("audioFilter", () => {
  it("is null with no narration", () => expect(audioFilter([])).toBeNull());
  it("trims, delays and mixes every stretch", () => {
    const filter = audioFilter([
      { input: 1, startMs: 2000, segments: [[0, 3000], [4000, 6000]] },
      { input: 2, startMs: 7000, segments: [[500, 1500]] },
    ]);
    expect(filter).toContain("[1:a]atrim=start=0.000:end=3.000,asetpts=PTS-STARTPTS,adelay=2000|2000[a0]");
    expect(filter).toContain("[1:a]atrim=start=4.000:end=6.000,asetpts=PTS-STARTPTS,adelay=5000|5000[a1]");
    expect(filter).toContain("[2:a]atrim=start=0.500:end=1.500,asetpts=PTS-STARTPTS,adelay=7000|7000[a2]");
    expect(filter).toContain("[a0][a1][a2]amix=inputs=3:normalize=0:duration=longest[aout]");
  });
  it("needs no mix for a single stretch", () => {
    expect(audioFilter([{ input: 1, startMs: 0, segments: [[0, 1000]] }])).toContain("[a0]anull[aout]");
  });
});
