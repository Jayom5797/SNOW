import { describe, expect, it } from "vitest";
import { TRANSITIONS, audioFilter, frameCount, musicFilter, parseLoudnorm, playSegments, polishApplyFilter, polishMeasureFilter, rawTimeAt, segmentsLength, shiftForTransitions, transitionLength } from "../scripts/export-plan.mjs";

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
  it("does not polish by itself: the polish is a separate, measured step", () => {
    expect(audioFilter([{ input: 1, startMs: 0, segments: [[0, 1000]] }])).not.toContain("loudnorm");
  });  it("needs no mix for a single stretch", () => {
    expect(audioFilter([{ input: 1, startMs: 0, segments: [[0, 1000]] }])).toContain("[a0]anull[aout]");
  });
});

describe("narration polish", () => {
  it("measures with a high-pass, a compressor and loudnorm set to -16 LUFS", () => {
    expect(polishMeasureFilter()).toMatch(/^highpass=f=90,acompressor=.*,loudnorm=I=-16:TP=-1\.5:LRA=11:print_format=json$/);
  });
  it("reads loudnorm's measurement from ffmpeg's output", () => {
    const stderr = `[Parsed_loudnorm_2 @ 0x1] \n{\n\t"input_i" : "-27.40",\n\t"input_tp" : "-12.10",\n\t"input_lra" : "0.00",\n\t"input_thresh" : "-37.50",\n\t"output_i" : "-16.20",\n\t"target_offset" : "0.20"\n}\n`;
    expect(parseLoudnorm(stderr)).toEqual({ i: -27.4, tp: -12.1, lra: 0, thresh: -37.5, offset: 0.2 });
  });
  it("gives nothing for a silent track or for output with no measurement", () => {
    expect(parseLoudnorm('{ "input_i" : "-inf", "input_tp" : "-inf", "input_lra" : "0.00", "input_thresh" : "-70.00", "target_offset" : "inf" }')).toBeNull();
    expect(parseLoudnorm("nothing here")).toBeNull();
    expect(parseLoudnorm(undefined)).toBeNull();
  });
  it("applies exactly what was measured, in linear mode", () => {
    const filter = polishApplyFilter({ i: -27.4, tp: -12.1, lra: 0, thresh: -37.5, offset: 0.2 });
    expect(filter).toContain("measured_I=-27.4:measured_TP=-12.1:measured_LRA=0:measured_thresh=-37.5:offset=0.2:linear=true");
    expect(filter.startsWith("highpass=f=90,")).toBe(true);
  });
});

describe("transitions between scenes", () => {
  it("names the ffmpeg effect for each kind, and none for a plain cut", () => {
    expect(TRANSITIONS.cut).toBeNull();
    expect(TRANSITIONS.fade).toBe("fade");
    expect(Object.keys(TRANSITIONS)).toEqual(["cut", "fade", "dissolve", "slide", "wipe", "zoom"]);
  });
  it("lasts a whole number of frames, at least one", () => {
    expect(transitionLength(500, 24)).toEqual({ frames: 12, ms: 500 });
    expect(transitionLength(500, 30)).toEqual({ frames: 15, ms: 500 });
    expect(transitionLength(10, 24)).toEqual({ frames: 1, ms: 42 });
  });
  it("starts each scene's narration later by one transition per earlier scene", () => {
    const parts = [{ input: 1, scene: 0, startMs: 0, segments: [[0, 1000]] }, { input: 2, scene: 2, startMs: 5000, segments: [[0, 1000]] }];
    expect(shiftForTransitions(parts, 500).map((part) => part.startMs)).toEqual([0, 6000]);
    expect(parts[1].startMs).toBe(5000);
  });
});

describe("musicFilter", () => {
  it("ducks the music under the narration, fades it, and mixes the two", () => {
    const filter = musicFilter({ hasNarration: true, durationMs: 20000, volume: 0.3 });
    expect(filter).toContain("[0:a]apad=whole_dur=20.000,atrim=duration=20.000,asplit=2[n1][n2]");
    expect(filter).toContain("volume=0.300,afade=t=in:st=0:d=1.50,afade=t=out:st=17.500:d=2.50[m]");
    expect(filter).toContain("[m][n1]sidechaincompress=");
    expect(filter).toContain("[n2][ducked]amix=inputs=2:normalize=0:duration=first[aout]");
  });
  it("plays the music alone, louder, when nobody speaks", () => {
    const filter = musicFilter({ hasNarration: false, durationMs: 10000, volume: 0.3 });
    expect(filter).toContain("volume=0.600");
    expect(filter).not.toContain("sidechaincompress");
    expect(filter.endsWith("[aout]")).toBe(true);
  });
  it("never lets the music alone go above full level", () => {
    expect(musicFilter({ hasNarration: false, durationMs: 10000, volume: 0.9 })).toContain("volume=1.000");
  });
  it("shortens the fades for a very short video", () => {
    expect(musicFilter({ hasNarration: false, durationMs: 2000, volume: 0.3 })).toContain("afade=t=in:st=0:d=0.50");
  });
});