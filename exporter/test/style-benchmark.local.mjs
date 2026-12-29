// The visual style benchmark, LOCAL only. The SAME scenes (a title, a statement, a diagram, a result with a picture, figures, a designed scene
// written with the kit, and an end card) are drawn by Remotion once per style, with the same facts, duration and output size. It saves
// the frame of each scene as a PNG, a contact sheet per scene type (the six styles side by side), and one 8 second video of the designed
// scene per style, then measures how different the six renders are from each other.
//
//   node exporter/test/style-benchmark.local.mjs [outDir] [--video] [--frames]   (outDir defaults to resources/benchmark, which is git-ignored)
//
// With --frames it also draws the designed scene at 0, 15, 35, 50, 65, 80 and 100 percent of its length in every style (the GOOD set) and
// four deliberately faulty versions of it (text running off the frame, tiny text, two texts on top of each other, an almost empty frame) in
// two styles (the FAULTY set), and writes frames/manifest.json. worker/scripts/compare-critics.mjs gives these real renders to the visual
// critics and counts what each finds and what it wrongly reports.
//
// Nothing here calls a model: the designed scene is written by hand with the same kit a model writes with, so the test measures the
// STYLES, not a model's luck.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { PNG } from "pngjs";
import { encodeCode } from "../../shared/code-text.js";
import { STYLE_IDS, STYLES } from "../../shared/styles.js";
import { storyboardToScenes } from "../../shared/storyboard.js";
import { proposalToDiagram } from "../../frontend/src/lib/proposal.js";
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..");
const requireRoot = createRequire(join(root, "package.json"));
const { bundle } = requireRoot("@remotion/bundler");
const { renderMedia, renderStill, selectComposition } = requireRoot("@remotion/renderer");
const { build, transform } = requireRoot("esbuild");
const args = process.argv.slice(2);
const withVideo = args.includes("--video");
const withFrames = args.includes("--frames");
const withCinema = args.includes("--cinema");
const out = resolve(args.find((a) => !a.startsWith("--")) ?? join(root, "resources", "benchmark"));
mkdirSync(out, { recursive: true });
let passed = 0;
let failed = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : `  (${String(detail).slice(0, 300)})`}`);
  if (ok) passed += 1;
  else failed += 1;
};
await build({ entryPoints: [join(root, "video", "src", "node.ts")], bundle: true, platform: "node", format: "esm", external: ["@code-hike/lighter"], outfile: join(root, "exporter", "src", "video-node.mjs"), logLevel: "silent" });
const video = await import(pathToFileURL(join(root, "exporter", "src", "video-node.mjs")).href);
const serveUrl = await bundle({ entryPoint: join(root, "video", "src", "entry.ts"), publicDir: join(root, "video", "public") });
// ---- the content, the same for every style --------------------------------------------------------------------------------------------------------
const PICTURE = "9a1f0d6e-0000-4000-8000-0000000000bb";
const png = new PNG({ width: 300, height: 360 });
for (let y = 0; y < 360; y += 1) for (let x = 0; x < 300; x += 1) {
  const d = Math.hypot(x - 150, y - 170) / 170;
  const v = Math.max(0, Math.round(215 * (1 - d)));
  const i = (y * 300 + x) * 4;
  [png.data[i], png.data[i + 1], png.data[i + 2], png.data[i + 3]] = [v, v, v, 255];
}
const pictureUrl = `data:image/png;base64,${PNG.sync.write(png).toString("base64")}`;
const diagram = proposalToDiagram({
  name: "How a repository becomes a video",
  nodes: ["Repository", "Import worker", "Code analysis", "Scene planner", "Video renderer"].map((label, i) => ({ id: `n${i}`, label, references: i === 1 ? [{ path: "worker/src/import-repo.js", start_line: 1, end_line: 20 }] : [] })),
  edges: [[0, 1], [1, 2], [2, 3], [3, 4]].map(([a, b]) => ({ from: `n${a}`, to: `n${b}` })),
});
const DIAGRAM_ID = "9a1f0d6e-0000-4000-8000-0000000000cc";
const storyboardScenes = [
  { layout: "title", seconds: 3, lines: ["How SNOW reads a repository", "A public repo in, a narrated video out"] },
  { layout: "statement", seconds: 5, lines: ["Every figure on screen was read in the files", "Pictures are looked at before they are used", "Nothing is invented"] },
  { layout: "diagram", seconds: 6, lines: ["The path from a repository to a video"], diagram: { name: "Path", nodes: [], edges: [] } },
  { layout: "result", seconds: 6, lines: ["One scan, one answer", "Calibrated on a held-out set"], picture: { path: "data/glioma.png" }, result: { heading: "Glioma", badge: "Confident", note: "Prediction set: glioma only.", rows: [{ label: "Calibrated confidence", value: 99.08, text: "99.08%" }] } },
  { layout: "stats", seconds: 5, lines: ["Measured on the test set"], stats: [{ value: "96.75%", label: "Brain MRI accuracy" }, { value: "82.00%", label: "Chest X-ray accuracy" }, { value: "0.9538", label: "Novelty AUROC" }] },
];
// A designed scene, written as a model would write it: the kit's pieces, laid out with Split and Stack, every figure read from `data`.
const SCENE_TSX = `import React from "react";
import { Screen, Split, Stack, Heading, Tag, Chip, Panel, Picture, BigNumber, Bars } from "../../../src/kit";
export function Scene({ data, images }: { data: any; images: Record<string, { url: string; aspect: number }> }) {
  const picture = images.picture;
  return (
    <Screen kicker="Result">
      <Split weights={[1.05, 1]} align="stretch">
        <Stack justify="center" space={30}>
          <Tag at={0}>{data.tag}</Tag>
          <Heading size="display" at={0.2}>{data.title}</Heading>
          <BigNumber value={data.value} decimals={2} suffix="%" at={0.8} over={1.6} size={170} />
          <Chip>{data.note}</Chip>
        </Stack>
        <Stack justify="center" space={28}>
          {picture ? <Picture src={picture.url} aspect={picture.aspect} height={520} at={0.5} tag={data.caption} /> : null}
          <Panel title="Per class" at={1.6}>
            <Bars rows={data.rows} at={1.9} gap={0.3} />
          </Panel>
        </Stack>
      </Split>
    </Screen>
  );
}
`;
const { code: sceneJs } = await transform(SCENE_TSX, { loader: "tsx", format: "cjs", jsx: "automatic", target: "es2022", logLevel: "silent" });
const FACTS = { tag: "Brain MRI", title: "Glioma, confidently", value: 99.08, note: "Prediction set: glioma only", caption: "Sample scan", rows: [{ label: "Glioma", value: 99.08, text: "99.08%" }, { label: "Meningioma", value: 0.61, text: "0.61%" }, { label: "No tumour", value: 0.31, text: "0.31%" }] };
const designedOf = async (tsx, facts = FACTS) => {
  const { code } = await transform(tsx, { loader: "tsx", format: "cjs", jsx: "automatic", target: "es2022", logLevel: "silent" });
  return { key: "scene-6", title: "A designed scene", notes: "", recording: null, diagram_id: null, highlights: [], duration_ms: 8000, layers: [{ key: "t1", kind: "text", text: "SIMPLE VERSION", size: "large", style: "plain", x: 1000, y: 3000, w: 8000 }], composition: { source: encodeCode(tsx), js: encodeCode(code), facts, pictures: { picture: { asset: PICTURE, aspect: 300 / 360 } } } };
};
const designedScene = await designedOf(SCENE_TSX);
const endScene = storyboardScenes.length;
function contentFor(styleId, designed = designedScene) {
  const style = STYLES[styleId];
  const scenes = storyboardToScenes({ look: style.defaultLook, style: { id: styleId }, scenes: [...storyboardScenes, { layout: "end", seconds: 3, lines: ["SNOW", "Repositories become videos"] }] }, [null, null, DIAGRAM_ID, null, null, null], { "data/glioma.png": PICTURE });
  // the designed scene sits before the end card
  scenes.splice(endScene, 0, designed);
  return { tour: { schema: 2, scenes, style: { id: styleId }, fx: {}, caption_style: "plain" }, diagrams: { [DIAGRAM_ID]: { content: diagram.content } }, transcripts: {}, recordings: { [PICTURE]: { kind: "image", mime: "image/png", duration_ms: 0 } } };
}
const urls = { voice: {}, pictures: { [PICTURE]: pictureUrl } };
function inputFor(styleId, only = null, designed = designedScene) {
  const content = contentFor(styleId, designed);
  if (only !== null) content.tour.scenes = [content.tour.scenes[only]];
  // A designed scene gets its pictures as data addresses, the way the exporter inlines them (exporter/src/designed-pictures.mjs).
  const raw = video.publishedToInput({ title: "How SNOW reads a repository", content }, urls, { designed: true });
  raw.designedPictures = { [PICTURE]: pictureUrl };
  return video.resolveVideo(raw, { fps: 30 });
}
// ---- stills ------------------------------------------------------------------------------------------------------------------------------------------------
const NAMES = ["title", "statement", "diagram", "result", "stats", "designed", "end"];
const tiles = {};
const frameOf = (input, index) => {
  let at = 0;
  for (let i = 0; i < index; i += 1) at += Math.round((input.scenes[i].durationMs / 1000) * 30);
  return at + Math.round((input.scenes[index].durationMs / 1000) * 30 * 0.8);
};
async function still(input, frame, file) {
  const logs = [];
  const common = { serveUrl, inputProps: { video: input }, logLevel: "error", onBrowserLog: (log) => logs.push(`${log.type}: ${String(log.text).slice(0, 160)}`), timeoutInMilliseconds: 120000 };
  const composition = await selectComposition({ ...common, id: "TourVideo" });
  await renderStill({ ...common, composition, frame, output: file, imageFormat: "png" });
  return { image: PNG.sync.read(readFileSync(file)), logs };
}
const errorsSeen = [];
for (const id of STYLE_IDS) {
  mkdirSync(join(out, id), { recursive: true });
  const input = inputFor(id);
  for (let i = 0; i < NAMES.length; i += 1) {
    const file = join(out, id, `${String(i + 1).padStart(2, "0")}-${NAMES[i]}.png`);
    const { image, logs } = await still(input, frameOf(input, i), file);
    (tiles[NAMES[i]] ??= {})[id] = image;
    errorsSeen.push(...logs.filter((line) => line.startsWith("error")));
  }
  console.log(`rendered the stills of ${id}`);
}
check("No browser errors while drawing the six styles", errorsSeen.length === 0, errorsSeen.slice(0, 2).join(" | "));
// ---- contact sheets: the six styles side by side ----------------------------------------------------------------------------------------------------
function downscale(image, factor) {
  const w = Math.floor(image.width / factor);
  const h = Math.floor(image.height / factor);
  const small = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    const sum = [0, 0, 0];
    for (let dy = 0; dy < factor; dy += 1) for (let dx = 0; dx < factor; dx += 1) {
      const i = ((y * factor + dy) * image.width + x * factor + dx) * 4;
      sum[0] += image.data[i]; sum[1] += image.data[i + 1]; sum[2] += image.data[i + 2];
    }
    const o = (y * w + x) * 4;
    small.data[o] = sum[0] / factor ** 2; small.data[o + 1] = sum[1] / factor ** 2; small.data[o + 2] = sum[2] / factor ** 2; small.data[o + 3] = 255;
  }
  return small;
}
for (const name of NAMES) {
  const small = STYLE_IDS.map((id) => downscale(tiles[name][id], 3));
  const [tw, th] = [small[0].width, small[0].height];
  const sheet = new PNG({ width: tw * 3 + 20, height: th * 2 + 10, colorType: 6 });
  sheet.data.fill(60);
  small.forEach((tile, k) => {
    const ox = (k % 3) * (tw + 10);
    const oy = Math.floor(k / 3) * (th + 10);
    for (let y = 0; y < th; y += 1) for (let x = 0; x < tw; x += 1) {
      const from = (y * tw + x) * 4;
      const to = ((oy + y) * sheet.width + ox + x) * 4;
      sheet.data[to] = tile.data[from]; sheet.data[to + 1] = tile.data[from + 1]; sheet.data[to + 2] = tile.data[from + 2]; sheet.data[to + 3] = 255;
    }
  });
  writeFileSync(join(out, `sheet-${name}.png`), PNG.sync.write(sheet));
}
// ---- how different are the six, measured ------------------------------------------------------------------------------------------------------------
const meanDiff = (a, b) => {
  const [sa, sb] = [downscale(a, 8), downscale(b, 8)];
  let sum = 0;
  for (let i = 0; i < sa.data.length; i += 4) sum += Math.abs(sa.data[i] - sb.data[i]) + Math.abs(sa.data[i + 1] - sb.data[i + 1]) + Math.abs(sa.data[i + 2] - sb.data[i + 2]);
  return sum / (sa.data.length / 4) / 3;
};
const report = { frames: {}, pairs: [] };
for (const name of NAMES) {
  const diffs = [];
  for (let a = 0; a < STYLE_IDS.length; a += 1) for (let b = a + 1; b < STYLE_IDS.length; b += 1) {
    const d = meanDiff(tiles[name][STYLE_IDS[a]], tiles[name][STYLE_IDS[b]]);
    diffs.push(d);
    report.pairs.push({ scene: name, a: STYLE_IDS[a], b: STYLE_IDS[b], difference: Math.round(d * 10) / 10 });
  }
  report.frames[name] = { min: Math.round(Math.min(...diffs) * 10) / 10, mean: Math.round((diffs.reduce((s, d) => s + d, 0) / diffs.length) * 10) / 10 };
  check(`Six styles of the ${name} scene are visibly different: every pair differs by at least 8 grey levels on average`, Math.min(...diffs) >= 8, `closest pair ${Math.min(...diffs).toFixed(1)}`);
}
writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2));
// ---- one 8 second video of the designed scene per style ---------------------------------------------------------------------------------------
if (withVideo) {
  for (const id of STYLE_IDS) {
    const input = inputFor(id, 5);
    const common = { serveUrl, inputProps: { video: input }, logLevel: "error", timeoutInMilliseconds: 180000 };
    const composition = await selectComposition({ ...common, id: "TourVideo" });
    const started = Date.now();
    await renderMedia({ ...common, composition, codec: "h264", outputLocation: join(out, `${id}-designed-8s.mp4`), scale: 0.5, concurrency: 1 });
    console.log(`rendered ${id}-designed-8s.mp4 in ${((Date.now() - started) / 1000).toFixed(0)} s`);
  }
}
// ---- frames across the length of one scene, for the visual critics ---------------------------------------------------------------------------------
const FRACTIONS = [0, 0.15, 0.35, 0.5, 0.65, 0.8, 1];
const FAULTS = {
  overflow: { tsx: `import React from "react";\nimport { Screen, Stack, Heading, Tag } from "../../../src/kit";\nexport function Scene({ data }: { data: any; images: any }) {\n  return (<Screen kicker="Result"><Stack justify="center" space={30}><Tag at={0}>{data.tag}</Tag><Heading size="display" at={0.2} style={{ fontSize: 330, whiteSpace: "nowrap" }}>{data.title}</Heading><Heading size="title" at={0.6} style={{ whiteSpace: "nowrap", fontSize: 140 }}>{data.note}</Heading></Stack></Screen>);\n}\n` },
  small_text: { tsx: `import React from "react";\nimport { Screen, Stack, Heading, Tag } from "../../../src/kit";\nexport function Scene({ data }: { data: any; images: any }) {\n  return (<Screen kicker="Result"><Stack justify="center" space={30}><Tag at={0} style={{ fontSize: 11 }}>{data.tag}</Tag><Heading size="label" at={0.2} style={{ fontSize: 13 }}>{data.title}</Heading><Heading size="label" at={0.6} style={{ fontSize: 12 }}>{data.note}</Heading></Stack></Screen>);\n}\n` },
  overlap: { tsx: `import React from "react";\nimport { Screen, Heading, Tag } from "../../../src/kit";\nexport function Scene({ data }: { data: any; images: any }) {\n  return (<Screen kicker="Result"><Tag at={0} style={{ position: "absolute", left: 160, top: 300 }}>{data.tag}</Tag><Heading size="display" at={0.2} style={{ position: "absolute", left: 160, top: 320 }}>{data.title}</Heading><Heading size="display" at={0.4} style={{ position: "absolute", left: 200, top: 360 }}>{data.note}</Heading></Screen>);\n}\n` },
  empty: { tsx: `import React from "react";\nimport { Screen, Tag } from "../../../src/kit";\nexport function Scene({ data }: { data: any; images: any }) {\n  return (<Screen kicker="Result"><Tag at={0}>{data.tag}</Tag></Screen>);\n}\n` },
};
if (withFrames) {
  const manifest = [];
  const total = Math.round(8 * 30);
  const frameFor = (fraction) => Math.min(total - 1, Math.round(total * fraction));
  const draw = async (group, name, styleId, designed) => {
    const input = inputFor(styleId, 5, designed);
    const dir = join(out, "frames", group, name);
    mkdirSync(dir, { recursive: true });
    const files = [];
    for (const fraction of FRACTIONS) {
      const file = join(dir, `p${String(Math.round(fraction * 100)).padStart(3, "0")}.png`);
      await still(input, frameFor(fraction), file);
      files.push(file);
    }
    manifest.push({ group, name, style: styleId, fault: group === "faulty" ? name.split("-")[0] : null, files });
    console.log(`frames: ${group}/${name}`);
  };
  for (const id of STYLE_IDS) await draw("good", id, id, designedScene);
  for (const [fault, { tsx }] of Object.entries(FAULTS)) {
    const designed = await designedOf(tsx);
    for (const id of ["cinematic", "swiss"]) await draw("faulty", `${fault}-${id}`, id, designed);
  }
  writeFileSync(join(out, "frames", "manifest.json"), JSON.stringify(manifest, null, 2));
  check("Frames of every good and faulty set were drawn", manifest.length === STYLE_IDS.length + Object.keys(FAULTS).length * 2 && manifest.every((set) => set.files.length === FRACTIONS.length));
}
// ---- CINEMA scenes: the same kit, used with position, camera and motion, written by hand to show what the pieces can do ----------------------
if (withCinema) {
  const CINEMA = {
    flow: { facts: { title: "A request, step by step", steps: ["Browser", "Gateway", "Worker", "Database"], note: "Every hop is a few milliseconds" }, tsx: `import React from "react";
