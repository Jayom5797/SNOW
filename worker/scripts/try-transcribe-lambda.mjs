// Dev tool: transcribes a real speech file through the DEPLOYED worker (S3 trigger -> Lambda ->
// Amazon Transcribe), as a temporary user, prints what came back, then cleans up.
//   AWS_PROFILE=codenarrate node scripts/try-transcribe-lambda.mjs <backend-url> <bucket> <audio-file>
// The file is stored as a recording row's object, so the worker reads it like a real take.
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { DeleteObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";
import { createDataClient, must } from "../src/data.js";

const [backendUrl, bucket, file] = process.argv.slice(2);
if (!backendUrl?.startsWith("https://") || !bucket || !file) throw new Error("Usage: node scripts/try-transcribe-lambda.mjs <backend url> <bucket> <audio file>");
process.env.AWS_REGION ??= "us-east-1";
const admin = createServerAdmin({ baseUrl: `${backendUrl}/auth`, awsCredentialsProvider: fromNodeProviderChain() });
const client = createDataClient(backendUrl);
const s3 = new S3Client({ region: "us-east-1" });
let userId;
let key;
try {
  const created = await admin.createUser({ email: `transcribe-trial-${Date.now()}@example.com`, password: randomBytes(18).toString("base64url"), name: "Transcribe trial", data: { emailVerified: true } });
  if (created.error) throw new Error(`createUser: ${created.error.message}`);
  userId = (created.data.user ?? created.data).id;
  const repo = must(await client.from("repositories").insert({ owner_id: userId, github_owner: "trial", github_name: "trial" }).select("id").single(), "repo");
  const tour = must(await client.from("tours").insert({ owner_id: userId, repository_id: repo.id, title: "trial" }).select("id").single(), "tour");
  const body = await readFile(file);
  const recording = must(await client.from("recordings").insert({ owner_id: userId, tour_id: tour.id, scene_key: "scene-1", kind: "audio", mime: "audio/mp4", status: "ready", size_bytes: body.length, duration_ms: 10000 }).select("id").single(), "recording");
  key = `recordings/${userId}/${recording.id}`;
  await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body }));
  const job = must(await client.from("jobs").insert({ owner_id: userId, type: "transcribe_scene", input: { recording_id: recording.id } }).select("id").single(), "job");
  const started = Date.now();
  await s3.send(new PutObjectCommand({ Bucket: bucket, Key: `jobs/${job.id}.json`, Body: JSON.stringify({ jobId: job.id }) }));
  let row;
  for (let i = 0; i < 60; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    row = must(await client.from("jobs").select("status,progress,message,error,result").eq("id", job.id).single(), "read job");
    process.stdout.write(`${row.status} ${row.progress}% ${row.message ?? ""}\n`);
    if (["succeeded", "failed", "cancelled"].includes(row.status)) break;
  }
  console.log("seconds", ((Date.now() - started) / 1000).toFixed(1));
  console.log("final", JSON.stringify(row));
  const stored = must(await client.from("transcripts").select("engine,language,words,segments").eq("recording_id", recording.id).maybeSingle(), "transcript");
  if (stored) {
    console.log("engine:", stored.engine, "words:", stored.words.length);
    console.log("text:", stored.segments.map((segment) => segment.text).join(" "));
    console.log("first words:", JSON.stringify(stored.words.slice(0, 4)));
  }
} finally {
  if (key) await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key })).catch(() => {});
  if (userId) await admin.deleteUser({ userId });
  console.log("cleaned up the temporary user");
}
