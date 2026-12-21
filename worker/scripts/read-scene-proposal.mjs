// Dev tool: prints the stored proposal of one built scene from a DEPLOYED backend (as the service, through your AWS login).
//   AWS_PROFILE=snow node scripts/read-scene-proposal.mjs <backend-url> <scene number, 1-based> [how-many-recent-runs]
import { createDataClient, must } from "../src/data.js";
const [backendUrl, number, count = "20"] = process.argv.slice(2);
if (!backendUrl?.startsWith("https://") || !number) throw new Error("Usage: node scripts/read-scene-proposal.mjs <backend url> <scene number> [runs]");
process.env.AWS_REGION ??= "us-east-1";
const client = createDataClient(backendUrl);
const runs = must(await client.from("agent_runs").select("id,goal,status,created_at").like("goal", `Scene ${number} of %`).order("created_at", { ascending: false }).limit(Number(count)), "runs");
const run = runs[0];
if (!run) throw new Error(`No run for scene ${number}`);
console.log(`${run.goal}\n${run.status} ${run.created_at}`);
const found = must(await client.from("agent_suggestions").select("title,proposal").eq("run_id", run.id), "suggestions");
console.log(JSON.stringify(found, null, 2));
