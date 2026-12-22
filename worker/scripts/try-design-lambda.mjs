// Dev tool: runs one write_scene_code job through the DEPLOYED worker (S3 trigger -> Lambda -> Kimi on Bedrock -> the scene checker Lambda), as a
// temporary user with a tour draft that holds one built scene and a picture the user owns. Prints what came back and deletes the user.
// A run costs a few cents of credit-covered Bedrock and some checker time.
//   AWS_PROFILE=snow node scripts/try-design-lambda.mjs <backend-url> <bucket> [out-dir]
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";
import { createDataClient, must } from "../src/data.js";
import { PNG } from "../../exporter/node_modules/pngjs/lib/png.js";

const [backendUrl, bucket, outDir = "../video/spike/runs/try-design-lambda"] = process.argv.slice(2);
if (!backendUrl?.startsWith("https://") || !bucket) throw new Error("Usage: node scripts/try-design-lambda.mjs <backend url> <bucket> [out dir]");
process.env.AWS_REGION ??= "us-east-1";
const admin = createServerAdmin({ baseUrl: `${backendUrl}/auth`, awsCredentialsProvider: fromNodeProviderChain() });
const client = createDataClient(backendUrl);
const s3 = new S3Client({ region: "us-east-1" });
let userId;
const text = (t, y, extra = {}) => ({ key: `t${y}`, kind: "text", text: t, x: 1000, y, w: 6000, size: "medium", style: "plain", ...extra });
try {
  const created = await admin.createUser({ email: `design-lambda-${Date.now()}@example.com`, password: randomBytes(18).toString("base64url"), name: "Design lambda trial", data: { emailVerified: true } });
  if (created.error) throw new Error(`createUser: ${created.error.message}`);
  userId = (created.data.user ?? created.data).id;
  // A picture the user owns: a plain 354 x 442 image, stored where the app stores a picture.
  const picture = new PNG({ width: 354, height: 442 });
  for (let i = 0; i < picture.data.length; i += 4) [picture.data[i], picture.data[i + 1], picture.data[i + 2], picture.data[i + 3]] = [60, 70, 90, 255];
  const assetId = randomUUID();
  const bytes = PNG.sync.write(picture);
  await s3.send(new PutObjectCommand({ Bucket: bucket, Key: `recordings/${userId}/${assetId}`, Body: bytes, ContentType: "image/png" }));
  const repo = must(await client.from("repositories").insert({ owner_id: userId, github_owner: "trial", github_name: `design-${Date.now()}` }).select("id").single(), "repo");
  const snap = must(await client.from("snapshots").insert({ repository_id: repo.id, owner_id: userId, commit_sha: "c".repeat(40), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const tour = must(await client.from("tours").insert({ owner_id: userId, repository_id: repo.id, title: "Design trial" }).select("id").single(), "tour");
  must(await client.from("recordings").insert({ id: assetId, owner_id: userId, tour_id: tour.id, scene_key: "scene-1", kind: "image", mime: "image/png", status: "ready", size_bytes: bytes.length, duration_ms: 0 }), "picture row");
  const scene = {
    key: "scene-1",
    title: "A brain MRI answer",
    notes: "The module answers with Glioma and says how sure it is. Four networks and an ensemble sit behind that answer.",
    recording: null,
    diagram_id: null,
    highlights: [],
    duration_ms: 10000,
    layers: [
      text("Glioma, 99.08% sure", 500, { size: "large" }),
      { key: "p1", kind: "image", asset: assetId, alt: "A sample brain MRI from the repository", x: 600, y: 2000, w: 3400 },
      { key: "r1", kind: "result", x: 4400, y: 2000, w: 5000, heading: "Glioma", badge: "confident", rows: [{ label: "DenseNet-121", value: 96.06, text: "96.06%" }, { label: "EfficientNet-B0", value: 95.06, text: "95.06%" }, { label: "Stacking ensemble", value: 96.75, text: "96.75%" }] },
      text("Test accuracy of each model, not scores for this scan", 8650, { size: "small" }),
    ],
  };
  must(await client.from("tour_drafts").insert({ tour_id: tour.id, owner_id: userId, snapshot_id: snap.id, content: { schema: 2, scenes: [scene] } }), "draft");
  const job = must(await client.from("jobs").insert({ owner_id: userId, type: "write_scene_code", input: { tour_id: tour.id, scene_key: "scene-1" } }).select("id").single(), "job");
  const started = Date.now();
  await s3.send(new PutObjectCommand({ Bucket: bucket, Key: `jobs/${job.id}.json`, Body: JSON.stringify({ jobId: job.id }) }));
  let row;
  let last = "";
  for (let i = 0; i < 100; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    row = must(await client.from("jobs").select("status,progress,message,error,result").eq("id", job.id).single(), "read job");
    const line = `${row.status} ${row.progress}% ${row.message ?? ""}`;
    if (line !== last) console.log(`  ${((Date.now() - started) / 1000).toFixed(0)} s  ${line}`);
    last = line;
    if (["succeeded", "failed", "cancelled"].includes(row.status)) break;
  }
  console.log(`write_scene_code: ${row.status} in ${((Date.now() - started) / 1000).toFixed(1)} s${row.error ? `\n  error: ${String(row.error).slice(0, 400)}` : ""}`);
  if (row.status === "succeeded") {
    const result = row.result;
    const composition = result.composition;
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, "Scene.tsx"), composition.source);
    writeFileSync(join(outDir, "composition.json"), JSON.stringify({ ...composition, source: undefined, js: undefined }, null, 2));
    console.log(`  attempts ${result.attempts}, tokens ${result.input_tokens} in / ${result.output_tokens} out, model ${composition.model}`);
    console.log(`  source ${composition.source.length} chars, compiled ${composition.js.length} chars, facts ${JSON.stringify(composition.facts).length} chars`);
    console.log(`  picture mapped: ${JSON.stringify(composition.pictures)}  (asset is the user's own: ${composition.pictures?.picture?.asset === assetId})`);
    console.log(`  facts: ${JSON.stringify(composition.facts).slice(0, 300)}`);
    console.log(`  files written to ${outDir}`);
  }
  const draft = must(await client.from("tour_drafts").select("content").eq("tour_id", tour.id).single(), "draft after");
  console.log(`  the draft was not touched by the worker: ${draft.content.scenes[0].composition === undefined}`);
} finally {
  if (userId) await admin.deleteUser({ userId });
  console.log("cleaned up the temporary user");
}
