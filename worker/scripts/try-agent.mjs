// Dev tool: imports a public repository as a temporary user, then runs the Tour Builder agent on
// it with REAL Bedrock calls (Nova Pro), and prints what it did. It costs about $0.01 to $0.05.
// It signs requests with your AWS login (AWS_PROFILE) and keeps imported files on local disk.
//   AWS_PROFILE=codenarrate node scripts/try-agent.mjs <backend-url> <github-url> "<goal>"
// With MODE=storyboard the goal is a brief for a short video and the helper proposes a storyboard.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";
import { createDataClient, must } from "../src/data.js";
import { processJob } from "../src/process-job.js";
import { createStorage } from "../src/storage.js";
import { createBedrock } from "../src/agent/bedrock.js";
const [backendUrl, githubUrl, goal = "Explain how an uploaded file becomes a result, in a few steps a new developer could follow."] = process.argv.slice(2);
if (!backendUrl?.startsWith("https://") || !githubUrl) throw new Error('Usage: node scripts/try-agent.mjs <https backend url> <github url> "<goal>"');
process.env.AWS_REGION ??= "us-east-1";
const admin = createServerAdmin({ baseUrl: `${backendUrl}/auth`, awsCredentialsProvider: fromNodeProviderChain() });
const client = createDataClient(backendUrl);
// DIAG=<n> prints the full proposal and the full complaint of the first model calls, then stops
// after n calls so a diagnosis costs cents. Without it the run is normal.
const DIAG = Number(process.env.DIAG || 0);
function watched(converse) {
  if (!DIAG) return converse;
  let calls = 0;
  return async (request) => {
    calls += 1;
    const last = request.messages.at(-1);
    for (const part of last.content) if (part.toolResult) console.log(`--- call ${calls}: the last tool answered:\n${part.toolResult.content[0].text.slice(0, 1800)}`);
    if (calls > DIAG) throw new Error("diagnosis limit reached");
    const response = await converse(request);
    for (const part of response.output.message.content) if (part.toolUse) console.log(`--- call ${calls}: the model asked for ${part.toolUse.name}:\n${JSON.stringify(part.toolUse.input).slice(0, 2500)}`);
    return response;
  };
}
const dir = mkdtempSync(join(tmpdir(), "codetrail-agent-"));
const storage = createStorage({ localDir: dir });
const email = `agent-trial-${Date.now()}@example.com`;
let userId;
try {
  const created = await admin.createUser({ email, password: randomBytes(18).toString("base64url"), name: "Agent trial", data: { emailVerified: true } });
  if (created.error) throw new Error(`createUser: ${created.error.message}`);
  userId = (created.data.user ?? created.data).id;
  const imp = must(await client.from("jobs").insert({ owner_id: userId, type: "import_repo", input: { url: githubUrl } }).select("id").single(), "create import job");
  const imported = await processJob({ client, storage, jobId: imp.id });
  console.log("import", imported.status);
  const row = must(await client.from("jobs").select("result").eq("id", imp.id).single(), "read import");
  const repo = must(await client.from("snapshots").select("repository_id").eq("id", row.result.snapshot_id).single(), "read snapshot");
  const job = must(await client.from("jobs").insert({ owner_id: userId, type: "run_agent", input: { agent: "tour_builder", repository_id: repo.repository_id, goal, ...(process.env.MODE === "storyboard" ? { mode: "storyboard" } : {}), ...(Number(process.env.VIDEO_SECONDS) ? { seconds: Number(process.env.VIDEO_SECONDS) } : {}) } }).select("id").single(), "create agent job");
  const started = Date.now();
  const outcome = await processJob({ client, storage, jobId: job.id, bedrock: watched(createBedrock({ region: process.env.AWS_REGION })) });
  console.log("outcome", outcome.status, "in", ((Date.now() - started) / 1000).toFixed(1), "seconds");
  const run = must(await client.from("agent_runs").select("*").eq("job_id", job.id).maybeSingle(), "read run");
  if (!run) throw new Error("no run row: " + JSON.stringify(must(await client.from("jobs").select("status,error").eq("id", job.id).single(), "job")));
  console.log("run", JSON.stringify({ status: run.status, stop_reason: run.stop_reason, steps: run.step_count, in: run.input_tokens, out: run.output_tokens, cost: run.cost_estimate, summary: run.summary, error: run.error }));
  const steps = must(await client.from("agent_steps").select("step_no,kind,tool,input,output,is_error").eq("run_id", run.id).order("step_no"), "steps");
  for (const step of steps) console.log(`  ${step.step_no} ${step.kind}${step.tool ? ` ${step.tool}` : ""}${step.is_error ? " ERROR" : ""} ${String(step.input ?? "").slice(0, 90).replace(/\s+/g, " ")} => ${String(step.output ?? "").slice(0, 110).replace(/\s+/g, " ")}`);
  const suggestions = must(await client.from("agent_suggestions").select("title,target,proposal").eq("run_id", run.id), "suggestions");
  for (const s of suggestions) {
    if (s.proposal.kind === "storyboard") {
      console.log(`storyboard: ${s.proposal.title} (${s.proposal.scenes.length} scenes)`);
      for (const scene of s.proposal.scenes) console.log(`   ${scene.layout} ${scene.seconds}s: ${scene.lines.join(" | ")}${scene.diagram ? `  [diagram "${scene.diagram.name}": ${scene.diagram.nodes.map((n) => `${n.label} ${n.references.map((r) => `${r.path}:${r.start_line}-${r.end_line}`).join(",")}`).join("; ")}]` : ""}`);
      continue;
    }
    console.log(`suggestion: ${s.title} (${s.proposal.nodes.length} nodes, ${s.proposal.edges.length} edges)`);
    for (const n of s.proposal.nodes) console.log(`   node ${n.id} "${n.label}" -> ${n.references.map((r) => `${r.path}:${r.start_line}-${r.end_line}`).join(", ")}`);
    for (const e of s.proposal.edges) console.log(`   edge ${e.from} -> ${e.to} ${e.label ?? ""}`);
  }
} finally {
  if (userId) await admin.deleteUser({ userId });
  rmSync(dir, { recursive: true, force: true });
  console.log("cleaned up the temporary user and files");
}