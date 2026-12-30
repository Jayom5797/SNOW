// Lambda entry point. S3 calls it when the app writes jobs/<uuid>.json.
//
// The file name is the job id. The file's content is not trusted: the job's type and
// input are read from the database row, which only the signed-in owner could create.
// The one exception is {"type":"ping"}, a health check that touches nothing but a count.
import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { cleanOrphans } from "./cleanup.js";
import { createDataClient } from "./data.js";
import { processJob } from "./process-job.js";
import { createStorage } from "./storage.js";
import { createBedrock } from "./agent/bedrock.js";
import { createTranscriber } from "./transcribe.js";
import { createSpeaker } from "./speech.js";
import { createSceneChecker } from "./scene-checker.js";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";

const KEY_PATTERN = /^jobs\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.json$/;
const s3 = new S3Client({});

async function isPing(bucket, key) {
  const object = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  if ((object.ContentLength ?? 0) > 1024) return false;
  try {
    return JSON.parse(await object.Body.transformToString())?.type === "ping";
  } catch {
    return false;
  }
}

export async function handler(event) {
  // The daily schedule (infra/lib/worker-stack.ts) calls the worker with { cleanup: true }: files that belong to nothing are deleted.
  // { cleanup: true, dryRun: true } only counts them.
  if (event?.cleanup === true) {
    const result = await cleanOrphans({ client: createDataClient(), s3, bucket: process.env.BUCKET_NAME, dryRun: event.dryRun === true });
    console.log(JSON.stringify({ message: "Clean-up finished", dryRun: event.dryRun === true, ...result }));
    return result;
  }
  const client = createDataClient();
  const storage = createStorage({ bucket: process.env.BUCKET_NAME, region: process.env.AWS_REGION });
  const bedrock = createBedrock({ region: process.env.AWS_REGION });
  const transcriber = createTranscriber({ bucket: process.env.BUCKET_NAME, region: process.env.AWS_REGION });
  const speaker = createSpeaker({ region: process.env.AWS_REGION });
  const sceneChecker = createSceneChecker({ functionName: process.env.SCENE_CHECKER_FUNCTION, region: process.env.AWS_REGION });
  // What deleting an account needs: the bucket to empty and the sign-in service's admin API (signed with this function's own role).
  const account = { s3, bucket: process.env.BUCKET_NAME, admin: createServerAdmin({ baseUrl: `${process.env.BACKEND_URL}/auth`, awsCredentialsProvider: fromNodeProviderChain() }) };
  for (const record of event.Records) {
    const bucket = record.s3.bucket.name;
    const key = decodeURIComponent(record.s3.object.key.replace(/\+/g, " "));
    const match = KEY_PATTERN.exec(key);
    if (!match) {
      console.warn(JSON.stringify({ message: "Ignored an object that is not a job file", key }));
      continue;
    }
    const jobId = match[1];
    const started = Date.now();
    if (await isPing(bucket, key)) {
      const { count, error } = await client.from("repositories").select("id", { count: "exact", head: true });
      if (error) throw new Error(`ping failed: ${error.message}`);
      console.log(JSON.stringify({ message: "Ping ok", jobId, repositories: count, durationMs: Date.now() - started }));
      continue;
    }
    const outcome = await processJob({ client, storage, jobId, transcriber, bedrock, speaker, sceneChecker, account });
    console.log(JSON.stringify({ message: "Job finished", jobId, status: outcome.status, durationMs: Date.now() - started }));
  }
}
