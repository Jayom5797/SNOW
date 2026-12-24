import { describe, expect, it } from "vitest";
import { aspectOf, imageSize } from "./image-size.js";
import { factsOfScene, hasSomethingToShow } from "./scene-facts.js";
import { checkStoryboard, layersFor } from "./storyboard.js";

const ASSET = "5b1f0d6e-0000-4000-8000-0000000000aa";

describe("imageSize", () => {
  const png = (w, h) => {
    const b = Buffer.alloc(33);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b);
    b.writeUInt32BE(w, 16);
    b.writeUInt32BE(h, 20);
    return b;
  };
  it("reads a PNG", () => {
    expect(imageSize(png(354, 442))).toEqual({ width: 354, height: 442 });
    expect(aspectOf(png(354, 442))).toBe(0.8009);
  });
  it("reads a JPEG", () => {
    const b = Buffer.alloc(40);
    b[0] = 0xff;
    b[1] = 0xd8;
    b[2] = 0xff;
    b[3] = 0xc0;
    b.writeUInt16BE(17, 4);
    b.writeUInt16BE(300, 7); // height
    b.writeUInt16BE(200, 9); // width
    expect(imageSize(b)).toEqual({ width: 200, height: 300 });
  });
  it("reads a lossy and a lossless WebP", () => {
    const x = Buffer.alloc(40);
    x.write("RIFF", 0, "ascii");
    x.write("WEBP", 8, "ascii");
    x.write("VP8X", 12, "ascii");
    x.writeUIntLE(799, 24, 3);
    x.writeUIntLE(599, 27, 3);
    expect(imageSize(x)).toEqual({ width: 800, height: 600 });
    const l = Buffer.alloc(40);
    l.write("RIFF", 0, "ascii");
    l.write("WEBP", 8, "ascii");
    l.write("VP8L", 12, "ascii");
    l.writeUInt32LE(99 | (49 << 14), 21);
    expect(imageSize(l)).toEqual({ width: 100, height: 50 });
  });
  it("is null for anything else, a short file or a zero size", () => {
    expect(imageSize(Buffer.from("not an image at all, just some text here"))).toBeNull();
    expect(imageSize(Buffer.alloc(4))).toBeNull();
    expect(imageSize(png(0, 10))).toBeNull();
    expect(aspectOf(null)).toBeNull();
  });
});

describe("factsOfScene", () => {
  const text = (t, y, extra = {}) => ({ kind: "text", text: t, x: 1000, y, w: 6000, size: "medium", style: "plain", ...extra });
  it("takes the headline, the other lines in reading order, and skips decoration", () => {
    const { facts } = factsOfScene({
      title: "Result",
      layers: [text("Second line", 6000), text("Glioma, 99.08% sure", 1500, { size: "large" }), text("03", 3000, { style: "numeral", size: "large" }), { kind: "shape", shape: "rect", x: 1, y: 2, w: 3 }, text("First line", 4000)],
    });
    expect(facts).toEqual({ title: "Result", headline: "Glioma, 99.08% sure", lines: ["First line", "Second line"] });
  });
  it("keeps steps, stats and a result block with their figures", () => {
    const { facts } = factsOfScene({
      title: "T",
      layers: [
        text("Head", 500, { size: "large" }),
        { kind: "steps", x: 1, y: 2800, w: 8800, items: [{ label: "Upload", detail: "A CSV" }, { label: "Clean" }] },
        { kind: "stats", x: 1, y: 4500, w: 8800, items: [{ value: "96.75%", label: "ensemble" }] },
        { kind: "result", x: 1, y: 2000, w: 5000, heading: "Glioma", badge: "confident", rows: [{ label: "DenseNet-121", value: 96.06, text: "96.06%" }] },
      ],
    });
    expect(facts.steps).toEqual([{ label: "Upload", detail: "A CSV" }, { label: "Clean" }]);
    expect(facts.stats).toEqual([{ value: "96.75%", label: "ensemble" }]);
    expect(facts.result).toEqual({ heading: "Glioma", badge: "confident", rows: [{ label: "DenseNet-121", value: 96.06, text: "96.06%" }] });
  });
  it("names the picture by a fixed key and reports its asset separately", () => {
    const { facts, pictures } = factsOfScene({ title: "T", layers: [text("Head", 500, { size: "large" }), { kind: "image", asset: ASSET, alt: "scan.jpg from the repository", x: 1, y: 2, w: 3, heat: { x: 52, y: 38, r: 16 } }] });
    expect(pictures).toEqual([{ key: "picture", asset: ASSET, alt: "scan.jpg from the repository" }]);
    expect(facts.picture).toEqual({ key: "picture", alt: "scan.jpg from the repository", heat: { x: 52, y: 38, r: 16 } });
    expect(JSON.stringify(facts)).not.toContain(ASSET);
  });
  it("copes with a scene with no layers", () => {
    expect(factsOfScene({ title: "Empty" }).facts).toEqual({ title: "Empty" });
    expect(hasSomethingToShow(factsOfScene({ title: "Empty" }).facts)).toBe(false);
    expect(hasSomethingToShow({ headline: "x" })).toBe(true);
  });
  it("round-trips a scene made by the storyboard code", () => {
    const checked = checkStoryboard({ kind: "storyboard", title: "T", scenes: [{ layout: "title", seconds: 3, lines: ["Report maker", "Upload a file, get a report"] }, { layout: "statement", seconds: 5, lines: ["Cleaning runs in the background", "The API answers at once"], narration: "It is fast." }, { layout: "end", seconds: 3, lines: ["Try it today"] }] });
    expect(checked.ok, JSON.stringify(checked.problems)).toBe(true);
    const scene = { title: "Statement", layers: layersFor(checked.storyboard.scenes[1], () => null) };
    const { facts } = factsOfScene(scene);
    expect(facts.headline).toBe("Cleaning runs in the background");
    expect(facts.lines).toContain("The API answers at once");
  });
});
