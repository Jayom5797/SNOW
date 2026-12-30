// Try-out of the whole "film from an idea" chain on REAL Bedrock, on a developer's computer: the director plans it, the scene writer writes every
// scene as cinema code, the checker reads and draws each one, and stills of every scene land in a folder with one contact sheet. Not part of the product.
//
//   AWS_PROFILE=snow node worker/scripts/try-film.mjs "<what the film is about>" [seconds] [out dir] [model-id]
//
// CREDIT GUARD: only models that are not sold through the AWS Marketplace. Never Claude.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import { directFilm } from "../src/agent/director.js";
import { styleFromLook } from "../src/agent/choose-style.js";
import { writeSceneCode } from "../src/agent/scene-code.js";
import { skillIndex, skillsBrief } from "../src/skills.js";
import { resolveStyle, styleBrief } from "../../shared/styles.js";
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..");
const prompt = process.argv[2];
const seconds = process.argv[3] && Number(process.argv[3]) > 0 ? Number(process.argv[3]) : null;
const outDir = resolve(process.argv[4] ?? join(root, "video", "spike", "runs", "try-film"));
const modelId = process.argv[5] ?? "us.moonshotai.kimi-k3.1";
if (!prompt) throw new Error("Give the film's subject as the first argument.");
if (/anthropic|claude/i.test(modelId) || !/^(?:(?:us|global)\.)?(?:amazon|moonshotai|qwen|mistral|zai|deepseek|minimax|nvidia|google|meta)\./.test(modelId)) throw new Error(`REFUSED ${modelId}: not on the no-Marketplace list.`);
const requireRoot = createRequire(join(root, "package.json"));
const { bundle } = requireRoot("@remotion/bundler");
const { renderStill, selectComposition } = requireRoot("@remotion/renderer");
const { checkScene } = await import(pathToFileURL(resolve(root, "exporter", "src", "check-scene.mjs")).href);
const kitApi = readFileSync(join(root, "video", "src", "kit", "API.md"), "utf8");
mkdirSync(outDir, { recursive: true });
const client = new BedrockRuntimeClient({ region: "us-east-1" });
const converse = (request) => client.send(new ConverseCommand(request), { abortSignal: AbortSignal.timeout(300000) });
const started = Date.now();
const list = skillIndex();
const plan = await directFilm({ converse, modelId, prompt, maxSeconds: seconds, styleRequest: null, list });
writeFileSync(join(outDir, "plan.json"), JSON.stringify(plan, null, 2));
if (!plan.ok) {
  console.log("DIRECTOR FAILED", plan.problems);
  process.exit(1);
}
const treatment = plan.treatment;
console.log(`Director: ${treatment.title}, principal ${treatment.principal}, ${treatment.scenes.length} scenes, ${plan.attempts} attempt(s), ${Math.round((Date.now() - started) / 1000)} s`);
treatment.scenes.forEach((scene, i) => console.log(` ${i + 1}. [${scene.seconds}s] ${scene.facts.title} | ${scene.metaphor} | ${scene.signature}`));
const style = styleFromLook(treatment.look, { chosenBy: "auto", direction: "" });
const tokens = resolveStyle(style)?.tokens;
console.log(`Look: ${style?.name ?? style?.id}`);
const serveUrl = await bundle({ entryPoint: join(root, "video", "src", "entry.ts"), publicDir: join(root, "video", "public") });
async function makeScene(scene, i) {
  const n = String(i + 1).padStart(2, "0");
  const frames = scene.seconds * 30;
  const check = async ({ code, facts, images, frames: f, keep }) => {
    const result = await checkScene({ code, facts, images: {}, keep, frames: f, serveUrl, style: tokens });
    console.log(`  [${n}] checked: ${result.ok ? "OK" : `${result.stage}: ${result.problems.length} problem(s)`}`);
    for (const problem of result.problems.slice(0, 3)) console.log(`      - ${problem.slice(0, 200)}`);
    return result;
  };
  const result = await writeSceneCode({
    converse,
    check,
    modelId,
    kitApi,
    cinema: true,
    purpose: `Scene ${i + 1} of ${treatment.scenes.length} of a film: "${scene.facts.title}". What the narrator says over it: ${scene.narration}`,
    direction: [
      `This scene is a picture of: ${scene.metaphor}. Draw THAT, with props, a backdrop and a material. Do not turn it into a diagram of boxes.`,
      `The one move the viewer remembers (build the scene around it, and let it last most of the scene): ${scene.signature}`,
      `The idea for this scene: ${scene.idea}`,
      skillsBrief(scene.skills, { scope: "scene" }),
    ].join("\n\n"),
    style: styleBrief(style),
    facts: scene.facts,
    images: {},
    seconds: scene.seconds,
    index: i + 1,
    count: treatment.scenes.length,
    sampling: {},
  });
  if (result.code) writeFileSync(join(outDir, `s${n}.tsx`), result.code);
  if (result.js) {
    const inputProps = { js: result.js, images: {}, data: scene.facts, frames, index: i + 1, count: treatment.scenes.length, allow: [], style: tokens };
    const common = { serveUrl, inputProps, logLevel: "error", timeoutInMilliseconds: 90000 };
    const composition = await selectComposition({ ...common, id: "SceneCode" });
    for (const [name, p] of [["a", 0.3], ["mid", 0.55], ["z", 0.88]]) await renderStill({ ...common, composition, frame: Math.round(frames * p), output: join(outDir, `s${n}-${name}.png`), imageFormat: "png" });
  }
  console.log(`${result.ok ? "OK" : "FAILED"} scene ${i + 1}: ${result.attempts} attempt(s), ${result.inputTokens} in / ${result.outputTokens} out`);
  return result.ok;
}
const results = [];
for (let i = 0; i < treatment.scenes.length; i += 3) {
  const batch = treatment.scenes.slice(i, i + 3).map((scene, j) => makeScene(scene, i + j).catch((error) => (console.log(`  scene ${i + j + 1} error: ${error.message}`), false)));
  results.push(...(await Promise.all(batch)));
}
try {
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", "1", "-start_number", "1", "-i", join(outDir, "s%02d-mid.png"), "-vf", "scale=640:-1,tile=3x3", "-frames:v", "1", join(outDir, "sheet.png")]);
  console.log(`Sheet: ${join(outDir, "sheet.png")}`);
} catch (error) {
  console.log("No sheet:", String(error.message).slice(0, 200));
}
console.log(`${results.filter(Boolean).length} of ${results.length} scenes passed, ${Math.round((Date.now() - started) / 1000)} s. Files: ${outDir}`);
