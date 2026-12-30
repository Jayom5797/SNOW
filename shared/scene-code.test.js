import { describe, expect, it } from "vitest";
import { MAX_CHANGE_CHARS, cleanChangeRequest, codeProblems, extractCode, layoutProblems, numbersIn, SAFE } from "./scene-code.js";

const GOOD = `import React from "react";
import { Heading, Screen } from "../../../src/kit";
export const Scene: React.FC<{ data: { value: number } }> = ({ data }) => (
  <Screen><Heading size="display" at={0.4}>{data.value}</Heading></Screen>
);
`;

describe("extractCode", () => {
  it("takes the longest block", () => {
    expect(extractCode("a\n```tsx\nshort\n```\nb\n```tsx\nthe longer one\n```")).toBe("the longer one\n");
  });
  it("is null with no block", () => {
    expect(extractCode("no code here")).toBeNull();
  });
});

describe("codeProblems", () => {
  it("passes a plain scene", () => {
    expect(codeProblems(GOOD)).toEqual([]);
  });
  it("refuses an import outside the allowlist", () => {
    expect(codeProblems(`import x from "lodash";\n${GOOD}`).join()).toMatch(/lodash/);
    expect(codeProblems(`import fs from "node:fs";\n${GOOD}`).join()).toMatch(/node:fs/);
  });
  it.each([
    ["fetch", 'fetch("https://evil.example")'],
    ["eval", 'eval("1")'],
    ["document", "document.cookie"],
    ["window", "window.parent"],
    ["globalThis", "globalThis.process"],
    ["dynamic import", 'import("./x")'],
    ["new Function", 'new Function("return 1")'],
    ["XMLHttpRequest", "new XMLHttpRequest()"],
    ["WebSocket", 'new WebSocket("wss://x")'],
    ["setTimeout", "setTimeout(() => 1, 5)"],
    ["postMessage", 'postMessage("x", "*")'],
    ["navigator", "navigator.sendBeacon('x')"],
  ])("refuses %s", (_name, snippet) => {
    expect(codeProblems(`${GOOD}\nconst x = () => ${snippet};`).length).toBeGreaterThan(0);
  });
  it("needs a named Scene export", () => {
    expect(codeProblems(`import React from "react";\nexport default function Other() { return null; }`).join()).toMatch(/named component `Scene`/);
  });
  it("refuses long dashes unless they belong to a kept line", () => {
    const code = GOOD.replace("{data.value}", "a \u2014 b");
    expect(codeProblems(code).join()).toMatch(/dashes/);
    expect(codeProblems(code, { keep: ["a \u2014 b"] })).toEqual([]);
  });
  it("refuses late entrances and long gaps, in seconds", () => {
    expect(codeProblems(GOOD.replace("at={0.4}", "at={9}")).join()).toMatch(/SECONDS/);
    expect(codeProblems(GOOD.replace("at={0.4}", "gap={2}")).join()).toMatch(/gap/);
  });
  it("refuses a huge file", () => {
    expect(codeProblems(`${GOOD}\n// ${"x".repeat(30001)}`).join()).toMatch(/too long/);
  });
  it("refuses a figure typed into text that is not in the facts", () => {
    const code = GOOD.replace("{data.value}", "Accuracy 97.31%");
    expect(codeProblems(code, { allowedNumbers: numbersIn({ value: 96.75 }) }).join()).toMatch(/97\.31/);
  });
  it("accepts a figure that is in the facts, also inside a string", () => {
    const code = GOOD.replace("{data.value}", "Accuracy 96.75%");
    expect(codeProblems(code, { allowedNumbers: numbersIn({ note: "test accuracy 96.75 percent" }) })).toEqual([]);
  });
  it("does not take a CSS size or the film label for a figure", () => {
    const code = GOOD.replace("<Screen>", '<Screen corner="03 / 08">').replace("<Heading", '<Heading style={{ width: "100%", maxWidth: "1200", flex: "1 1 100" }}');
    expect(codeProblems(code, { allowedNumbers: new Set() })).toEqual([]);
  });
  it("does not mistake colours, sizes and transforms for figures", () => {
    const code = GOOD.replace("<Heading", '<Heading style={{ color: "#12af34", boxShadow: "0 0 28px rgba(12,34,56,0.35)", transform: "translateY(12.5px)", fontSize: "32px" }}');
    expect(codeProblems(code, { allowedNumbers: new Set() })).toEqual([]);
  });
});

