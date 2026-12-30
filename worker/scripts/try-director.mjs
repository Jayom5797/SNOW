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
// REPO=owner/name makes the director work from that public repository the way the product does: README and file list as evidence, its pictures offered.
let evidence = "";
let evidenceText = "";
let pictures = null;
if (process.env.REPO) {
  const tree = await (await fetch(`https://api.github.com/repos/${process.env.REPO}/git/trees/HEAD?recursive=1`)).json();
  const readme = (await (await fetch(`https://raw.githubusercontent.com/${process.env.REPO}/HEAD/README.md`)).text()).slice(0, 6000);
  const paths = tree.tree.filter((item) => item.type === "blob").map((item) => item.path);
  pictures = paths.filter((path) => /\.(png|jpe?g|gif|webp)$/i.test(path)).slice(0, 15);
  const code = paths.filter((path) => !pictures.includes(path) && path.split("/").length <= 3).slice(0, 70);
  evidence = `Repository: ${process.env.REPO}\n${readme}\nFiles:\n${code.join("\n")}\nPictures in the repository: ${pictures.join(", ")}`;
  evidenceText = `${readme}\n${code.join("\n")}`;
  console.log(`Evidence: README ${readme.length} characters, ${code.length} files, ${pictures.length} pictures.`);
}
const result = await directFilm({ converse, modelId, prompt, maxSeconds: seconds, style: chosen.style, list, evidence, evidenceText, pictures });
const outDir = join(root, "video", "spike", "runs", "try-director");
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "plan.json"), JSON.stringify({ prompt, seconds, style: chosen.style, ...result }, null, 2));
console.log(`${result.ok ? "OK" : "FAILED"} after ${result.attempts} attempt(s), ${Math.round((Date.now() - started) / 1000)} s, ${result.inputTokens} in / ${result.outputTokens} out tokens.`);
if (!result.ok) console.log(result.problems);
else {
  console.log(`Title: ${result.treatment.title}  (${result.treatment.scenes.length} scenes, ${result.treatment.scenes.reduce((sum, scene) => sum + scene.seconds, 0)} s)`);
  result.treatment.scenes.forEach((scene, i) => console.log(`\n${i + 1}. [${scene.seconds}s] ${scene.facts.title}\n   idea: ${scene.idea}\n   says: ${scene.narration}\n   skills: ${scene.skills.join(", ")}\n   picture: ${scene.picture ?? "none"}`));
}
process.exit(result.ok ? 0 : 1);
