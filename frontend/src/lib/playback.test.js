import { describe, expect, it } from "vitest";
import { activeHighlight, activeSegmentIndex, addHighlight, neighbour, parseClock, removeHighlight, updateHighlight } from "./playback.js";

const h = (at_ms, nodes = [], edges = []) => ({ at_ms, nodes, edges });

describe("activeHighlight", () => {
  const list = [h(0, ["a"]), h(2000, ["b"], ["e1"]), h(5000, [])];
  it("picks the last highlight that has started", () => {
    expect(activeHighlight(list, 0)).toBe(list[0]);
    expect(activeHighlight(list, 1999)).toBe(list[0]);
    expect(activeHighlight(list, 2000)).toBe(list[1]);
    expect(activeHighlight(list, 99999)).toBe(list[2]);
  });
  it("is null before the first and for no list", () => {
    expect(activeHighlight([h(500, ["a"])], 100)).toBeNull();
    expect(activeHighlight(undefined, 100)).toBeNull();
    expect(activeHighlight([], 100)).toBeNull();
  });
});

describe("activeSegmentIndex", () => {
  const segments = [{ start_ms: 0 }, { start_ms: 3000 }, { start_ms: 7000 }];
  it("finds the line being spoken", () => {
    expect([0, 2999, 3000, 6999, 7000, 90000].map((ms) => activeSegmentIndex(segments, ms))).toEqual([0, 0, 1, 1, 2, 2]);
  });
  it("is -1 before the first line, and for nothing", () => {
    expect(activeSegmentIndex([{ start_ms: 800 }], 100)).toBe(-1);
    expect(activeSegmentIndex(undefined, 100)).toBe(-1);
  });
});

describe("highlight list helpers", () => {
  it("keeps time order and replaces a highlight at the same moment", () => {
    let list = addHighlight([], h(3000, ["b"]));
    list = addHighlight(list, h(1000, ["a"]));
    expect(list.map((item) => item.at_ms)).toEqual([1000, 3000]);
    list = addHighlight(list, h(1000, ["c"]));
    expect(list).toEqual([h(1000, ["c"]), h(3000, ["b"])]);
  });
  it("re-sorts after a time change and removes by index without changing the original", () => {
    const list = [h(1000), h(3000)];
    expect(updateHighlight(list, 0, { at_ms: 5000 }).map((item) => item.at_ms)).toEqual([3000, 5000]);
    expect(removeHighlight(list, 0)).toEqual([h(3000)]);
    expect(list).toHaveLength(2);
  });
});

describe("parseClock", () => {
  it("reads seconds, minutes and fractions", () => {
    expect(parseClock("5")).toBe(5000);
    expect(parseClock("1:05")).toBe(65000);
    expect(parseClock("0:02.5")).toBe(2500);
    expect(parseClock(" 12.25 ")).toBe(12250);
  });
  it("rejects anything else", () => {
    for (const bad of ["", "abc", "1:75", "-3", "1:2:3", "1,5"]) expect(parseClock(bad), bad).toBeNull();
  });
});

describe("neighbour", () => {
  it("moves within the list and stops at the ends", () => {
    expect(neighbour(1, 3, 1)).toBe(2);
    expect(neighbour(2, 3, 1)).toBe(2);
    expect(neighbour(0, 3, -1)).toBe(0);
    expect(neighbour(1, 3, -1)).toBe(0);
  });
});
