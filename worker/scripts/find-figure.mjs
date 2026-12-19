// Dev tool: where did a figure on a built scene come from? Looks for a whole number in everything the scene's run read.
//   AWS_PROFILE=snow node scripts/find-figure.mjs <backend-url> <scene number> <figure>
import { createDataClient, must } from "../src/data.js";
const [backendUrl, number, figure] = process.argv.slice(2);
if (!backendUrl?.startsWith("https://") || !number || !figure) throw new Error("Usage: node scripts/find-figure.mjs <backend url> <scene number> <figure>");
process.env.AWS_REGION ??= "us-east-1";
const client = createDataClient(backendUrl);
const [run] = must(await client.from("agent_runs").select("id,goal,created_at").like("goal", `Scene ${number} of %`).order("created_at", { ascending: false }).limit(1), "run");
const steps = must(await client.from("agent_steps").select("step_no,tool,input,output").eq("run_id", run.id).order("step_no"), "steps");
const whole = new RegExp(`(?<!\\d)(?<!\\d\\.)${figure.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\d)(?!\\.\\d)`, "g");
console.log(run.goal.slice(0, 100));
for (const step of steps) {
  const text = String(step.output ?? "");
  for (const match of text.matchAll(whole)) console.log(`step ${step.step_no} ${step.tool} ${step.input?.slice(0, 80)}: ...${text.slice(Math.max(0, match.index - 90), match.index + 50).replace(/\s+/g, " ")}...`);
}
