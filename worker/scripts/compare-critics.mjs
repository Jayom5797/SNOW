// Compares visual critics on REAL renders (run `node exporter/test/style-benchmark.local.mjs resources/benchmark --frames` first).
//
//   AWS_PROFILE=snow node worker/scripts/compare-critics.mjs [benchmarkDir] [--models id,id]
//
// The set has six GOOD scenes (the designed scene in each style) and eight FAULTY ones (text running off the frame, tiny text, two texts on
// top of each other, an almost empty frame, each in two styles). Every critic sees three frames of each set (50, 65 and 80 percent of the
// scene, when everything has arrived) and answers. A faulty set is FOUND when the critic reports any issue, and FOUND RIGHT when one of
// its issues has the kind that was built in. A good set is a FALSE ALARM when the critic reports any issue. Recommendations only: nothing
// here changes a scene. Only Amazon models are allowed (the account's credits cover them), and the run stops at a cost ceiling.
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createBedrock } from "../src/agent/bedrock.js";
import { critiqueFrames } from "../src/agent/visual-critic.js";
import { STYLES } from "../../shared/styles.js";

const args = process.argv.slice(2);
const dir = resolve(args.find((a) => !a.startsWith("--")) ?? "resources/benchmark");
const modelsArg = args.indexOf("--models");
const MODELS = modelsArg >= 0 ? args[modelsArg + 1].split(",") : ["us.amazon.nova-2-lite-v1:0", "us.amazon.nova-pro-v1:0"];
const CEILING = 2.0;
const SEEN = ["p050", "p065", "p080"];
for (const model of MODELS) if (!/^(?:(?:us|global)\.)?(?:amazon|moonshotai|qwen|mistral|zai|google)\./.test(model) || /anthropic|claude/i.test(model)) throw new Error(`Refusing ${model}: only models the account's credits cover are allowed (never Claude).`);

const manifest = JSON.parse(readFileSync(join(dir, "frames", "manifest.json"), "utf8"));
const converse = createBedrock({ region: "us-east-1" });
const results = [];
let spent = 0;
for (const model of MODELS) {
  for (const set of manifest) {
    if (spent > CEILING) throw new Error(`Stopped: the estimated cost passed $${CEILING}.`);
    const frames = SEEN.map((label) => ({ label, png: readFileSync(set.files.find((file) => file.endsWith(`${label}.png`))) }));
    let answer;
    try {
      answer = await critiqueFrames({ converse, modelId: model, frames, style: STYLES[set.style]?.direction ?? "" });
    } catch (error) {
      answer = { verdict: "error", issues: [], inputTokens: 0, outputTokens: 0, cost: 0, latencyMs: 0, raw: String(error.message).slice(0, 200) };
    }
    spent += answer.cost ?? 0;
    const flagged = answer.verdict === "problems";
    results.push({ model, set: `${set.group}/${set.name}`, group: set.group, fault: set.fault, verdict: answer.verdict, kinds: answer.issues.map((issue) => issue.kind), issues: answer.issues, found: set.group === "faulty" ? flagged : null, foundRight: set.group === "faulty" ? answer.issues.some((issue) => issue.kind === set.fault) : null, falseAlarm: set.group === "good" ? flagged : null, inputTokens: answer.inputTokens, outputTokens: answer.outputTokens, cost: answer.cost, latencyMs: answer.latencyMs, raw: answer.verdict === "unreadable" || answer.verdict === "error" ? answer.raw : undefined });
    console.log(`${model.padEnd(30)} ${`${set.group}/${set.name}`.padEnd(28)} ${answer.verdict.padEnd(10)} ${answer.issues.map((issue) => issue.kind).join(",")}`);
  }
}
const summary = MODELS.map((model) => {
  const mine = results.filter((row) => row.model === model);
  const faulty = mine.filter((row) => row.group === "faulty");
  const good = mine.filter((row) => row.group === "good");
  const unusable = mine.filter((row) => ["unreadable", "error"].includes(row.verdict)).length;
  return { model, faultySets: faulty.length, found: faulty.filter((row) => row.found).length, foundRight: faulty.filter((row) => row.foundRight).length, goodSets: good.length, falseAlarms: good.filter((row) => row.falseAlarm).length, unusableAnswers: unusable, averageLatencyMs: Math.round(mine.reduce((sum, row) => sum + row.latencyMs, 0) / Math.max(mine.length, 1)), estimatedCost: Math.round(mine.reduce((sum, row) => sum + (row.cost ?? 0), 0) * 10000) / 10000 };
});
writeFileSync(join(dir, "critic-results.json"), JSON.stringify({ when: new Date().toISOString(), frames: SEEN, summary, results }, null, 2));
console.table(summary);
console.log(`Estimated total cost: $${spent.toFixed(4)}. Details in ${join(dir, "critic-results.json")}`);
