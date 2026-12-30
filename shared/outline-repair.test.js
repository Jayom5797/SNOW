import { describe, expect, it } from "vitest";
import { repairOutline } from "./outline-repair.js";
import { checkOutline } from "./storyboard.js";

const scene = (layout, extra = {}) => ({ layout, seconds: 5, purpose: `This ${layout} scene shows one part of the game.`, ...extra });
const IMAGES = ["a.png", "b.png", "c.png", "d.png", "e.png", "f.png"];
const base = (scenes) => ({ title: "Ghostlight Isles", look: "calm", scenes });

describe("repairOutline", () => {
  it("leaves a good outline as it is", () => {
    const outline = base([scene("title"), scene("statement"), scene("picture", { picture: { path: "a.png" } }), scene("end")]);
    const out = repairOutline(outline, { images: IMAGES, looked: ["a.png"] });
    expect(out.notes).toEqual([]);
    expect(out.outline.scenes).toEqual(outline.scenes);
  });
  it("keeps the outline to ten scenes, dropping statements from the middle first", () => {
    const scenes = [scene("title"), ...Array.from({ length: 10 }, () => scene("statement")), scene("diagram", { hints: ["x.js"] }), scene("end")];
    const out = repairOutline(base(scenes), {});
    expect(out.outline.scenes).toHaveLength(10);
    expect(out.outline.scenes[0].layout).toBe("title");
    expect(out.outline.scenes.at(-1).layout).toBe("end");
    expect(out.outline.scenes.some((item) => item.layout === "diagram")).toBe(true);
  });
  it("takes pictures off scenes when there are too many, when they were not looked at, are not real or repeat", () => {
    const scenes = [scene("title"), ...IMAGES.map((path) => scene("picture", { picture: { path } })), scene("picture", { picture: { path: "a.png" } }), scene("picture", { picture: { path: "nope.png" } }), scene("end")];
    const out = repairOutline(base(scenes), { images: IMAGES, looked: ["a.png", "b.png", "c.png", "d.png", "e.png"] });
    const pictures = out.outline.scenes.filter((item) => item.picture);
    expect(pictures.length).toBeLessThanOrEqual(4);
    expect(new Set(pictures.map((item) => item.picture.path)).size).toBe(pictures.length);
    expect(out.outline.scenes.filter((item) => item.layout === "picture" && !item.picture)).toEqual([]);
    expect(out.notes.join(" ")).toMatch(/not looked at|not a picture|already used|too many/);
  });
  it("gives a figures scene the README to read, or makes it a statement when there is none", () => {
    const scenes = [scene("title"), scene("stats"), scene("code"), scene("end")];
    const withReadme = repairOutline(base(scenes), { readme: "README.md" });
    expect(withReadme.outline.scenes[1]).toMatchObject({ layout: "stats", hints: ["README.md"] });
    expect(withReadme.outline.scenes[2].layout).toBe("statement");
    const without = repairOutline(base(scenes), {});
    expect(without.outline.scenes[1].layout).toBe("statement");
  });
  it("puts the title first and the end card last, and nowhere else", () => {
    const out = repairOutline(base([scene("statement"), scene("end"), scene("title"), scene("statement")]), {});
    expect(out.outline.scenes.map((item) => item.layout)).toEqual(["title", "statement", "statement", "end"]);
  });
  it("fits the length asked for and the limits of each scene", () => {
    const out = repairOutline(base([scene("title", { seconds: 9 }), scene("statement", { seconds: 40 }), scene("statement", { seconds: 0.2 }), scene("end", { seconds: 9 })]), { maxSeconds: 20 });
    const total = out.outline.scenes.reduce((sum, item) => sum + item.seconds, 0);
    expect(total).toBeLessThanOrEqual(20);
    expect(out.outline.scenes.every((item) => item.seconds >= 2)).toBe(true);
  });
  it("cuts a purpose that is too long at a word and does not change the input", () => {
    const long = "word ".repeat(80);
    const input = base([scene("title", { purpose: long }), scene("statement"), scene("end")]);
    const out = repairOutline(input, {});
    expect(out.outline.scenes[0].purpose.length).toBeLessThanOrEqual(220);
    expect(input.scenes[0].purpose).toBe(long);
  });
  it("makes an outline the checks accept out of what the real run sent", () => {
    const sent = base([
      scene("title", { seconds: 2 }),
      ...["01", "02", "03", "04", "05", "06", "07"].map((n) => scene("picture", { picture: { path: `Documents/screenshots/${n}.png` } })),
      scene("statement"),
      scene("stats"),
      scene("code"),
      scene("end"),
    ]);
    const paths = ["01", "02", "03", "04", "05", "06", "07"].map((n) => `Documents/screenshots/${n}.png`);
    const out = repairOutline(sent, { images: paths, looked: paths, readme: "README.md" });
    expect(checkOutline(out.outline).ok).toBe(true);
  });
});
