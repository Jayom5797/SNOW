// Dev tool: runs one import through the DEPLOYED worker (S3 trigger -> Lambda), as a
// temporary user, waits for the job row to finish, checks a stored file, then cleans up.
//   AWS_PROFILE=codenarrate node scripts/try-import-lambda.mjs <backend-url> <bucket> <github-url>
import { randomBytes } from "node:crypto";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";
import { createDataClient, must } from "../src/data.js";

const [backendUrl, bucket, githubUrl] = process.argv.slice(2);
if (!backendUrl?.startsWith("https://") || !bucket || !githubUrl) throw new Error("Usage: node scripts/try-import-lambda.mjs <backend url> <bucket> <github url>");
process.env.AWS_REGION ??= "us-east-1";

const admin = createServerAdmin({ baseUrl: `${backendUrl}/auth`, awsCredentialsProvider: fromNodeProviderChain() });
const client = createDataClient(backendUrl);
const s3 = new S3Client({ region: "us-east-1" });
let userId;
try {
  const created = await admin.createUser({ email: `lambda-trial-${Date.now()}@example.com`, password: randomBytes(18).toString("base64url"), name: "Lambda trial", data: { emailVerified: true } });
  if (created.error) throw new Error(`createUser: ${created.error.message}`);
  userId = (created.data.user ?? created.data).id;
  const job = must(await client.from("jobs").insert({ owner_id: userId, type: "import_repo", input: { url: githubUrl } }).select("id").single(), "create job");
  const started = Date.now();
  await s3.send(new PutObjectCommand({ Bucket: bucket, Key: `jobs/${job.id}.json`, Body: JSON.stringify({ jobId: job.id }) }));
  let row;
  for (let i = 0; i < 90; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    row = must(await client.from("jobs").select("status,progress,message,error,result").eq("id", job.id).single(), "read job");
    process.stdout.write(`${row.status} ${row.progress}% ${row.message}\n`);
    if (["succeeded", "failed", "cancelled"].includes(row.status)) break;
  }
  console.log("seconds", ((Date.now() - started) / 1000).toFixed(1));
  console.log("final", JSON.stringify(row));
  const snapshotId = row?.result?.snapshot_id;
  if (snapshotId) {
    const object = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: `snapshots/${snapshotId}/app/main.py` }));
    const text = await object.Body.transformToString();
    console.log("stored app/main.py, first line:", JSON.stringify(text.split("\n")[0]));
    const edges = (await client.from("symbol_edges").select("id", { count: "exact", head: true }).eq("snapshot_id", snapshotId)).count;
    console.log("links stored:", edges);
  }
} finally {
  if (userId) await admin.deleteUser({ userId });
  console.log("cleaned up the temporary user");
}