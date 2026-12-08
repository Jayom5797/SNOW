// Dev tool: imports several public repositories in-process against a deployed backend, as one
// temporary user, and prints a one-line summary for each. Nothing is kept afterwards.
//   AWS_PROFILE=codenarrate node scripts/try-many.mjs <backend-url> <github-url> [<github-url> ...]
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";
import { createDataClient, must } from "../src/data.js";
import { processJob } from "../src/process-job.js";
import { createStorage } from "../src/storage.js";

const [backendUrl, ...urls] = process.argv.slice(2);
if (!backendUrl?.startsWith("https://") || !urls.length) throw new Error("Usage: node scripts/try-many.mjs <https backend url> <github url> ...");
process.env.AWS_REGION ??= "us-east-1";
const admin = createServerAdmin({ baseUrl: `${backendUrl}/auth`, awsCredentialsProvider: fromNodeProviderChain() });
const client = createDataClient(backendUrl);
const dir = mkdtempSync(join(tmpdir(), "codetrail-many-"));
let userId;
try {
  const created = await admin.createUser({ email: `many-${Date.now()}@example.com`, password: randomBytes(18).toString("base64url"), name: "Many trial", data: { emailVerified: true } });
  if (created.error) throw new Error(created.error.message);
  userId = (created.data.user ?? created.data).id;
  for (const url of urls) {
    const job = must(await client.from("jobs").insert({ owner_id: userId, type: "import_repo", input: { url } }).select("id").single(), "job");
    const started = Date.now();
    let outcome;
    try {
      outcome = await processJob({ client, storage: createStorage({ localDir: dir }), jobId: job.id, log: { error() {}, warn() {} } });
    } catch (error) {
      outcome = { status: "crashed", error: String(error.message).slice(0, 160) };
    }
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    const row = must(await client.from("jobs").select("status,error,result").eq("id", job.id).single(), "read");
    if (row.status !== "succeeded") {
      console.log(`FAIL  ${url}  ${seconds}s  ${row.error ?? outcome.error ?? outcome.status}`);
      continue;
    }
    const r = row.result;
    const sid = r.snapshot_id;
    const levels = {};
    for (const level of ["deep", "symbols", "file"]) levels[level] = (await client.from("snapshot_files").select("id", { count: "exact", head: true }).eq("snapshot_id", sid).eq("support_level", level)).count;
    const low = (await client.from("symbol_edges").select("id", { count: "exact", head: true }).eq("snapshot_id", sid).eq("confidence", "low")).count;
    console.log(`OK    ${url}  ${seconds}s  files ${r.files} (deep ${levels.deep}, symbols ${levels.symbols}, any ${levels.file})  symbols ${r.symbols}  links ${r.links} (low ${low})  skipped ${r.skipped}`);
  }
} finally {
  if (userId) await admin.deleteUser({ userId });
  rmSync(dir, { recursive: true, force: true });
  console.log("cleaned up");
}