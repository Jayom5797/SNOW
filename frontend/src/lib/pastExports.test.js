import { describe, expect, it } from "vitest";
import { pastExportRows } from "./pastExports.js";

const NOW = Date.parse("2026-12-30T12:00:00Z");
const job = (id, status, created, extra = {}) => ({ id, status, created_at: created, input: { tourId: "t1" }, result: { key: `exports/${id}.mp4`, size_bytes: 5 * 1024 * 1024 }, ...extra });
describe("pastExportRows", () => {
  it("lists the newest first, with the tour's title and the size", () => {
    const rows = pastExportRows([job("a", "succeeded", "2026-12-28T10:00:00Z"), job("b", "succeeded", "2026-12-29T10:00:00Z")], { t1: "Ghostlight Isles" }, NOW);
    expect(rows.map((row) => row.id)).toEqual(["b", "a"]);
    expect(rows[0]).toMatchObject({ title: "Ghostlight Isles", state: "ready", sizeMb: 5 });
  });
  it("says what became of each one", () => {
    const rows = pastExportRows([job("run", "running", "2026-12-30T11:00:00Z"), job("bad", "failed", "2026-12-30T10:00:00Z"), job("old", "succeeded", "2026-12-01T10:00:00Z"), job("nofile", "succeeded", "2026-12-30T09:00:00Z", { result: {} })], {}, NOW);
    expect(Object.fromEntries(rows.map((row) => [row.id, row.state]))).toEqual({ run: "working", bad: "failed", old: "expired", nofile: "expired" });
    expect(rows[0].title).toBe("A video");
  });
  it("copes with nothing", () => {
    expect(pastExportRows(undefined)).toEqual([]);
  });
});