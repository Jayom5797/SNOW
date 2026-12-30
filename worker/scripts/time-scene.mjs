// Times the drawing of 30 frames of scene files, to find what makes a film slow to export. Not part of the product.
import { readFileSync, existsSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const requireRoot = createRequire(join(root, "package.json"));
const { bundle } = requireRoot("@remotion/bundler");
const { renderMedia, selectComposition } = requireRoot("@remotion/renderer");
const { compileScene } = await import(pathToFileURL(resolve(root, "exporter", "src", "check-scene.mjs")).href);
const serveUrl = await bundle({ entryPoint: join(root, "video", "src", "entry.ts"), publicDir: join(root, "video", "public") });
for (const file of process.argv.slice(2)) {
  let code = readFileSync(resolve(file), "utf8");
  const variants = [["as is", code]];
  if (process.env.VARIANTS) {
    variants.push(["no Material", code.replace(/<Material[^>]*>/g, "<>").replace(/<\/Material>/g, "</>")]);
    variants.push(["no Backdrop", code.replace(/<Backdrop[^>]*\/>/g, "")]);
  }
  for (const [name, text] of variants) {
    const compiled = await compileScene(text);
    if (!compiled.js) { console.log(file, name, "does not compile"); continue; }
    const data = JSON.parse(process.env.FACTS ?? "{}");
    const inputProps = { js: compiled.js, images: {}, data, frames: 300, index: 1, count: 1, allow: [] };
    const composition = await selectComposition({ serveUrl, id: "SceneCode", inputProps, logLevel: "error" });
    const started = Date.now();
    await renderMedia({ composition, serveUrl, inputProps, codec: "h264", outputLocation: join(root, "video", "spike", "runs", "time.mp4"), frameRange: [60, 89], logLevel: "error", chromiumOptions: { gl: "swangle" } });
    console.log(`${file} [${name}]: ${((Date.now() - started) / 30).toFixed(0)} ms per frame`);
  }
}