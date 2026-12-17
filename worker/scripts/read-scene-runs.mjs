// Dev tool: reads the most recent scene-by-scene agent runs from a DEPLOYED backend (as the service, through your AWS login) and prints, for
// each run that did not finish, the steps that failed and what the model sent. For finding out why a scene could not be built.
//   AWS_PROFILE=snow node scripts/read-scene-runs.mjs <backend-url> [how-many-runs]
import { createDataClient, must } from "../src/data.js";

const [backendUrl, count = "10"] = process.argv.slice(2);
if (!backendUrl?.startsWith("https://")) throw new Error("Usage: node scripts/read-scene-runs.mjs <backend url> [runs]");
process.env.AWS_REGION ??= "us-east-1";
const client = createDataClient(backendUrl);
const runs = must(await client.from("agent_runs").select("id,goal,status,stop_reason,step_count,error,created_at,input_tokens,output_tokens,cost_estimate").like("goal", "Scene %").order("created_at", { ascending: false }).limit(Number(count)), "runs");
let total = 0;
for (const run of runs) {
  total += Number(run.cost_estimate ?? 0);
  console.log(`\n=== ${run.goal.slice(0, 110)}\n    ${run.status} / ${run.stop_reason}, ${run.step_count} steps, cost ${run.cost_estimate}, ${run.created_at}${run.error ? `\n    ${run.error}` : ""}`);
  if (run.status === "succeeded") continue;
  const steps = must(await client.from("agent_steps").select("step_no,kind,tool,input,output,is_error").eq("run_id", run.id).order("step_no"), "steps");
  for (const step of steps) {
    if (step.kind === "model") console.log(`  ${step.step_no} model: ${String(step.output ?? "").slice(0, 200).replace(/\s+/g, " ")}`);
    else console.log(`  ${step.step_no} ${step.tool}${step.is_error ? " ERROR" : ""} => ${String(step.output ?? "").slice(0, Number(process.env.WIDTH ?? 700)).replace(/\s+/g, " ")}${step.is_error && step.tool === "propose_scene" ? `\n      sent: ${String(step.input).slice(0, Number(process.env.SHOW_INPUT ?? 900))}` : ""}`);
  }
}
console.log(`\nEstimated cost of these ${runs.length} runs: $${total.toFixed(3)}`);

