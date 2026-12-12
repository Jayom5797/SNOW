import { describe, expect, it } from "vitest";
import { NOTE_MAX, checkNote, markersFor, openCount, pinErrorMessage, sortPins } from "./feedback.js";

const pin = (over) => ({ id: "p", scene_key: "scene-1", at_ms: 1000, body: "hi", created_at: "2026-12-12T10:00:00Z", resolved_at: null, ...over });

describe("pinErrorMessage", () => {
  it("turns each database refusal into a sentence", () => {
    expect(pinErrorMessage({ message: "slow_down" })).toMatch(/Try again in a minute/);
    expect(pinErrorMessage({ message: 'P0001: tour_not_found' })).toMatch(/no longer shared/);
    expect(pinErrorMessage({ message: "bad_body" })).toContain(String(NOTE_MAX));
    expect(pinErrorMessage({ message: "scene_not_found" })).toMatch(/isn't in the version/);
  });
  it("has a plain fallback for anything else", () => {
    expect(pinErrorMessage({ message: "Failed to fetch" })).toMatch(/Check your connection/);
    expect(pinErrorMessage(null)).toMatch(/couldn't be sent/);
  });
});

describe("checkNote", () => {
  it("trims, and treats a blank name as none", () => {
    expect(checkNote("  too fast here  ", "  ")).toEqual({ ok: true, body: "too fast here", name: null });
    expect(checkNote("x", " Sam ")).toEqual({ ok: true, body: "x", name: "Sam" });
  });
  it("refuses an empty, a too long note and a too long name", () => {
    expect(checkNote("   ", "").ok).toBe(false);
    expect(checkNote("x".repeat(NOTE_MAX + 1), "").ok).toBe(false);
    expect(checkNote("x".repeat(NOTE_MAX), "").ok).toBe(true);
    expect(checkNote("x", "n".repeat(61)).ok).toBe(false);
  });
});

describe("markersFor", () => {
  it("places open notes of one scene along its length", () => {
    const markers = markersFor([pin({ id: "a", at_ms: 5000 }), pin({ id: "b", scene_key: "scene-2" }), pin({ id: "c", resolved_at: "2026-12-12T11:00:00Z" })], "scene-1", 20000);
    expect(markers).toEqual([{ id: "a", atMs: 5000, body: "hi", percent: 25 }]);
  });
  it("keeps a note past the end at the end and gives none when the length is unknown", () => {
    expect(markersFor([pin({ at_ms: 99000 })], "scene-1", 10000)[0].percent).toBe(100);
    expect(markersFor([pin()], "scene-1", 0)).toEqual([]);
  });
});

describe("sortPins and openCount", () => {
  it("lists open notes first, newest first", () => {
    const sorted = sortPins([pin({ id: "old", created_at: "2026-12-10T00:00:00Z" }), pin({ id: "done", resolved_at: "x", created_at: "2026-12-12T00:00:00Z" }), pin({ id: "new", created_at: "2026-12-11T00:00:00Z" })]);
    expect(sorted.map((item) => item.id)).toEqual(["new", "old", "done"]);
  });
  it("counts the open ones", () => {
    expect(openCount([pin(), pin({ resolved_at: "x" }), pin()])).toBe(2);
  });
});