import { Stage, Layer, Glow, Particles, Node, Link, Flow, Words, Label, Pulse, cell } from "../../../src/kit";
export function Scene({ data }: { data: any; images: any }) {
  const a = cell(1, 3.6), b = cell(4, 2.2), c = cell(7, 3.6), d = cell(10, 2.2);
  return (
    <Stage camera={{ from: { zoom: 1 }, to: { zoom: 1.08, x: 40, y: -12 }, over: 5 }}>
      <Layer depth={0.25}><Glow x={900} y={620} r={700} /><Particles count={46} seed={3} /></Layer>
      <Words text={data.title} x={150} y={150} w={1500} size={104} at={0.2} align="left" />
      <Link from={a} to={b} at={1.0} bend={-0.18} />
      <Link from={b} to={c} at={1.5} bend={0.18} />
      <Link from={c} to={d} at={2.0} bend={-0.18} />
      <Flow from={a} to={b} at={2.0} bend={-0.18} />
      <Flow from={b} to={c} at={2.5} bend={0.18} tone="alt" />
      <Flow from={c} to={d} at={3.0} bend={-0.18} />
      <Pulse x={a[0]} y={a[1]} at={0.8} />
      <Node x={a[0]} y={a[1]} label={data.steps[0]} icon="user" at={0.6} />
      <Node x={b[0]} y={b[1]} label={data.steps[1]} icon="shield" at={1.2} tone="alt" />
      <Node x={c[0]} y={c[1]} label={data.steps[2]} icon="gear" at={1.7} />
      <Node x={d[0]} y={d[1]} label={data.steps[3]} icon="database" at={2.2} tone="good" />
      <Label text={data.note} x={160} y={915} at={3.2} tone="muted" size={28} w={1200} align="left" />
    </Stage>
  );
}
` },
    metric: { facts: { title: "It gets it right", value: 96.75, text: "96.75%", label: "Brain MRI accuracy", trend: [22, 31, 44, 51, 63, 72, 80, 88, 94, 97], caption: "Accuracy across training rounds" }, tsx: `import React from "react";
