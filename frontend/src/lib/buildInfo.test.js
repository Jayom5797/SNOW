import { describe, expect, it } from "vitest";
import { formatUpdated } from "./buildInfo.js";

describe("formatUpdated", () => {
  it("gives the day, the date and the time", () => {
    expect(formatUpdated("2026-12-30T16:07:00Z", { timeZone: "Asia/Kolkata" })).toMatch(/^Updated Wednesday,? 30 December 2026( at|,) 21:37/);
    expect(formatUpdated("2026-12-30T16:07:00Z", { timeZone: "UTC" })).toMatch(/16:07 UTC$/);
  });
  it("gives nothing for a missing or unreadable time", () => {
    expect(formatUpdated("")).toBe("");
    expect(formatUpdated("not a time")).toBe("");
  });
});