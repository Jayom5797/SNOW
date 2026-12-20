import { describe, expect, it } from "vitest";
import { diagramAddress, returnFrom, returnLabel, safeReturn, sceneAddress, stripReturn, withReturn } from "./nav.js";

describe("safeReturn", () => {
  it("accepts places inside the site", () => {
    expect(safeReturn("/tours/abc?scene=one")).toBe("/tours/abc?scene=one");
    expect(safeReturn("/dashboard")).toBe("/dashboard");
  });
  it.each(["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", "tours/abc", "", null, undefined, 5, "/a\nb", "/a\u0000b", "/" + "a".repeat(400), "/javascript:alert(1)"])("refuses %s", (value) => {
    expect(safeReturn(value)).toBeNull();
  });
});

describe("withReturn", () => {
  it("adds the page the person came from", () => {
    expect(withReturn("/diagrams/d1", "/tours/t1?scene=one")).toBe("/diagrams/d1?from=%2Ftours%2Ft1%3Fscene%3Done");
  });
  it("keeps the target's own query", () => {
    expect(withReturn("/tours/t1?scene=one", "/diagrams/d1")).toBe("/tours/t1?scene=one&from=%2Fdiagrams%2Fd1");
  });
  it("does not stack return addresses: the page it came from loses its own", () => {
    const first = withReturn("/diagrams/d1", "/tours/t1?scene=one");
    const second = withReturn("/tours/t1?scene=one", first);
    expect(second).toBe("/tours/t1?scene=one&from=%2Fdiagrams%2Fd1");
    expect(second.length).toBeLessThan(80);
  });
  it("is just the target when the origin is not a safe address, and the dashboard for an unsafe target", () => {
    expect(withReturn("/diagrams/d1", "https://evil.example")).toBe("/diagrams/d1");
    expect(withReturn("https://evil.example", "/tours/t1")).toBe("/dashboard");
  });
});

describe("stripReturn and returnFrom", () => {
  it("removes only the return address", () => {
    expect(stripReturn("/tours/t1?scene=one&from=%2Fx")).toBe("/tours/t1?scene=one");
    expect(stripReturn("/tours/t1?from=%2Fx")).toBe("/tours/t1");
    expect(stripReturn("/tours/t1")).toBe("/tours/t1");
  });
  it("reads a safe return address from a search string", () => {
    expect(returnFrom("?from=%2Ftours%2Ft1%3Fscene%3Done")).toBe("/tours/t1?scene=one");
    expect(returnFrom("?from=https%3A%2F%2Fevil.example")).toBeNull();
    expect(returnFrom("?from=%2F%2Fevil.example")).toBeNull();
    expect(returnFrom("")).toBeNull();
    expect(returnFrom(undefined)).toBeNull();
  });
});

describe("returnLabel", () => {
  it.each([
    ["/diagrams/d1", "Back to the diagram"],
    ["/diagrams", "Back to your diagrams"],
    ["/tours/t1", "Back to the video"],
    ["/tours/t1?scene=one", "Back to the video"],
    ["/tours/t1/scenes/one", "Back to the scene"],
    ["/tours/t1/preview", "Back to the preview"],
    ["/tours", "Back to your tours"],
    ["/make/j1", "Back to Make a video"],
    ["/repositories/r1", "Back to the repository"],
    ["/agent-runs/j1", "Back to the helper's work"],
    ["/dashboard", "Back to the dashboard"],
  ["/library", "Back to the library"],
  ["/library?repo=r1&type=tour", "Back to the library"],
    ["/somewhere", "Go back"],
  ])("%s is called %s", (path, label) => expect(returnLabel(path)).toBe(label));
});

describe("addresses", () => {
  it("makes a scene address with its key escaped", () => {
    expect(sceneAddress("t1", "scene 1")).toBe("/tours/t1?scene=scene%201");
    expect(sceneAddress("t1")).toBe("/tours/t1");
  });
  it("makes a diagram address that comes back to where it was opened", () => {
    expect(diagramAddress("d1", "/tours/t1?scene=one")).toBe("/diagrams/d1?from=%2Ftours%2Ft1%3Fscene%3Done");
  });
});
