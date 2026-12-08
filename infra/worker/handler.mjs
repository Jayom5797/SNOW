// CodeTrail worker. S3 calls it when a job file appears at jobs/<uuid>.json.
//
// A job file is {"type": "<name>", "input": {...}}. The worker looks the type up in
// HANDLERS, runs it, and writes the outcome to results/<uuid>.json. Job files are
// untrusted input: the type must be one of the names below, and nothing in a job file
// is ever executed or used as a path.
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";

const s3 = new S3Client({});
const KEY_PATTERN = /^jobs\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.json$/;
const MAX_JOB_BYTES = 64 * 1024;

// The signature alone gives this client the service_role role, which bypasses row-level
// security. Use it only for work the worker is meant to do for any user.
function dataApi() {
  return createClient(process.env.BACKEND_URL, undefined, { awsCredentialsProvider: fromNodeProviderChain() });
}

const HANDLERS = {
  // Proves the worker can sign Data API calls to its backend.
  async ping() {
    const started = Date.now();
    const { count, error } = await dataApi().from("repositories").select("id", { count: "exact", head: true });
    if (error) throw new Error(`Data API call failed: ${error.message}`);
    return { repositories: count, dataApiMs: Date.now() - started };
  },
};

async function readJob(bucket, key) {
  const object = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  if ((object.ContentLength ?? 0) > MAX_JOB_BYTES) throw new Error("Job file is too large.");
  return JSON.parse(await object.Body.transformToString());
}

export async function handler(event) {
  for (const record of event.Records) {
    const bucket = record.s3.bucket.name;
    const key = decodeURIComponent(record.s3.object.key.replace(/\+/g, " "));
    const match = KEY_PATTERN.exec(key);
    if (!match) {
      console.warn(JSON.stringify({ message: "Ignored an object that is not a job file", key }));
      continue;
    }
    const jobId = match[1];
    const startedAt = Date.now();
    let outcome;
    try {
      const job = await readJob(bucket, key);
      const run = Object.hasOwn(HANDLERS, job?.type) ? HANDLERS[job.type] : null;
      if (!run) throw new Error("Unknown job type.");
      outcome = { status: "succeeded", result: await run(job.input ?? {}) };
    } catch (error) {
      console.error(JSON.stringify({ message: "Job failed", jobId, error: String(error?.message ?? error) }));
      outcome = { status: "failed", error: String(error?.message ?? error).slice(0, 300) };
    }
    outcome.jobId = jobId;
    outcome.durationMs = Date.now() - startedAt;
    await s3.send(new PutObjectCommand({ Bucket: bucket, Key: `results/${jobId}.json`, Body: JSON.stringify(outcome), ContentType: "application/json" }));
    console.log(JSON.stringify({ message: "Job finished", jobId, status: outcome.status, durationMs: outcome.durationMs }));
    // A failed job is reported through the result file. Rethrow so the alarm and the
    // failure destination also fire, which emails the owner.
    if (outcome.status === "failed") throw new Error(`Job ${jobId} failed: ${outcome.error}`);
  }
}
