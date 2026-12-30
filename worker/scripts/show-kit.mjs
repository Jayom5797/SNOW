// Draws stills of a scene file, so a developer can LOOK at the design kit (props, backdrops, materials) without a model. Not part of the product.
//
//   node worker/scripts/show-kit.mjs <scene.tsx> [out dir] [seconds] [percent,percent,...] [facts.json]
//
// Compiles the file with the same compiler the checker uses (no reading rules), draws it in the SceneCode composition and writes p<NN>.png.
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..");
const [file, outArg, secondsArg, percentArg, factsArg] = process.argv.slice(2);
if (!file) {
  console.error("usage: node worker/scripts/show-kit.mjs <scene.tsx> [out dir] [seconds] [percent,...] [facts.json]");
  process.exit(2);
}
const requireRoot = createRequire(join(root, "package.json"));
const { bundle } = requireRoot("@remotion/bundler");
const { renderStill, selectComposition } = requireRoot("@remotion/renderer");
const { compileScene } = await import(pathToFileURL(resolve(root, "exporter", "src", "check-scene.mjs")).href);
const code = readFileSync(resolve(file), "utf8");
const compiled = await compileScene(code);
if (!compiled.js) {
  console.error(compiled.problems.join("\n"));
  process.exit(1);
}
const seconds = Number(secondsArg ?? 8);
const frames = Math.round(seconds * 30);
const percents = (percentArg ?? "15,50,85").split(",").map(Number);
const out = resolve(outArg ?? join(root, "video", "spike", "runs", "show-kit"));
mkdirSync(out, { recursive: true });
const data = factsArg ? JSON.parse(readFileSync(resolve(factsArg), "utf8")) : {};
const serveUrl = await bundle({ entryPoint: join(root, "video", "src", "entry.ts"), publicDir: join(root, "video", "public") });
const inputProps = { js: compiled.js, images: {}, data, frames, index: 1, count: 1, allow: [] };
const common = { serveUrl, inputProps, logLevel: "error", timeoutInMilliseconds: 90000 };
const composition = await selectComposition({ ...common, id: "SceneCode" });
for (const p of percents) {
  const output = join(out, `p${String(p).padStart(3, "0")}.png`);
  await renderStill({ ...common, composition, frame: Math.min(frames - 1, Math.round((frames * p) / 100)), output, imageFormat: "png" });
  console.log(output);
}
