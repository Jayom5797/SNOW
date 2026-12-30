import { describe, expect, it } from "vitest";
import { checkScene } from "../src/check-scene.mjs";

// Reading and compiling only (render: false): no browser. The picture's own aspect is known from `images`.
const scene = (aspect) => `import React from "react";\nimport { Stage, Frame } from "../../../src/kit";\nexport const Scene = ({ images }) => (<Stage><Frame src={images["a.png"].url} aspect={${aspect}} x={900} y={500} h={600} /></Stage>);`;
describe("checkScene, reading and compiling", () => {
  it("does not throw when pictures are given, and passes the picture's own aspect", async () => {
    const out = await checkScene({ code: scene("1.7778"), facts: {}, images: { "a.png": { aspect: 1.7778 } }, render: false });
    expect(out).toMatchObject({ ok: true, stage: "done" });
  });
  it("names a Frame whose aspect is not the picture's", async () => {
    const out = await checkScene({ code: scene("1.2"), facts: {}, images: { "a.png": { aspect: 1.7778 } }, render: false });
    expect(out.ok).toBe(false);
    expect(out.problems.join()).toMatch(/does not match the picture/);
  });
  it("works with no pictures at all", async () => {
    const out = await checkScene({ code: scene("1.2"), facts: {}, render: false });
    expect(out.ok).toBe(true);
  });
});