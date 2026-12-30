import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BACKDROP_KINDS, MATERIAL_KINDS, PROP_NAMES } from "./props.js";
import { codeProblems, layoutProblems } from "./scene-code.js";

const tsx = readFileSync(new URL("../video/src/kit/illustration.tsx", import.meta.url), "utf8");
const api = readFileSync(new URL("../video/src/kit/API.md", import.meta.url), "utf8");

describe("the illustration kit", () => {
  it("draws exactly the props it names", () => {
    const body = tsx.slice(tsx.indexOf("const PROPS"), tsx.indexOf("type Enter"));
    const drawn = [...body.matchAll(/^  ([a-z]+): \(/gm)].map((match) => match[1]);
    expect(drawn.sort()).toEqual([...PROP_NAMES].sort());
  });
  it("handles every backdrop and every material it names", () => {
    for (const kind of BACKDROP_KINDS.filter((name) => name !== "dusk")) expect(tsx).toContain(`kind === "${kind}"`);
    for (const kind of MATERIAL_KINDS.filter((name) => name !== "riso")) expect(tsx).toContain(`kind === "${kind}"`);
  });
  it("tells the scene writer about every prop, backdrop and material", () => {
    for (const name of [...PROP_NAMES, ...BACKDROP_KINDS, ...MATERIAL_KINDS]) expect(api).toMatch(new RegExp(`\\b${name}\\b`));
  });
});

describe("names the kit does not know", () => {
  const scene = (body) => `import React from "react";\nimport { Stage, Prop, Backdrop, Material } from "../../../src/kit";\nexport const Scene = () => (<Stage>${body}</Stage>);`;
  it("accepts known names", () => {
    expect(codeProblems(scene('<Backdrop kind="night" /><Material kind="boil"><Prop name="boat" x={900} y={500} /></Material>'))).toEqual([]);
  });
  it("names the list when a prop, a backdrop or a material does not exist", () => {
    const problems = codeProblems(scene('<Backdrop kind="space" /><Material kind="oil"><Prop name="dragon" x={900} y={500} /></Material>'));
    expect(problems.join("\n")).toMatch(/<Prop name="dragon"> does not exist. The props are: sun, moon/);
    expect(problems.join("\n")).toMatch(/<Backdrop kind="space"> does not exist/);
    expect(problems.join("\n")).toMatch(/<Material kind="oil"> does not exist/);
  });
});

describe("the scene checker's container", () => {
  it("copies every file that shared/scene-code.js imports", () => {
    const source = readFileSync(new URL("./scene-code.js", import.meta.url), "utf8");
    const dockerfile = readFileSync(new URL("../exporter/Dockerfile", import.meta.url), "utf8");
    for (const match of source.matchAll(/^import .* from "\.\/([\w-]+\.js)"/gm)) expect(dockerfile).toContain(`COPY shared/${match[1]} /var/shared/${match[1]}`);
  });
});

describe("cell() handed whole to x or y", () => {
  const scene = (body) => `import React from "react";\nimport { Stage, Words, Prop, Node, Link, cell } from "../../../src/kit";\nexport const Scene = () => (<Stage>${body}</Stage>);`;
  it("names the mistake, for a call and for a variable", () => {
    expect(codeProblems(scene('<Words text="Hi" x={cell(5, 1)} y={300} w={900} />')).join()).toMatch(/passes a whole \[x, y\] pair/);
    expect(codeProblems(scene('{(() => { const spot = cell(5, 1); return <Prop name="boat" x={spot} y={400} />; })()}')).join()).toMatch(/passes a whole \[x, y\] pair/);
  });
  it("accepts the right ways to use it", () => {
    const right = '{(() => { const [cx, cy] = cell(5, 1); const a = cell(2, 2); return <><Words text="Hi" x={cx} y={cy} w={900} /><Prop name="boat" x={cell(6, 3)[0]} y={cell(6, 3)[1]} /><Link from={a} to={cell(4, 4)} /></>; })()}';
    expect(codeProblems(scene(right))).toEqual([]);
  });
});

describe("props on a cinema stage", () => {
  const text = (extra) => ({ text: "Wake the old lighthouses", x: 160, y: 100, w: 900, h: 120, font: 96, opacity: 1, block: null, ...extra });
  const prop = (id, x, y, size = 360) => ({ id, kind: "prop", x, y, w: size, h: size, opacity: 1 });
  const around = [prop(2, 200, 500), prop(3, 900, 520), prop(4, 1500, 480)];
  it("accepts props around a headline, and a little bleed at an edge", () => {
    expect(layoutProblems({ mode: "cinema", items: [text()], blocks: [...around, prop(5, 1600, 700, 400)] }).join("|")).toBe("");
  });
  it("names a headline that a prop covers", () => {
    const out = layoutProblems({ mode: "cinema", items: [text()], blocks: [...around, prop(6, 300, 60)] });
    expect(out.join("\n")).toMatch(/headline "Wake the old lighthouses".*is covered by a prop/);
  });
  it("names a prop that is mostly off the picture", () => {
    const out = layoutProblems({ mode: "cinema", items: [text({ y: 700 })], blocks: [...around, prop(7, 800, -260)] });
    expect(out.join("\n")).toMatch(/A prop .* is mostly outside the picture/);
  });
});

describe("a picture looked up by its path", () => {
  it("does not count the digits of a file name as figures", () => {
    const code = 'import React from "react";\nimport { Stage, Frame } from "../../../src/kit";\nexport const Scene = ({ images }) => (<Stage><Frame src={images["docs/shot-0142.png"].url} aspect={1.6} x={900} y={500} h={600} /></Stage>);';
    expect(codeProblems(code)).toEqual([]);
  });
});

describe("SVG path data kept in a variable", () => {
  it("is geometry, not typed figures", () => {
    const code = 'import React from "react";\nimport { Stage, Draw } from "../../../src/kit";\nconst ROUTE = "M40 20 C60 10 140 90 180 43 L200 35 Q16 18 33 14 Z";\nexport const Scene = () => (<Stage><Draw d={ROUTE} /></Stage>);';
    expect(codeProblems(code)).toEqual([]);
  });
  it("still refuses a figure typed into a sentence", () => {
    const code = 'import React from "react";\nimport { Stage, Words } from "../../../src/kit";\nexport const Scene = () => (<Stage><Words text="Up 40 percent" x={900} y={300} w={800} /></Stage>);';
    expect(codeProblems(code).join()).toMatch(/figures are typed/);
  });
});

describe("a Frame's aspect", () => {
  const scene = (aspect) => `import React from "react";\nimport { Stage, Frame } from "../../../src/kit";\nexport const Scene = ({ images }) => (<Stage><Frame src={images["a.png"].url} aspect={${aspect}} x={900} y={500} h={600} /></Stage>);`;
  it("must be the picture's own", () => {
    expect(codeProblems(scene("1.7778"), { imageAspects: [1.7778] })).toEqual([]);
    expect(codeProblems(scene("1.2"), { imageAspects: [1.7778] }).join()).toMatch(/does not match the picture/);
  });
  it("is not checked when no picture is known", () => {
    expect(codeProblems(scene("1.2"))).toEqual([]);
  });
});