import { describe, expect, it } from "vitest";
import { MIN_PLAYS, busiestLeave, rangeLabel, sinceDay, summarize } from "./insights.js";

const row = (kind, key, n, day = "2026-12-20") => ({ day, kind, key, n });

describe("summarize", () => {
  it("adds up the days and works out the finish rate and the average watch time", () => {
    const result = summarize([row("view", "all", 12), row("view", "all", 8, "2026-12-21"), row("play", "all", 10), row("finish", "all", 4), row("seconds", "all", 300), row("seconds", "all", 100, "2026-12-21")]);
    expect(result).toMatchObject({ views: 20, plays: 10, finishes: 4, finishRate: 0.4, averageSeconds: 40, enough: true });
    expect(result.byDay).toEqual([{ day: "2026-12-20", views: 12 }, { day: "2026-12-21", views: 8 }]);
  });
  it("puts where viewers stopped into ten slots", () => {
    const result = summarize([row("leave", "0", 3), row("leave", "4", 5), row("leave", "4", 1, "2026-12-22"), row("leave", "9", 2)]);
    expect(result.leaves).toEqual([3, 0, 0, 0, 6, 0, 0, 0, 0, 2]);
    expect(result.leavers).toBe(11);
    expect(busiestLeave(result.leaves)).toBe(4);
  });
  it("has no rates when nobody pressed play, and says the sample is small below the minimum", () => {
    const empty = summarize([row("view", "all", 3)]);
    expect(empty.finishRate).toBeNull();
    expect(empty.averageSeconds).toBeNull();
    expect(empty.enough).toBe(false);
    expect(summarize([row("play", "all", MIN_PLAYS - 1)]).enough).toBe(false);
  });
  it("copes with no rows, counts that come back as text, and rows it does not know", () => {
    expect(summarize(null).views).toBe(0);
    expect(summarize([row("view", "all", "7")]).views).toBe(7);
    expect(summarize([row("secret", "all", 5), row("leave", "x", 5), row("view", "all", -1)])).toMatchObject({ views: 0, leavers: 0 });
  });
  it("never reports a finish rate above one hundred percent", () => {
    expect(summarize([row("play", "all", 2), row("finish", "all", 5)]).finishRate).toBe(1);
  });
});

describe("helpers", () => {
  it("names a tenth and finds the first day of the window", () => {
    expect(rangeLabel(0)).toBe("0 to 10%");
    expect(rangeLabel(9)).toBe("90 to 100%");
    expect(sinceDay(new Date("2026-12-31T12:00:00Z"), 30)).toBe("2026-12-01");
    expect(busiestLeave(new Array(10).fill(0))).toBeNull();
  });
});