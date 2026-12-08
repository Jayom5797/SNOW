// Dev tool: runs one real import against a backend, as a temporary user, then cleans up.
// It signs requests with your AWS login (AWS_PROFILE) and keeps imported files on local disk.
//   AWS_PROFILE=codenarrate node scripts/try-import.mjs <backend-url> <github-url>
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";
import { createDataClient, must } from "../src/data.js";
import { processJob } from "../src/process-job.js";
import { createStorage } from "../src/storage.js";

const [backendUrl, githubUrl] = process.argv.slice(2);
if (!backendUrl?.startsWith("https://") || !githubUrl) throw new Error("Usage: node scripts/try-import.mjs <https backend url> <github url>");
process.env.AWS_REGION ??= "us-east-1";

const admin = createServerAdmin({ baseUrl: `${backendUrl}/auth`, awsCredentialsProvider: fromNodeProviderChain() });
const client = createDataClient(backendUrl);
const dir = mkdtempSync(join(tmpdir(), "codetrail-try-"));
const email = `import-trial-${Date.now()}@example.com`;
let userId;
try {
  const created = await admin.createUser({ email, password: randomBytes(18).toString("base64url"), name: "Import trial", data: { emailVerified: true } });
  if (created.error) throw new Error(`createUser: ${created.error.message}`);
  userId = (created.data.user ?? created.data).id;

  const job = must(await client.from("jobs").insert({ owner_id: userId, type: "import_repo", input: { url: githubUrl } }).select("id").single(), "create job");
  const started = Date.now();
  const outcome = await processJob({ client, storage: createStorage({ localDir: dir }), jobId: job.id });
  console.log("outcome", JSON.stringify(outcome));
  console.log("seconds", ((Date.now() - started) / 1000).toFixed(1));

  const row = must(await client.from("jobs").select("status,progress,message,error,result").eq("id", job.id).single(), "read job");
  console.log("job", JSON.stringify(row));
  const snapshotId = row.result?.snapshot_id;
  if (snapshotId) {
    const count = async (table) => (await client.from(table).select("id", { count: "exact", head: true }).eq("snapshot_id", snapshotId)).count;
    console.log("rows", JSON.stringify({ files: await count("snapshot_files"), symbols: await count("symbols"), edges: await count("symbol_edges") }));
    const symbols = must(await client.from("symbols").select("qualified_name,kind,start_line,end_line").eq("snapshot_id", snapshotId).neq("kind", "module").order("qualified_name").limit(12), "symbols");
    console.log("sample symbols", symbols.map((s) => `${s.kind} ${s.qualified_name} ${s.start_line}-${s.end_line}`));
    const edges = must(await client.from("symbol_edges").select("kind,line,from:symbols!from_symbol_id(qualified_name),to:symbols!to_symbol_id(qualified_name)").eq("snapshot_id", snapshotId).limit(40), "edges");
    console.log("sample links", edges.map((e) => `${e.kind} ${e.from.qualified_name} -> ${e.to.qualified_name} (line ${e.line})`));
  }
} finally {
  if (userId) await admin.deleteUser({ userId });
  rmSync(dir, { recursive: true, force: true });
  console.log("cleaned up the temporary user and files");
}