import { describe, expect, it } from "vitest";
import { ACCOUNT_LINKS, APP_LINKS, pageKey } from "./appNav.js";

describe("the app's navigation lists", () => {
  it("has no repeated address or label, and every address is a page of the app", () => {
    const all = [...APP_LINKS, ...ACCOUNT_LINKS];
    expect(new Set(all.map((link) => link.to)).size).toBe(all.length);
    expect(new Set(all.map((link) => link.label)).size).toBe(all.length);
    expect(all.every((link) => link.to.startsWith("/") && link.label.length > 0)).toBe(true);
  });
  it("names the places a signed-in person goes", () => {
    expect(APP_LINKS.map((link) => link.label)).toEqual(["Dashboard", "Library", "Make a video", "Tours", "Diagrams"]);
    expect(ACCOUNT_LINKS.map((link) => link.label)).toEqual(["Profile", "Settings", "Help"]);
  });
  it("gives each main link a short name and an icon for the rail", () => {
    expect(APP_LINKS.every((link) => link.short && link.icon)).toBe(true);
  });
});

describe("which page a path belongs to", () => {
  it("keeps the scenes of one tour on one page, so choosing a scene does not move focus", () => {
    expect(pageKey("/tours/abc")).toBe("/tours/:id");
    expect(pageKey("/tours/abc/scenes/scene-2")).toBe("/tours/:id");
    expect(pageKey("/tours/abc/scenes/scene-9")).toBe("/tours/:id");
  });
  it("keeps the steps and runs of Make a video and Create on one page", () => {
    expect(pageKey("/make")).toBe("/make");
    expect(pageKey("/make/0a1b-job")).toBe("/make");
    expect(pageKey("/create/0a1b-job")).toBe("/create");
  });
  it("treats other pages as different pages, even with a trailing slash", () => {
    expect(pageKey("/tours")).toBe("/tours");
    expect(pageKey("/tours/")).toBe("/tours");
    expect(pageKey("/tours/abc/preview")).toBe("/tours/abc/preview");
    expect(pageKey("/diagrams/d1")).toBe("/diagrams/d1");
    expect(pageKey("/library")).toBe("/library");
    expect(pageKey("/")).toBe("/");
    expect(pageKey(undefined)).toBe("/");
  });
});
