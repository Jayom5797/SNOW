// Dev tool: what the videos of a deployed backend cost, from what the product itself stored, to put next to Cost Explorer.
//   AWS_PROFILE=snow node scripts/cost-report.mjs <backend-url> [--days 30] [--owner <user id>] [--json]
//
// Where each number comes from, and how sure it is:
//   Agent runs (outline, scenes, storyboard, chat, diagrams): `agent_runs.cost_estimate`, tokens at the AWS list price of the model
//     (the table is `PRICES` in src/agent/loop.js). A model that is not in the table counts as 0, and the report says so.
//   Designed scenes: tokens stored on the job result. The Kimi price is NOT in the table, so only tokens are reported.
//   Voices: Amazon Polly neural, $16 per million characters. The characters are not stored, so they are estimated from the length of
//     the audio at 15 characters a second (about 900 a minute). An estimate.
//   Exports: Lambda time at 3,008 MB, $0.0000166667 per GB-second, from the render seconds stored on the job. Excludes S3 and data.
// Cost Explorer lags by up to a day and is the authority. Rows of deleted users are gone, so run this before test users are deleted.
import { createDataClient, must } from "../src/data.js";

const args = process.argv.slice(2);
const backendUrl = args.find((arg) => arg.startsWith("https://"));
const flag = (name, fallback) => {
  const at = args.indexOf(name);
  return at >= 0 && args[at + 1] ? args[at + 1] : fallback;
};
if (!backendUrl) throw new Error("Usage: node scripts/cost-report.mjs <backend url> [--days 30] [--owner <id>] [--json]");
process.env.AWS_REGION ??= "us-east-1";
const days = Number(flag("--days", 30));
const owner = flag("--owner", null);
const since = new Date(Date.now() - days * 86400000).toISOString();
const client = createDataClient(backendUrl);

const POLLY_PER_CHAR = 16 / 1_000_000;
const POLLY_CHARS_PER_SECOND = 15;
const LAMBDA_GB = 3.008;
const LAMBDA_PER_GB_SECOND = 0.0000166667;

let runsQuery = client.from("agent_runs").select("owner_id,goal,model,status,input_tokens,output_tokens,cost_estimate,created_at").gte("created_at", since).limit(5000);
let jobsQuery = client.from("jobs").select("owner_id,type,status,result,created_at").in("type", ["synthesize_scene", "write_scene_code", "export_video"]).eq("status", "succeeded").gte("created_at", since).limit(5000);
if (owner) {
  runsQuery = runsQuery.eq("owner_id", owner);
  jobsQuery = jobsQuery.eq("owner_id", owner);
}
const runs = must(await runsQuery, "agent runs");
const jobs = must(await jobsQuery, "jobs");

const kindOfRun = (goal) => (/^Scene \d+ of \d+/.test(goal) ? "scene" : "plan or outline or chat");
const sum = (list, pick) => list.reduce((total, item) => total + (Number(pick(item)) || 0), 0);
const round = (value, places = 3) => Number(value.toFixed(places));

const scene = runs.filter((run) => kindOfRun(run.goal) === "scene");
const other = runs.filter((run) => kindOfRun(run.goal) !== "scene");
const voices = jobs.filter((job) => job.type === "synthesize_scene");
const designs = jobs.filter((job) => job.type === "write_scene_code");
const exports_ = jobs.filter((job) => job.type === "export_video");
const unpriced = [...new Set(runs.filter((run) => Number(run.cost_estimate) === 0 && Number(run.input_tokens) > 0).map((run) => run.model))];

const voiceSeconds = sum(voices, (job) => (job.result?.duration_ms ?? 0) / 1000);
const voiceCost = voiceSeconds * POLLY_CHARS_PER_SECOND * POLLY_PER_CHAR;
const renderSeconds = sum(exports_, (job) => job.result?.render_seconds ?? 0);
const exportCost = renderSeconds * LAMBDA_GB * LAMBDA_PER_GB_SECOND;

const report = {
  window_days: days,
  owner: owner ?? "all",
  scenes: { runs: scene.length, failed_or_stopped: scene.filter((run) => run.status !== "succeeded").length, cost: round(sum(scene, (run) => run.cost_estimate)), per_scene: scene.length ? round(sum(scene, (run) => run.cost_estimate) / scene.length, 4) : null },
  plans: { runs: other.length, cost: round(sum(other, (run) => run.cost_estimate)) },
  designs: { jobs: designs.length, input_tokens: sum(designs, (job) => job.result?.input_tokens), output_tokens: sum(designs, (job) => job.result?.output_tokens), cost: "tokens only (price not in the table)" },
  voices: { jobs: voices.length, audio_seconds: round(voiceSeconds, 1), estimated_characters: Math.round(voiceSeconds * POLLY_CHARS_PER_SECOND), estimated_cost: round(voiceCost, 4) },
  exports: { jobs: exports_.length, render_seconds: renderSeconds, estimated_cost: round(exportCost, 4) },
  models_without_a_price: unpriced,
};
report.priced_total = round(report.scenes.cost + report.plans.cost + voiceCost + exportCost);

if (args.includes("--json")) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`Cost of the last ${days} days (${report.owner === "all" ? "every user" : `user ${owner}`})`);
  console.log(`  Scene builds     ${String(report.scenes.runs).padStart(4)} runs (${report.scenes.failed_or_stopped} stopped or failed)   $${report.scenes.cost}   ${report.scenes.per_scene === null ? "" : `$${report.scenes.per_scene} a scene`}`);
  console.log(`  Plans and chat   ${String(report.plans.runs).padStart(4)} runs   $${report.plans.cost}`);
  console.log(`  Designed scenes  ${String(designs.length).padStart(4)} jobs   ${report.designs.input_tokens} tokens in, ${report.designs.output_tokens} out (Kimi, not priced here)`);
  console.log(`  Voices           ${String(voices.length).padStart(4)} jobs   ${report.voices.audio_seconds} s of audio, about ${report.voices.estimated_characters} characters   about $${report.voices.estimated_cost} (estimate)`);
  console.log(`  Exports          ${String(exports_.length).padStart(4)} jobs   ${renderSeconds} s of rendering   about $${report.exports.estimated_cost} (Lambda time only)`);
  console.log(`  Priced total     $${report.priced_total}${unpriced.length ? `   (not priced: ${unpriced.join(", ")})` : ""}`);
}
