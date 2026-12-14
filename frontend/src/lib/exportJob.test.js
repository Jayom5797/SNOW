import { describe, expect, it } from "vitest";
import { exportKey, exportPhase, exportPlan, lengthLabel, sizeLabel } from "./exportJob.js";

describe("exportPlan", () => {
  const base = { visibility: "unlisted", latestVersion: 2, versionRevision: 7, draftRevision: 7 };
  it("exports the newest version as it is when nothing changed since", () => {
    expect(exportPlan(base)).toEqual({ needsPublish: false, reason: "none", version: 2, nextVisibility: null });
  });
  it("publishes first when there is no version yet, and shares by link", () => {
    expect(exportPlan({ ...base, latestVersion: null })).toMatchObject({ needsPublish: true, reason: "never", version: 1, nextVisibility: "unlisted" });
  });
  it("publishes first when the draft changed after the newest version", () => {
    expect(exportPlan({ ...base, draftRevision: 9 })).toMatchObject({ needsPublish: true, reason: "changed", version: 3, nextVisibility: "unlisted" });
  });
  it("keeps a public tour public when it publishes again", () => {
    expect(exportPlan({ ...base, visibility: "public", draftRevision: 9 }).nextVisibility).toBe("public");
    expect(exportPlan({ ...base, visibility: "public", latestVersion: null }).nextVisibility).toBe("public");
  });
  it("shares a private tour by link, because the exporter opens it like a visitor", () => {
    expect(exportPlan({ ...base, visibility: "private" })).toMatchObject({ needsPublish: true, reason: "private", nextVisibility: "unlisted" });
  });
  it("does not call it changed when a revision is not known", () => {
    expect(exportPlan({ ...base, draftRevision: null }).needsPublish).toBe(false);
    expect(exportPlan({ ...base, versionRevision: null }).needsPublish).toBe(false);
  });
});

describe("labels", () => {
  it("writes sizes", () => {
    expect(sizeLabel(2048)).toBe("2 KB");
    expect(sizeLabel(10)).toBe("1 KB");
    expect(sizeLabel(12.4 * 1024 * 1024)).toBe("12.4 MB");
    expect(sizeLabel(null)).toBe("");
    expect(sizeLabel(-1)).toBe("");
  });
  it("writes lengths", () => {
    expect(lengthLabel(42000)).toBe("0:42");
    expect(lengthLabel(65000)).toBe("1:05");
    expect(lengthLabel(undefined)).toBe("");
  });
});

describe("exportPhase", () => {
  it.each([
    [null, "idle"],
    [{ status: "queued" }, "working"],
    [{ status: "running" }, "working"],
    [{ status: "succeeded" }, "done"],
    [{ status: "failed" }, "failed"],
    [{ status: "cancelled" }, "stopped"],
  ])("%j is %s", (job, phase) => expect(exportPhase(job)).toBe(phase));
  it("keeps one remembered job for each tour", () => {
    expect(exportKey("abc")).toBe("codetrail.export.abc");
  });
});