describe("numbersIn", () => {
  it("collects numbers and digits in strings, deeply", () => {
    const found = numbersIn({ a: 1.5, b: [{ c: "scored 99.08 on 4 models" }], d: { e: 7 } });
    expect([...found].sort()).toEqual(["1.5", "4", "7", "99.08"]);
  });
});

const text = (t, x, y, w, h, extra = {}) => ({ text: t, x, y, w, h, font: 24, opacity: 1, block: null, ...extra });
const hero = text("Glioma", 200, 200, 600, 140, { font: 120 });

describe("layoutProblems", () => {
  it("passes a settled scene with a hero that uses the stage", () => {
    const report = {
      items: [hero, text("99.08%", 820, 220, 300, 80, { font: 72 }), text("Accuracy of each model", 200, 560, 500, 40)],
      blocks: [{ id: 1, kind: "picture", x: 1180, y: 100, w: 630, h: 880, opacity: 1 }, { id: 2, kind: "panel", x: 110, y: 140, w: 1020, h: 840, opacity: 1 }],
    };
    expect(layoutProblems(report)).toEqual([]);
  });
  it("names text that runs past the bottom", () => {
    const report = { items: [hero, text("The long caption", 300, SAFE.y + SAFE.h - 10, 500, 60)], blocks: [{ id: 1, kind: "panel", x: 110, y: 100, w: 1700, h: 884, opacity: 1 }] };
    expect(layoutProblems(report).join()).toMatch(/The long caption.*below the bottom/);
  });
  it("names text under the minimum size", () => {
    const report = { items: [hero, text("tiny", 300, 600, 100, 20, { font: 14 })], blocks: [{ id: 1, kind: "panel", x: 110, y: 100, w: 1700, h: 884, opacity: 1 }] };
    expect(layoutProblems(report).join()).toMatch(/tiny.*14px/);
  });
  it("names text that spills out of its card", () => {
    const report = { items: [hero, text("Spilling line", 700, 330, 400, 40, { block: 7 })], blocks: [{ id: 7, kind: "panel", x: 600, y: 200, w: 300, h: 200, opacity: 1 }, { id: 8, kind: "picture", x: 110, y: 400, w: 1200, h: 580, opacity: 1 }] };
    expect(layoutProblems(report).join()).toMatch(/Spilling line.*spills out of its card/);
  });
  it("names text on top of other text", () => {
    const report = { items: [hero, text("First", 300, 600, 400, 60), text("Second", 320, 610, 400, 60)], blocks: [{ id: 1, kind: "panel", x: 110, y: 100, w: 1700, h: 884, opacity: 1 }] };
    expect(layoutProblems(report).join()).toMatch(/First.*overlaps.*Second/);
  });
  it("names cards on top of each other", () => {
    const report = { items: [hero], blocks: [{ id: 1, kind: "panel", x: 110, y: 100, w: 900, h: 700, opacity: 1 }, { id: 2, kind: "picture", x: 500, y: 300, w: 900, h: 600, opacity: 1 }] };
    expect(layoutProblems(report).join()).toMatch(/overlaps a picture|overlaps a panel/);
  });
  it("names text lying on a picture it does not belong to", () => {
    const report = { items: [hero, text("On the scan", 300, 400, 300, 40)], blocks: [{ id: 2, kind: "picture", x: 200, y: 300, w: 800, h: 600, opacity: 1 }] };
    expect(layoutProblems(report).join()).toMatch(/On the scan.*sits on a picture/);
  });
  it("lets a picture's own caption sit on it", () => {
    const report = { items: [hero, text("INPUT: scan.jpg", 220, 320, 300, 30, { block: 2 })], blocks: [{ id: 2, kind: "picture", x: 200, y: 300, w: 800, h: 600, opacity: 1 }] };
    expect(layoutProblems(report).join()).not.toMatch(/sits on a picture/);
  });
  it("says when most of the stage is empty", () => {
    const report = { items: [text("Only this", 200, 200, 400, 120, { font: 100 })], blocks: [] };
    expect(layoutProblems(report).join()).toMatch(/empty: only \d+ percent/);
  });
  it("says when nothing leads the eye", () => {
    const rows = Array.from({ length: 6 }, (_, i) => text(`Row ${i}`, 200 + (i % 2) * 800, 150 + Math.floor(i / 2) * 280, 700, 240, { font: 40 }));
    expect(layoutProblems({ items: rows, blocks: [] }).join()).toMatch(/Nothing leads the eye/);
  });
  it("says when nothing is visible", () => {
    expect(layoutProblems({ items: [], blocks: [] }).join()).toMatch(/Nothing is visible/);
  });
  it("reports items still fading in once, and ignores them in the other rules", () => {
    const report = { items: [hero, text("Late line", 300, SAFE.y + SAFE.h + 200, 300, 40, { opacity: 0.2 })], blocks: [{ id: 1, kind: "panel", x: 110, y: 100, w: 1700, h: 884, opacity: 1 }] };
    const problems = layoutProblems(report);
    expect(problems.join()).toMatch(/not on screen yet.*Late line/);
    expect(problems.join()).not.toMatch(/below the bottom/);
  });
});
describe("cleanChangeRequest", () => {
  it("has no request when none was sent", () => {
    expect(cleanChangeRequest(undefined)).toBeNull();
    expect(cleanChangeRequest(null)).toBeNull();
  });
  it("tidies spaces and control characters", () => {
    expect(cleanChangeRequest("  put the   picture\non the right\u0007 ")).toBe("put the picture on the right");
  });
  it("refuses an empty request, a request that is not text, and one that is too long, in plain words", () => {
    expect(() => cleanChangeRequest("   ")).toThrow(/Write what should change/);
    expect(() => cleanChangeRequest(5)).toThrow(/written as text/);
    expect(() => cleanChangeRequest({})).toThrow(/written as text/);
    expect(() => cleanChangeRequest("x".repeat(MAX_CHANGE_CHARS + 1))).toThrow(/at most|Keep the change to 300/);
  });
  it("accepts one exactly at the limit", () => {
    expect(cleanChangeRequest("y".repeat(MAX_CHANGE_CHARS))).toHaveLength(MAX_CHANGE_CHARS);
  });
});

