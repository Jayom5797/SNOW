// Try-out of the CINEMA scene writer on REAL Bedrock with the REAL checker, on a developer's computer. Not part of the product.
//
//   AWS_PROFILE=snow node worker/scripts/try-cinema.mjs [flow|metric|title|all] [model-id]        (default model us.moonshotai.kimi-k3.1)
//
// The facts are what a director would write from a prompt with no repository (a food delivery app), so the scene has to be made from the idea
// and the numbers it is given, not from code. Kimi writes the file with the cinema kit and the direction skills, the checker reads, compiles,
// draws and measures it, and its problems go back to the model. Files and four frames of each scene land in video/spike/runs/try-cinema/.
// CREDIT GUARD: only models that are not sold through the AWS Marketplace. Never Claude.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import { writeSceneCode } from "../src/agent/scene-code.js";
import { skillsBrief } from "../src/skills.js";
import { styleBrief } from "../../shared/styles.js";
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..");
const which = process.argv[2] ?? "all";
const modelId = process.argv[3] ?? "us.moonshotai.kimi-k3.1";
const SAFE = /^(?:(?:us|global|eu|apac)\.)?(?:amazon|qwen|mistral|zai|deepseek|moonshotai|moonshot|minimax|nvidia|google|meta)\./;
if (/anthropic|claude|ai21|cohere|stability|writer|luma|twelvelabs/i.test(modelId) || !SAFE.test(modelId)) {
  console.error(`REFUSED ${modelId}: not on the no-Marketplace list, so AWS credits might not cover it.`);
  process.exit(2);
}
const requireRoot = createRequire(join(root, "package.json"));
const { bundle } = requireRoot("@remotion/bundler");
const { renderStill, selectComposition } = requireRoot("@remotion/renderer");
const { checkScene } = await import(pathToFileURL(resolve(root, "exporter", "src", "check-scene.mjs")).href);
const kitApi = readFileSync(join(root, "video", "src", "kit", "API.md"), "utf8");
const outRoot = join(root, "video", "spike", "runs", "try-cinema");
const serveUrl = await bundle({ entryPoint: join(root, "video", "src", "entry.ts"), publicDir: join(root, "video", "public") });
const client = new BedrockRuntimeClient({ region: "us-east-1" });
const converse = (request) => client.send(new ConverseCommand(request), { abortSignal: AbortSignal.timeout(300000) });

const SCENES = {
  flow: {
    seconds: 10,
    skills: ["snow-assembly-line-diagram"],
    purpose: "Show how one order travels from a hungry customer to their door. The viewer should SEE the order move through the five stops, one after another.",
    direction: "The idea: five stops along one route, an order token travelling between them, each stop lighting up as the order arrives. End with the doorstep glowing.",
    facts: { title: "From tap to doorstep", stops: ["Customer", "App", "Restaurant", "Courier", "Doorstep"], note: "Average trip: 31 minutes" },
  },
  metric: {
    seconds: 10,
    skills: ["snow-dataviz"],
    purpose: "Show that most orders arrive on time and that it keeps improving. One ring for the headline figure, one line for the trend.",
    direction: "The idea: the ring fills as the number counts up, then the trend line draws itself beside it and ends on a glowing dot.",
    facts: { title: "Almost always on time", value: 92, text: "92%", label: "Orders on time", trend: [61, 66, 70, 74, 79, 83, 87, 92], caption: "On-time share, last 8 months" },
  },
  title: {
    seconds: 8,
    skills: ["snow-text-flash-cuts"],
    purpose: "Open the video. A confident title with a sense of motion and warmth, for a food delivery app called Plateful.",
    direction: "The idea: the brand name lands word by word, rings pulse out from behind it, small shapes drift around it. A calm opening shot.",
    facts: { title: "Plateful", tagline: "Dinner, delivered", sub: "A short tour of how it works" },
  },
};
const names = which === "all" ? Object.keys(SCENES) : [which];
const results = [];
for (const name of names) {
  const spec = SCENES[name];
  if (!spec) throw new Error(`Unknown scene ${name}`);
  const outDir = join(outRoot, name);
  mkdirSync(outDir, { recursive: true });
  const frames = spec.seconds * 30;
  const started = Date.now();
  const check = async ({ code, facts, images, frames: f, keep }) => {
    const result = await checkScene({ code, facts, images: {}, keep, frames: f, serveUrl });
    console.log(`  [${name}] checked: ${result.ok ? "OK" : `${result.stage}: ${result.problems.length} problem(s)`}`);
    for (const problem of result.problems.slice(0, 4)) console.log(`    - ${problem.slice(0, 230)}`);
    return result;
  };
  const result = await writeSceneCode({
    converse,
    check,
    modelId,
    kitApi,
    cinema: true,
    purpose: spec.purpose,
    direction: [spec.direction, skillsBrief(spec.skills)].filter(Boolean).join("\n\n"),
    style: styleBrief({ id: "cinematic" }),
    facts: spec.facts,
    images: {},
    seconds: spec.seconds,
    index: 1,
    count: 3,
    sampling: /kimi/.test(modelId) ? {} : { temperature: 0.2 },
  });
  if (result.code) writeFileSync(join(outDir, "Scene.tsx"), result.code);
  if (result.js) {
    const inputProps = { js: result.js, images: {}, data: spec.facts, frames, index: 1, count: 3, allow: [] };
    const common = { serveUrl, inputProps, logLevel: "error", timeoutInMilliseconds: 60000 };
    const composition = await selectComposition({ ...common, id: "SceneCode" });
    for (const p of [0.12, 0.35, 0.6, 0.85]) await renderStill({ ...common, composition, frame: Math.round(frames * p), output: join(outDir, `p${String(Math.round(p * 100)).padStart(3, "0")}.png`), imageFormat: "png" });
  }
  const summary = { scene: name, ok: result.ok, attempts: result.attempts, seconds: Math.round((Date.now() - started) / 1000), inputTokens: result.inputTokens, outputTokens: result.outputTokens, lastProblems: result.ok ? [] : result.problems };
  writeFileSync(join(outDir, "result.json"), JSON.stringify(summary, null, 2));
  results.push(summary);
  console.log(`${result.ok ? "OK" : "FAILED"} ${name}: ${summary.attempts} attempt(s), ${summary.seconds} s, ${summary.inputTokens} in / ${summary.outputTokens} out`);
}
console.table(results.map((row) => ({ ...row, lastProblems: row.lastProblems.length })));
console.log(`Files: ${outRoot}`);
process.exit(results.every((row) => row.ok) ? 0 : 1);