import { Stage, Layer, Glow, Particles, Gauge, LineChart, Words, Label, Orbit, Shape } from "../../../src/kit";
export function Scene({ data }: { data: any; images: any }) {
  return (
    <Stage camera={{ from: { zoom: 1.06, x: -50 }, to: { zoom: 1, x: 0 }, over: 4.5 }}>
      <Layer depth={0.3}><Glow x={560} y={560} r={600} /><Particles count={34} seed={9} tone="alt" /></Layer>
      <Shape kind="ring" x={1560} y={190} size={260} tone="alt" spin={12} at={0.4} />
      <Words text={data.title} x={150} y={150} w={1400} size={112} at={0.2} align="left" />
      <Orbit x={560} y={600} r={330} count={3} />
      <Gauge x={560} y={600} value={data.value} text={data.text} label={data.label} size={420} at={0.8} />
      <LineChart points={data.trend} x={1410} y={610} w={760} h={380} at={1.4} over={2.2} tone="good" />
      <Label text={data.caption} x={1410} y={845} at={2.2} size={26} w={760} />
    </Stage>
  );
}
` },
    window: { facts: { title: "Then the code runs", file: "worker/import.js", line1: "const repo = await clone(url);", line2: "const files = await analyse(repo);", line3: "await storeSymbols(files);", nodes: ["Clone", "Analyse", "Store"] }, tsx: `import React from "react";