describe("layoutProblems on a cinema stage", () => {
  const text = (extra) => ({ text: "Gateway", x: 400, y: 500, w: 200, h: 40, font: 28, opacity: 1, block: null, ...extra });
  const node = (id, x, y) => ({ id, kind: "node", x, y, w: 190, h: 200, opacity: 1 });
  const story = { mode: "cinema", items: [text({ text: "From prompt to film", x: 160, y: 120, w: 900, h: 110, font: 96 })], blocks: [node(1, 200, 420), node(2, 700, 420), node(3, 1200, 420), node(4, 1600, 420)] };
  it("accepts nodes spread across the stage with a big headline", () => {
    expect(layoutProblems(story)).toEqual([]);
  });
  it("lets text sit 60 px from the edge, which a page scene may not", () => {
    const near = { ...story, items: [...story.items, text({ text: "Edge", x: 64, y: 980, w: 120, h: 30 })] };
    expect(layoutProblems(near)).toEqual([]);
    expect(layoutProblems({ ...near, mode: "page" }).join(" ")).toMatch(/past the left edge|below the bottom/);
  });
  it("still refuses text past the edge of the stage", () => {
    const off = { ...story, items: [...story.items, text({ text: "Off", x: 1800, y: 500, w: 200 })] };
    expect(layoutProblems(off).join(" ")).toMatch(/past the right edge of the 1872 x 1032 area/);
  });
  it("flags two nodes on top of each other and text over a node it does not belong to", () => {
    const stacked = { ...story, blocks: [node(1, 700, 420), node(2, 720, 430), node(3, 1200, 420), node(4, 1600, 420)] };
    expect(layoutProblems(stacked).join(" ")).toMatch(/node .* overlaps a node/);
    const over = { ...story, items: [...story.items, text({ text: "Lost", x: 720, y: 450, w: 100, h: 30 })] };
    expect(layoutProblems(over).join(" ")).toMatch(/sits on a node/);
  });
  it("allows a caption over a picture", () => {
    const photo = { mode: "cinema", items: [text({ text: "A caption", x: 700, y: 800, w: 400, h: 40, font: 72 })], blocks: [{ id: 1, kind: "picture", x: 200, y: 150, w: 1500, h: 800, opacity: 1 }] };
    expect(layoutProblems(photo)).toEqual([]);
  });
  it("flags a scene bunched in one corner and one with no hero", () => {
    const bunched = { mode: "cinema", items: [text({ text: "Title", x: 100, y: 100, w: 300, h: 100, font: 96 }), text({ text: "Small line", x: 120, y: 230, w: 200, h: 40 })], blocks: [] };
    expect(layoutProblems(bunched).join(" ")).toMatch(/bunched/);
    const plain = { mode: "cinema", items: [text({ x: 300, y: 300 }), text({ text: "Other", x: 1500, y: 800 })], blocks: [] };
    expect(layoutProblems(plain).join(" ")).toMatch(/Nothing leads the eye/);
  });
});
describe("codeProblems: code between a > and a < is not text", () => {
  it("does not take a comparison for a figure", () => {
    const code = `import React from "react";\nimport { Stage, Words } from "../../../src/kit";\nexport const Scene = ({ data }: any) => (<Stage>{t > 2.6 && <Words text={data.title} x={960} y={500} w={900} />}</Stage>);`;
    expect(codeProblems(code, { allowedNumbers: new Set() }).filter((line) => /typed into the text/.test(line))).toEqual([]);
  });
  it("still catches a figure written as text", () => {
    const code = `import React from "react";\nimport { Stage } from "../../../src/kit";\nexport const Scene = () => (<Stage><b>96.75%</b></Stage>);`;
    expect(codeProblems(code, { allowedNumbers: new Set() }).join(" ")).toMatch(/96\.75/);
  });
});
describe("codeProblems: the numbers of a drawing are geometry, not figures", () => {
  const wrap = (body) => `import React from "react";\nimport { Stage } from "../../../src/kit";\nexport const Scene = () => (<Stage>${body}</Stage>);`;
  it("lets path data, a view box and points through", () => {
    const body = `<svg viewBox="0 0 16 16"><path d="M16 4 L12 20" /><polyline points="10,16 20,48" /></svg>`;
    expect(codeProblems(wrap(body), { allowedNumbers: new Set() }).filter((line) => /typed into the text/.test(line))).toEqual([]);
  });
  it("still catches a figure typed as a label", () => {
    expect(codeProblems(wrap(`<svg><text>Saved 16 hours</text></svg>`), { allowedNumbers: new Set() }).join(" ")).toMatch(/16/);
  });
});
describe("layoutProblems on a cinema stage: the hint about where text aligns", () => {
  it("is added to a message about text past the edge, and only there", () => {
    const off = { mode: "cinema", items: [{ text: "Lost", x: -400, y: 500, w: 300, h: 60, font: 80, opacity: 1, block: null }], blocks: [] };
    expect(layoutProblems(off).join(" ")).toMatch(/where the text ALIGNS/);
    expect(layoutProblems({ ...off, mode: "page" }).join(" ")).not.toMatch(/ALIGNS/);
  });
});