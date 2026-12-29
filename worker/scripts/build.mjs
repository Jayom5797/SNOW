// Builds the Lambda package into worker/dist: one bundled file, the tree-sitter runtime,
// and every grammar (parser .wasm plus its tags query .scm) under dist/grammars.
// Run from anywhere: node worker/scripts/build.mjs
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { GRAMMAR_SOURCES, buildTagsQuery } from "../src/grammar-sources.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const require = createRequire(join(root, "package.json"));

rmSync(dist, { recursive: true, force: true });
mkdirSync(join(dist, "grammars"), { recursive: true });

await build({
  entryPoints: [join(root, "src/lambda.js")],
  outfile: join(dist, "lambda.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  mainFields: ["module", "main"],
  // The Lambda runtime already contains the S3 client.
  external: ["@aws-sdk/client-s3"],
  banner: { js: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);" },
  legalComments: "none",
  logLevel: "warning",
});

// The design kit's description, which the scene designer shows the model (src/write-scene-code.js reads it from the package root).
copyFileSync(join(root, "..", "video", "src", "kit", "API.md"), join(dist, "kit-api.md"));
// The direction skills (resources/ is not in git; a machine without them builds a package with none, and the director then chooses without skills).
const resources = join(root, "..", "resources");
for (const [from, to] of [[join(resources, "SNOW-Skills", "SNOW"), "snow-skills"], [join(resources, "Snow-Styles", "Snow"), "snow-styles"]]) {
  if (existsSync(from)) cpSync(from, join(dist, "skills", to), { recursive: true, filter: (path) => !/\.(md|mjs)$/.test(path) || /SKILL\.md$/.test(path) });
}
copyFileSync(require.resolve("web-tree-sitter/web-tree-sitter.wasm"), join(dist, "web-tree-sitter.wasm"));
for (const [key, source] of Object.entries(GRAMMAR_SOURCES)) {
  copyFileSync(require.resolve(source.wasm), join(dist, "grammars", `${key}.wasm`));
  const query = buildTagsQuery(key, (path) => readFileSync(require.resolve(path), "utf8"));
  if (query) writeFileSync(join(dist, "grammars", `${key}.scm`), query);
}
console.log(`Built worker/dist with ${Object.keys(GRAMMAR_SOURCES).length} grammars`);
