// Dev tool: runs one storyboard agent run through the DEPLOYED worker (S3 trigger -> Lambda -> Bedrock), as a
// temporary user. It imports the repository the same way, waits for both jobs, prints the run and the plan
// (with the narration), then deletes the temporary user. A run costs a few cents.
//   AWS_PROFILE=snow node scripts/try-agent-lambda.mjs <backend-url> <bucket> <github-url> "<brief>"
import { randomBytes } from "node:crypto";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";
import { createDataClient, must } from "../src/data.js";

const [backendUrl, bucket, githubUrl, brief = "A 45 second demo for hackathon judges. Say who it is for, what problem it solves, and how an uploaded CSV becomes a report."] = process.argv.slice(2);
if (!backendUrl?.startsWith("https://") || !bucket || !githubUrl) throw new Error('Usage: node scripts/try-agent-lambda.mjs <backend url> <bucket> <github url> "<brief>"');
process.env.AWS_REGION ??= "us-east-1";

const admin = createServerAdmin({ baseUrl: `${backendUrl}/auth`, awsCredentialsProvider: fromNodeProviderChain() });
const client = createDataClient(backendUrl);
const s3 = new S3Client({ region: "us-east-1" });
let userId;

async function runJob(type, input) {
  const job = must(await client.from("jobs").insert({ owner_id: userId, type, input }).select("id").single(), `create ${type} job`);
  const started = Date.now();
  await s3.send(new PutObjectCommand({ Bucket: bucket, Key: `jobs/${job.id}.json`, Body: JSON.stringify({ jobId: job.id }) }));
  let row;
  for (let i = 0; i < 150; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    row = must(await client.from("jobs").select("status,progress,message,error,result").eq("id", job.id).single(), "read job");
    if (["succeeded", "failed", "cancelled"].includes(row.status)) break;
  }
  console.log(`${type}: ${row.status} in ${((Date.now() - started) / 1000).toFixed(1)} s${row.error ? ` (${String(row.error).slice(0, 200)})` : ""}`);
  return { id: job.id, row };
}

try {
  const created = await admin.createUser({ email: `agent-lambda-${Date.now()}@example.com`, password: randomBytes(18).toString("base64url"), name: "Agent lambda trial", data: { emailVerified: true } });
  if (created.error) throw new Error(`createUser: ${created.error.message}`);
  userId = (created.data.user ?? created.data).id;
  const imported = await runJob("import_repo", { url: githubUrl });
  const snapshot = must(await client.from("snapshots").select("repository_id").eq("id", imported.row.result.snapshot_id).single(), "read snapshot");
  const agent = await runJob("run_agent", { agent: "tour_builder", repository_id: snapshot.repository_id, goal: brief, mode: process.env.MODE ?? "storyboard", ...(process.env.SECONDS ? { seconds: Number(process.env.SECONDS) } : {}) });
  const run = must(await client.from("agent_runs").select("*").eq("job_id", agent.id).maybeSingle(), "read run");
  if (!run) throw new Error(`no run row. Job: ${JSON.stringify(agent.row)}`);
  console.log("run", JSON.stringify({ status: run.status, model: run.model, stop_reason: run.stop_reason, steps: run.step_count, in: run.input_tokens, out: run.output_tokens, cost: run.cost_estimate, error: run.error }));
  const steps = must(await client.from("agent_steps").select("step_no,kind,tool,input,output,is_error").eq("run_id", run.id).order("step_no"), "steps");
  for (const step of steps) {
  console.log(`  ${step.step_no} ${step.kind}${step.tool ? ` ${step.tool}` : ""}${step.is_error ? " ERROR" : ""} => ${String(step.output ?? "").slice(0, Number(process.env.WIDTH ?? 100)).replace(/\s+/g, " ")}`);
if (process.env.SHOW_INPUT && step.is_error) console.log(`      sent: ${JSON.stringify(step.input).slice(0, Number(process.env.SHOW_INPUT))}`);
}
  const suggestions = must(await client.from("agent_suggestions").select("title,proposal").eq("run_id", run.id), "suggestions");
  for (const s of suggestions) {
    if (!s.proposal.scenes) {
      console.log(`diagram: ${s.proposal.name} (${s.proposal.nodes.length} nodes, ${s.proposal.edges.length} connections)`);
      for (const node of s.proposal.nodes) console.log(`   ${node.label}: ${node.references.map((r) => `${r.path} ${r.start_line}-${r.end_line}`).join(", ")}`);
      console.log(`   script: ${s.proposal.script ?? "(none)"}`);
      continue;
    }
    console.log(`storyboard: ${s.proposal.title} (${s.proposal.scenes.length} scenes, look: ${s.proposal.look ?? "none"})`);
    for (const scene of s.proposal.scenes) console.log(`   ${scene.layout} ${scene.seconds}s: ${scene.lines.join(" | ")}\n      says: ${scene.narration ?? "(no narration)"}`);
  }
} finally {
  if (userId) await admin.deleteUser({ userId });
  console.log("cleaned up the temporary user");
}
