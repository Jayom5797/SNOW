import { describe, expect, it } from "vitest";
import { cutAt, cutBefore, cutWithin, findCuts, mergeCuts } from "./pauses.js";

const w = (word, s, e) => ({ w: word, s, e });
const window = { startMs: 0, endMs: 10000 };

describe("findCuts", () => {
  it("cuts a long pause but keeps a short beat of it", () => {
    const words = [w("Upload", 100, 600), w("the", 650, 800), w("file", 2800, 3200)];
    const result = findCuts(words, { startMs: 100, endMs: 3200 });
    expect(result.cuts).toEqual([{ start_ms: 925, end_ms: 2675 }]);
    expect(result.pauses).toBe(1);
    expect(result.savedMs).toBe(1750);
  });
  it("leaves pauses shorter than the limit alone", () => {
    expect(findCuts([w("a", 0, 300), w("b", 800, 1000)], { startMs: 0, endMs: 1000 }).cuts).toEqual([]);
  });
  it("cuts silence before the first word and after the last", () => {
    const result = findCuts([w("Hello", 2000, 2500)], window);
    expect(result.cuts).toEqual([{ start_ms: 0, end_ms: 1875 }, { start_ms: 2625, end_ms: 10000 }]);
    expect(result.pauses).toBe(2);
  });
  it("cuts filler words, and joins them with the pause beside them", () => {
    const words = [w("So", 0, 300), w("um", 1500, 1900), w("the", 2000, 2200)];
    const result = findCuts(words, { startMs: 0, endMs: 2200 });
    expect(result.fillers).toBe(1);
    expect(result.cuts).toEqual([{ start_ms: 425, end_ms: 1900 }]);
  });
  it("can leave filler words in", () => {
    const words = [w("So", 0, 300), w("um", 400, 700), w("the", 800, 900)];
    expect(findCuts(words, { startMs: 0, endMs: 900 }, { fillers: false }).cuts).toEqual([]);
  });
  it("does not take words like 'umbrella' or 'ahead' for fillers", () => {
    const words = [w("umbrella", 0, 500), w("ahead", 600, 1000), w("Um,", 1100, 1300)];
    expect(findCuts(words, { startMs: 0, endMs: 1300 }).fillers).toBe(1);
  });
  it("only looks inside the playing part, and stays inside it", () => {
    const words = [w("a", 0, 100), w("b", 5000, 5200), w("c", 9000, 9100)];
    const result = findCuts(words, { startMs: 4000, endMs: 6000 });
    expect(result.cuts.every((cut) => cut.start_ms >= 4000 && cut.end_ms <= 6000)).toBe(true);
  });
  it("answers nothing for no words", () => {
    expect(findCuts([], window)).toEqual({ cuts: [], pauses: 0, fillers: 0, savedMs: 0 });
  });
  it("uses a different pause limit when asked", () => {
    const words = [w("a", 0, 100), w("b", 1000, 1100)];
    expect(findCuts(words, { startMs: 0, endMs: 1100 }, { minPauseMs: 500 }).cuts).toHaveLength(1);
    expect(findCuts(words, { startMs: 0, endMs: 1100 }, { minPauseMs: 1500 }).cuts).toHaveLength(0);
  });
});

describe("mergeCuts", () => {
  it("sorts, joins neighbours and drops tiny ones", () => {
    expect(mergeCuts([{ start_ms: 2000, end_ms: 2500 }, { start_ms: 100, end_ms: 1000 }, { start_ms: 1020, end_ms: 1500 }, { start_ms: 5000, end_ms: 5050 }])).toEqual([{ start_ms: 100, end_ms: 1500 }, { start_ms: 2000, end_ms: 2500 }]);
  });
});

describe("cut helpers", () => {
  const cuts = [{ start_ms: 1000, end_ms: 2000 }, { start_ms: 4000, end_ms: 5000 }];
  it("counts how much is cut before a time", () => {
    expect(cutBefore(cuts, 500)).toBe(0);
    expect(cutBefore(cuts, 1500)).toBe(500);
    expect(cutBefore(cuts, 4500)).toBe(1500);
    expect(cutBefore(cuts, 9000)).toBe(2000);
  });
  it("finds the cut around a time", () => {
    expect(cutAt(cuts, 1500)).toBe(cuts[0]);
    expect(cutAt(cuts, 2000)).toBeNull();
    expect(cutAt(undefined, 1)).toBeNull();
  });
  it("counts the cut inside a range", () => {
    expect(cutWithin(cuts, 1500, 4500)).toBe(1000);
    expect(cutWithin(cuts, 0, 500)).toBe(0);
  });
});
