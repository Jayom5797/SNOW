import { randomBytes } from "node:crypto";
// Access-rule tests for agent runs, steps and suggestions against the LOCAL Amplify backend.
// Run with the local stack up: `aws amplifygen3 local run`, then `node test/agents.local.js`.
// The worker writes these rows as service_role. A signed-in user may only read their own, and may
// only change the decision (status) of their own suggestions.
import { readFileSync } from "node:fs";
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
const local = JSON.parse(readFileSync(new URL("../../amplify.local.json", import.meta.url), "utf8")).local;
const url = local?.endpoint;
if (!url || !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url)) throw new Error(`Refusing to run: ${url} is not a local backend.`);
const KEY = "hpk_v1.local";
process.env.AWS_REGION ??= "us-east-1";
const admin = createServerAdmin({ baseUrl: `${url}/auth` });
const service = createClient(url, undefined, { awsCredentialsProvider: async () => ({ accessKeyId: "local", secretAccessKey: "local" }) });
const run = Date.now();
const results = [];
const createdUsers = [];
function check(name, pass, detail = "") {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}
async function makeUser(label) {
  const email = `agents-${label}-${run}@example.test`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Agents ${label}`, data: { emailVerified: true } });
  if (error) throw new Error(`createUser ${label}: ${error.message}`);
  createdUsers.push(data.user ?? data);
  const client = createClient(url, KEY);
  const signIn = await client.auth.signIn.email({ email, password });
  if (signIn.error) throw new Error(`signIn ${label}: ${signIn.error.message}`);
  return { client, id: (data.user ?? data).id };
}
const must = (result, what) => {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  return result.data;
};
const proposal = { name: "Upload flow", nodes: [{ key: "n1", label: "Upload", references: [] }], edges: [] };
try {
  const a = await makeUser("a");
  const b = await makeUser("b");
  const anon = createClient(url, KEY);
  const repo = must(await service.from("repositories").insert({ owner_id: a.id, github_owner: "agents", github_name: `a-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: a.id, commit_sha: "a".repeat(40), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const job = must(await service.from("jobs").insert({ owner_id: a.id, type: "run_agent", input: { agent: "tour_builder" } }).select("id").single(), "job");
  const base = { owner_id: a.id, job_id: job.id, agent: "tour_builder", repository_id: repo.id, snapshot_id: snap.id, goal: "Explain the upload", model: "test-model", limits: { maxSteps: 20 } };
  const agentRun = must(await service.from("agent_runs").insert(base).select("id").single(), "run");
  must(await service.from("agent_steps").insert([{ run_id: agentRun.id, owner_id: a.id, step_no: 1, kind: "model" }, { run_id: agentRun.id, owner_id: a.id, step_no: 2, kind: "tool", tool: "list_files", input: "{}", output: "[]" }]), "steps");
  const suggestion = must(await service.from("agent_suggestions").insert({ run_id: agentRun.id, owner_id: a.id, target: "diagram", title: "Upload flow", proposal }).select("id").single(), "suggestion");

  // Reading ---------------------------------------------------------------------------------------------------
  check("The owner reads their run", (await a.client.from("agent_runs").select("id,status").eq("id", agentRun.id)).data?.[0]?.status === "running");
  check("The owner reads their steps in order", (await a.client.from("agent_steps").select("step_no").eq("run_id", agentRun.id).order("step_no")).data?.map((r) => r.step_no).join() === "1,2");
  check("The owner reads their suggestion", (await a.client.from("agent_suggestions").select("status").eq("id", suggestion.id)).data?.[0]?.status === "pending");
  for (const table of ["agent_runs", "agent_steps", "agent_suggestions"]) {
    const other = await b.client.from(table).select("id");
    check(`Another user sees no rows of ${table}`, !other.error && other.data.length === 0, other.error?.message);
    const nobody = await anon.from(table).select("id");
    check(`A signed-out visitor cannot read ${table}`, Boolean(nobody.error) || nobody.data.length === 0, nobody.error?.code);
  }

  // Writing: nobody but the worker ---------------------------------------------------------------------------------------
  const forged = await a.client.from("agent_runs").insert({ ...base, job_id: undefined }).select("id");
  check("The owner cannot create a run", Boolean(forged.error), forged.error?.code);
  const edit = await a.client.from("agent_runs").update({ status: "succeeded" }).eq("id", agentRun.id).select("id");
  check("The owner cannot change a run", Boolean(edit.error) || edit.data.length === 0, edit.error?.code);
  const removeRun = await a.client.from("agent_runs").delete().eq("id", agentRun.id).select("id");
  check("The owner cannot delete a run", Boolean(removeRun.error) || removeRun.data.length === 0, removeRun.error?.code);
  const stepWrite = await a.client.from("agent_steps").insert({ run_id: agentRun.id, owner_id: a.id, step_no: 9, kind: "model" }).select("id");
  check("The owner cannot add or change steps", Boolean(stepWrite.error), stepWrite.error?.code);
  const stepEdit = await a.client.from("agent_steps").update({ output: "changed" }).eq("run_id", agentRun.id).select("id");
  check("The owner cannot edit a step's record", Boolean(stepEdit.error) || stepEdit.data.length === 0, stepEdit.error?.code);
  const fakeSuggestion = await a.client.from("agent_suggestions").insert({ run_id: agentRun.id, owner_id: a.id, target: "diagram", title: "Made up", proposal }).select("id");
  check("The owner cannot invent a suggestion", Boolean(fakeSuggestion.error), fakeSuggestion.error?.code);
  const deleteSuggestion = await a.client.from("agent_suggestions").delete().eq("id", suggestion.id).select("id");
  check("The owner cannot delete a suggestion", Boolean(deleteSuggestion.error) || deleteSuggestion.data.length === 0, deleteSuggestion.error?.code);

  // The decision ----------------------------------------------------------------------------------------------------------
  const otherDecides = await b.client.from("agent_suggestions").update({ status: "accepted" }).eq("id", suggestion.id).select("id");
  check("Another user cannot decide my suggestion", !otherDecides.error ? otherDecides.data.length === 0 : true);
  const rewrite = await a.client.from("agent_suggestions").update({ proposal: { name: "Changed", nodes: [], edges: [] } }).eq("id", suggestion.id).select("id");
  check("The owner cannot rewrite the proposal", Boolean(rewrite.error) || rewrite.data.length === 0, rewrite.error?.code);
  const retitle = await a.client.from("agent_suggestions").update({ title: "Other" }).eq("id", suggestion.id).select("id");
  check("The owner cannot retitle a suggestion", Boolean(retitle.error) || retitle.data.length === 0, retitle.error?.code);
  const bad = await a.client.from("agent_suggestions").update({ status: "approved" }).eq("id", suggestion.id).select("id");
  check("A made-up status is refused", Boolean(bad.error) || bad.data.length === 0);
  const move = await a.client.from("agent_suggestions").update({ owner_id: b.id }).eq("id", suggestion.id).select("id");
  check("A suggestion cannot be handed to someone else", Boolean(move.error) || move.data.length === 0, move.error?.code);
  const accept = await a.client.from("agent_suggestions").update({ status: "accepted" }).eq("id", suggestion.id).select("status").single();
  check("The owner accepts their suggestion", accept.data?.status === "accepted", accept.error?.message);
  const stored = must(await service.from("agent_suggestions").select("title,proposal,status").eq("id", suggestion.id).single(), "reread");
  check("Only the status changed", stored.title === "Upload flow" && stored.proposal.name === "Upload flow" && stored.status === "accepted");

  // What the database itself insists on ----------------------------------------------------------------------------------------
  const job2 = must(await service.from("jobs").insert({ owner_id: a.id, type: "run_agent", input: {} }).select("id").single(), "job 2");
  check("A run needs a goal", Boolean((await service.from("agent_runs").insert({ ...base, job_id: job2.id, goal: "   " })).error));
  check("A run needs a known agent", Boolean((await service.from("agent_runs").insert({ ...base, job_id: job2.id, agent: "root" })).error));
  check("One job has at most one run", Boolean((await service.from("agent_runs").insert(base)).error));
  check("A suggestion's proposal must be an object", Boolean((await service.from("agent_suggestions").insert({ run_id: agentRun.id, owner_id: a.id, target: "diagram", title: "x", proposal: [] })).error));
  check("A step's record is limited to 4000 characters", Boolean((await service.from("agent_steps").insert({ run_id: agentRun.id, owner_id: a.id, step_no: 3, kind: "tool", output: "x".repeat(4001) })).error));

  // Deleting the account removes everything ------------------------------------------------------------------------------------------
  const gone = await admin.deleteUser({ userId: a.id });
  const left = await Promise.all(["agent_runs", "agent_steps", "agent_suggestions"].map(async (t) => (await service.from(t).select("id").eq("owner_id", a.id)).data?.length ?? -1));
  check("Deleting the account removes its runs, steps and suggestions", !gone.error && left.every((n) => n === 0), left.join());
} catch (error) {
  check("Agent access test completed", false, String(error.message).slice(0, 300));
} finally {
  let removed = 0;
  for (const user of createdUsers) {
    const done = await admin.deleteUser({ userId: user.id });
    if (!done.error) removed += 1;
  }
  const failed = results.filter((r) => !r.pass).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed. Deleted ${removed} test users.`);
  process.exitCode = failed ? 1 : 0;
}