import { Stage, Layer, Glow, Particles, Device, Typed, Node, Link, Words, cell } from "../../../src/kit";
export function Scene({ data }: { data: any; images: any }) {
  const a = cell(8.4, 1.6), b = cell(10.6, 3), c = cell(8.4, 4.4);
  return (
    <Stage camera={{ from: { zoom: 1, x: 60 }, to: { zoom: 1.05, x: 0, y: 10 }, over: 5 }}>
      <Layer depth={0.3}><Glow x={500} y={600} r={620} tone="alt" /><Particles count={30} seed={5} /></Layer>
      <Words text={data.title} x={150} y={150} w={1500} size={104} at={0.2} align="left" />
      <Device x={600} y={565} w={900} h={470} title={data.file} at={0.6}>
        <Typed text={data.line1} y={36} at={1.4} />
        <Typed text={data.line2} y={96} at={2.4} />
        <Typed text={data.line3} y={156} at={3.4} tone="accent" />
      </Device>
      <Link from={a} to={b} at={2.0} bend={0.15} />
      <Link from={b} to={c} at={2.6} bend={0.15} />
      <Node x={a[0]} y={a[1]} label={data.nodes[0]} icon="branch" at={1.6} size={130} />
      <Node x={b[0]} y={b[1]} label={data.nodes[1]} icon="search" at={2.2} size={130} tone="alt" />
      <Node x={c[0]} y={c[1]} label={data.nodes[2]} icon="database" at={2.8} size={130} tone="good" />
    </Stage>
  );
}
` },
  };
  const spots = [0.1, 0.3, 0.5, 0.7, 0.9, 0.97];
  for (const [name, { facts, tsx }] of Object.entries(CINEMA)) {
    const designed = await designedOf(tsx, facts);
    for (const id of ["cinematic", "editorial", "playful"]) {
      const input = inputFor(id, 5, designed);
      const dir = join(out, "cinema", name, id);
      mkdirSync(dir, { recursive: true });
      const total = 240;
      for (const spot of spots) await still(input, Math.min(total - 1, Math.round(total * spot)), join(dir, `p${String(Math.round(spot * 100)).padStart(3, "0")}.png`));
      console.log(`cinema: ${name}/${id}`);
    }
  }
}
console.log(`\n${passed} passed, ${failed} failed. Frames, contact sheets and report.json are in ${out}`);
process.exit(failed ? 1 : 0);
