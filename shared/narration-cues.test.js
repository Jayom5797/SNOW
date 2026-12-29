import { describe, expect, it } from "vitest";
import { cuesBrief, cuesFromWords, heardMs } from "./narration-cues.js";

const w = (text, s, e) => ({ w: text, s, e });
const SAMPLE = [w("The", 0, 200), w("model", 220, 600), w("reads", 620, 900), w("the", 920, 1000), w("scan.", 1020, 1500), w("It", 2600, 2700), w("finds", 2720, 3000), w("a", 3020, 3100), w("tumour", 3120, 3600)];

describe("cuesFromWords", () => {
  it("starts a phrase at each sentence end and at each long pause", () => {
    const cues = cuesFromWords(SAMPLE);
    expect(cues).toEqual([
      { at: 0, text: "The model reads the scan." },
      { at: 2.6, text: "It finds a tumour" },
    ]);
  });
  it("splits at a pause inside a sentence", () => {
    const cues = cuesFromWords([w("one", 0, 300), w("two", 340, 600), w("three", 1500, 1800)]);
    expect(cues.map((cue) => cue.text)).toEqual(["one two", "three"]);
    expect(cues[1].at).toBe(1.5);
  });
  it("counts time from the trim start and leaves out the cut parts", () => {
    const scene = { trim: { start_ms: 2000, end_ms: 4000 }, cuts: [{ start_ms: 2400, end_ms: 2900 }] };
    const cues = cuesFromWords([w("skip", 100, 300), w("keep", 2100, 2300), w("cut", 2500, 2700), w("later", 3000, 3300)], scene);
    expect(cues.map((cue) => cue.text)).toEqual(["keep", "later"]);
    // "later" starts at 3000: 1000 ms after the trim start, minus the 500 ms cut before it.
    expect(cues[1].at).toBe(0.5);
  });
  it("never returns more cues than asked for", () => {
    const many = Array.from({ length: 80 }, (_, i) => w(`word${i}`, i * 1000, i * 1000 + 200));
    expect(cuesFromWords(many, {}, { maxCues: 6 }).length).toBeLessThanOrEqual(6);
  });
  it("ignores bad words and an empty narration", () => {
    expect(cuesFromWords([])).toEqual([]);
    expect(cuesFromWords(undefined)).toEqual([]);
    expect(cuesFromWords([{ w: " ", s: 0, e: 1 }, { w: "x", s: "a", e: 1 }, null])).toEqual([]);
  });
  it("cuts a very long phrase for the brief", () => {
    const long = Array.from({ length: 40 }, (_, i) => w("a".repeat(10), i * 100, i * 100 + 90));
    expect(cuesFromWords(long, {}, { maxCues: 1, maxWords: 100 })[0].text.length).toBeLessThanOrEqual(120);
  });
});

describe("heardMs", () => {
  it("is the recording minus the trim and the cuts", () => {
    expect(heardMs({ recording: { id: "a", duration_ms: 10000 } })).toBe(10000);
    expect(heardMs({ recording: { id: "a", duration_ms: 10000 }, trim: { start_ms: 1000, end_ms: 9000 }, cuts: [{ start_ms: 2000, end_ms: 3000 }, { start_ms: 8500, end_ms: 9500 }] })).toBe(6500);
  });
  it("is null with no recording or no length", () => {
    expect(heardMs({ recording: null })).toBeNull();
    expect(heardMs({ recording: { id: "a" } })).toBeNull();
  });
});

describe("cuesBrief", () => {
  it("lists the cues and says they are timing only", () => {
    const text = cuesBrief([{ at: 1.5, text: "It finds a tumour" }]);
    expect(text).toContain('1.5 s: "It finds a tumour"');
    expect(text).toMatch(/only for TIMING/);
  });
  it("is empty with none", () => {
    expect(cuesBrief([])).toBe("");
  });
});
