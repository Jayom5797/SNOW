// Try-out of the scene code writer on REAL Bedrock with the REAL checker, on a developer's computer (task 50c). Not part of the product.
//
//   AWS_PROFILE=snow node worker/scripts/try-scene-code.mjs [model-id]        (default us.moonshotai.kimi-k3.1)
//
// The facts are the NeuraSight result scene of the spike (video/spike/data.json). Kimi writes the file, the checker (exporter/src/check-scene.mjs,
// the same code the checker Lambda runs) reads, compiles, draws and measures it, and its problems go back to the model. The files and the
// last frame land in video/spike/runs/try-scene-code/.
//
// CREDIT GUARD: only models that are not sold through the AWS Marketplace, so the account's promotional credits cover them. Never Claude.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import { writeSceneCode } from "../src/agent/scene-code.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..");
const modelId = process.argv[2] ?? "us.moonshotai.kimi-k3.1";
const SAFE = /^(?:(?:us|global|eu|apac)\.)?(?:amazon|qwen|mistral|zai|deepseek|moonshotai|moonshot|minimax|nvidia|google|meta)\./;
if (/anthropic|claude|ai21|cohere|stability|writer|luma|twelvelabs/i.test(modelId) || !SAFE.test(modelId)) {
  console.error(`REFUSED ${modelId}: not on the no-Marketplace list, so AWS credits might not cover it.`);
  process.exit(2);
}
const requireRoot = createRequire(join(root, "package.json"));
const { bundle } = requireRoot("@remotion/bundler");
const { checkScene } = await import(pathToFileURL(resolve(root, "exporter", "src", "check-scene.mjs")).href);

const facts = JSON.parse(readFileSync(join(root, "video", "spike", "data.json"), "utf8"));
const kitApi = readFileSync(join(root, "video", "src", "kit", "API.md"), "utf8");
const outDir = join(root, "video", "spike", "runs", "try-scene-code");
mkdirSync(outDir, { recursive: true });
const serveUrl = await bundle({ entryPoint: join(root, "video", "src", "entry.ts"), publicDir: join(root, "video", "public") });
const client = new BedrockRuntimeClient({ region: "us-east-1" });
const converse = (request) => client.send(new ConverseCommand(request), { abortSignal: AbortSignal.timeout(300000) });
const picturePath = "data/samples/brainMRI/glioma_sample.jpg";
const images = { [picturePath]: { aspect: 354 / 442 } };
const stillPath = join(outDir, "last.jpg");
const check = async ({ code, facts: f, images: i, frames, keep }) => {
  const result = await checkScene({ code, facts: f, images: Object.fromEntries(Object.entries(i).map(([path, item]) => [path, { file: "check-picture.png", aspect: item.aspect }])), keep, frames, serveUrl, keepStill: stillPath });
  console.log(`  checked: ${result.ok ? "OK" : `${result.stage}: ${result.problems.length} problem(s)`}`);
  for (const problem of result.problems.slice(0, 4)) console.log(`    - ${problem.slice(0, 220)}`);
  return result;
};
const started = Date.now();
const result = await writeSceneCode({
  converse,
  check,
  modelId,
  kitApi,
  purpose: "Show one sample scan answered by NeuraSight's brain MRI module: the picture itself, what the module predicted and how sure it is, and how its four CNNs and the stacking ensemble compare. The viewer is a developer or recruiter meeting the project for the first time. Make it feel designed for this content.",
  facts: { ...facts, image_path: picturePath },
  images,
  seconds: 10,
  index: 3,
  count: 8,
  sampling: /kimi/.test(modelId) ? {} : { temperature: 0.2 },
});
if (result.code) writeFileSync(join(outDir, "Scene.tsx"), result.code);
if (result.js) writeFileSync(join(outDir, "scene.js"), result.js);
writeFileSync(join(outDir, "result.json"), JSON.stringify({ ...result, code: undefined, js: undefined, seconds: Math.round((Date.now() - started) / 1000) }, null, 2));
console.log(`\n${result.ok ? "OK" : "FAILED"} after ${result.attempts} attempt(s), ${Math.round((Date.now() - started) / 1000)} s, ${result.inputTokens} in / ${result.outputTokens} out tokens.`);
if (!result.ok) console.log("Last problems:", result.problems);
console.log(`Files: ${outDir}`);
process.exit(result.ok ? 0 : 1);
