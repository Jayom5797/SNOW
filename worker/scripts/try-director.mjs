// Try-out of the director on REAL Bedrock. Not part of the product.
//
//   AWS_PROFILE=snow node worker/scripts/try-director.mjs "<what the film is about>" [seconds] [model-id]
//
// Prints the plan the director made (the number of scenes is its own choice) and writes it to video/spike/runs/try-director/plan.json.
// CREDIT GUARD: only models that are not sold through the AWS Marketplace. Never Claude.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import { directFilm } from "../src/agent/director.js";
import { chooseStyle } from "../src/agent/choose-style.js";
import { skillIndex } from "../src/skills.js";
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..");
const prompt = process.argv[2];
const seconds = process.argv[3] && Number(process.argv[3]) > 0 ? Number(process.argv[3]) : null;
const modelId = process.argv[4] ?? "us.moonshotai.kimi-k3.1";
if (!prompt) throw new Error("Give the film's subject as the first argument.");
if (/anthropic|claude/i.test(modelId) || !/^(?:(?:us|global)\.)?(?:amazon|moonshotai|qwen|mistral|zai|deepseek|minimax|nvidia|google|meta)\./.test(modelId)) throw new Error(`REFUSED ${modelId}: not on the no-Marketplace list.`);
const client = new BedrockRuntimeClient({ region: "us-east-1" });
const converse = (request) => client.send(new ConverseCommand(request), { abortSignal: AbortSignal.timeout(300000) });
const list = skillIndex();
console.log(`${list.length} skills in the index.`);
const started = Date.now();
const chosen = await chooseStyle({ converse, modelId: "us.amazon.nova-pro-v1:0", request: { id: "auto" }, brief: prompt, repositoryName: "this film" });
console.log("Style:", chosen.style);
const result = await directFilm({ converse, modelId, prompt, maxSeconds: seconds, style: chosen.style, list });
const outDir = join(root, "video", "spike", "runs", "try-director");
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "plan.json"), JSON.stringify({ prompt, seconds, style: chosen.style, ...result }, null, 2));
console.log(`${result.ok ? "OK" : "FAILED"} after ${result.attempts} attempt(s), ${Math.round((Date.now() - started) / 1000)} s, ${result.inputTokens} in / ${result.outputTokens} out tokens.`);
if (!result.ok) console.log(result.problems);
else {
  console.log(`Title: ${result.treatment.title}  (${result.treatment.scenes.length} scenes, ${result.treatment.scenes.reduce((sum, scene) => sum + scene.seconds, 0)} s)`);
  result.treatment.scenes.forEach((scene, i) => console.log(`\n${i + 1}. [${scene.seconds}s] ${scene.facts.title}\n   idea: ${scene.idea}\n   says: ${scene.narration}\n   skills: ${scene.skills.join(", ")}`));
}
process.exit(result.ok ? 0 : 1);
