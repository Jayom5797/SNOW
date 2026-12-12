import { randomBytes } from "node:crypto";
// Access-rule tests against the LOCAL Amplify backend.
// Run with the local stack up: `aws amplifygen3 local run`, then `npm run test:rls`.
// It creates two temporary users, checks what each one and a signed-out visitor
// can read and write, deletes every row it created, and deletes the users.
import { readFileSync } from "node:fs";
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";

const local = JSON.parse(readFileSync(new URL("../../amplify.local.json", import.meta.url), "utf8"));
const url = local.local?.endpoint;
if (!url || !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url)) {
  throw new Error(`Refusing to run: ${url} is not a local backend.`);
}
const KEY = "hpk_v1.local";
process.env.AWS_REGION ??= "us-east-1";

const admin = createServerAdmin({ baseUrl: `${url}/auth` });
const run = Date.now();
const results = [];
const createdUsers = [];
const createdRepos = [];

function check(name, pass, detail = "") {
  results.push({ name, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

async function makeUser(label) {
  const email = `rls-${label}-${run}@example.test`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({
    email,
    password,
    name: `RLS ${label}`,
    data: { emailVerified: true },
  });
  if (error) throw new Error(`createUser ${label}: ${error.message}`);
  createdUsers.push(data.user ?? data);
  const client = createClient(url, KEY);
  const signIn = await client.auth.signIn.email({ email, password });
  if (signIn.error) throw new Error(`signIn ${label}: ${signIn.error.message}`);
  return { client, id: (data.user ?? data).id };
}

try {
  const a = await makeUser("a");
  const b = await makeUser("b");
  const anon = createClient(url, KEY);

  // Repositories
  const repo = await a.client
    .from("repositories")
    .insert({ github_owner: "rls-test", github_name: `repo-${run}` })
    .select()
    .single();
  check("A creates a repository", !repo.error && repo.data?.owner_id === a.id, repo.error?.message);
  if (repo.data) createdRepos.push(repo.data.id);

  const aReads = await a.client.from("repositories").select("id").eq("id", repo.data?.id);
  check("A reads its own repository", aReads.data?.length === 1, aReads.error?.message);

  const bReads = await b.client.from("repositories").select("id").eq("id", repo.data?.id);
  check("B cannot read A's repository", !bReads.error && bReads.data?.length === 0);

  const bUpdates = await b.client
    .from("repositories")
    .update({ default_branch: "hijacked" })
    .eq("id", repo.data?.id)
    .select();
  check("B cannot update A's repository", !bUpdates.error && bUpdates.data?.length === 0);

  const bDeletes = await b.client.from("repositories").delete().eq("id", repo.data?.id).select();
  check("B cannot delete A's repository", !bDeletes.error && bDeletes.data?.length === 0);

  const forged = await b.client
    .from("repositories")
    .insert({ github_owner: "rls-test", github_name: `forged-${run}`, owner_id: a.id })
    .select();
  check("B cannot create a repository owned by A", Boolean(forged.error), forged.error?.code);
  if (forged.data?.[0]) createdRepos.push(forged.data[0].id);

  const anonReads = await anon.from("repositories").select("id");
  check("Signed-out visitor cannot read repositories", Boolean(anonReads.error) || anonReads.data?.length === 0, anonReads.error?.code);

  // Worker-only tables
  const snapInsert = await a.client
    .from("snapshots")
    .insert({ repository_id: repo.data?.id, owner_id: a.id, commit_sha: "0".repeat(40) })
    .select();
  check("A cannot write snapshots (worker only)", Boolean(snapInsert.error), snapInsert.error?.code);

  // Jobs
  const job = await a.client
    .from("jobs")
    .insert({ type: "import_repo", input: { repository_id: repo.data?.id } })
    .select()
    .single();
  check("A creates a job that starts queued", !job.error && job.data?.status === "queued", job.error?.message);

  const forgedStatus = await a.client
    .from("jobs")
    .insert({ type: "import_repo", status: "succeeded", input: {} })
    .select();
  check("A cannot create a job with a chosen status", Boolean(forgedStatus.error), forgedStatus.error?.code);

  const bJob = await b.client.from("jobs").select("id").eq("id", job.data?.id);
  check("B cannot read A's job", !bJob.error && bJob.data?.length === 0);

  const fakeSuccess = await a.client.from("jobs").update({ status: "succeeded" }).eq("id", job.data?.id).select();
  check("A cannot mark its job succeeded", Boolean(fakeSuccess.error) || fakeSuccess.data?.length === 0, fakeSuccess.error?.code);

  const fakeProgress = await a.client.from("jobs").update({ progress: 100 }).eq("id", job.data?.id).select();
  check("A cannot change job progress", Boolean(fakeProgress.error), fakeProgress.error?.code);

  const cancel = await a.client.from("jobs").update({ status: "cancelled" }).eq("id", job.data?.id).select();
  check("A can cancel its queued job", cancel.data?.[0]?.status === "cancelled", cancel.error?.message);

  const reopen = await a.client.from("jobs").update({ status: "cancelled" }).eq("id", job.data?.id).select();
  check("A cannot change a job after it is cancelled", Boolean(reopen.error) || reopen.data?.length === 0, reopen.error?.code);
} catch (error) {
  check("Test run completed", false, error.message);
} finally {
  // Deleting a repository cascades to its jobs only through the owner, so delete
  // rows by key with a service_role client, then the users.
  const service = createClient(url, { awsCredentialsProvider: async () => ({ accessKeyId: "local", secretAccessKey: "local" }) });
  for (const id of createdRepos) await service.from("repositories").delete().eq("id", id);
  for (const user of createdUsers) {
    await service.from("jobs").delete().eq("owner_id", user.id);
    await admin.deleteUser({ userId: user.id });
  }
  const failed = results.filter((r) => !r.pass).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed. Cleaned up ${createdRepos.length} repositories and ${createdUsers.length} users.`);
  process.exitCode = failed ? 1 : 0;
}
