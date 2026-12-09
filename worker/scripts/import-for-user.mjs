// Dev tool: imports a public GitHub repository into an EXISTING account through the deployed
// worker, the same way the dashboard would (a job row for that user, then the trigger file).
//   AWS_PROFILE=codenarrate node scripts/import-for-user.mjs <backend-url> <bucket> <account email> <github url>
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";
import { createDataClient, must } from "../src/data.js";
import { parseRepositoryUrl } from "../src/github.js";

const [backendUrl, bucket, email, githubUrl] = process.argv.slice(2);
if (!backendUrl?.startsWith("https://") || !bucket || !email || !githubUrl) throw new Error("Usage: node scripts/import-for-user.mjs <backend url> <bucket> <account email> <github url>");
process.env.AWS_REGION ??= "us-east-1";
const repository = parseRepositoryUrl(githubUrl);
if (!repository) throw new Error("That is not a GitHub repository address.");
const admin = createServerAdmin({ baseUrl: `${backendUrl}/auth`, awsCredentialsProvider: fromNodeProviderChain() });
const client = createDataClient(backendUrl);
const s3 = new S3Client({ region: "us-east-1" });
const found = await admin.listUsers({ search: { field: "email", value: email } });
const user = (found.data?.users ?? []).find((candidate) => candidate.email === email);
if (!user) throw new Error(`No account with the email ${email}.`);
const job = must(await client.from("jobs").insert({ owner_id: user.id, type: "import_repo", input: { url: `https://github.com/${repository.owner}/${repository.name}`, owner: repository.owner, name: repository.name } }).select("id").single(), "create the job");
await s3.send(new PutObjectCommand({ Bucket: bucket, Key: `jobs/${job.id}.json`, Body: JSON.stringify({ jobId: job.id }) }));
let row;
for (let i = 0; i < 90; i += 1) {
  await new Promise((resolve) => setTimeout(resolve, 2000));
  row = must(await client.from("jobs").select("status,progress,message,error,result").eq("id", job.id).single(), "read the job");
  process.stdout.write(`${row.status} ${row.progress}% ${row.message ?? ""}\n`);
  if (["succeeded", "failed", "cancelled"].includes(row.status)) break;
}
console.log("final", JSON.stringify(row));
if (row?.status !== "succeeded") process.exitCode = 1;
