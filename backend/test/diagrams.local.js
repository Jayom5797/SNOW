import { randomBytes } from "node:crypto";
// Access-rule tests for the diagram library against the LOCAL Amplify backend, plus a test of
// the data migration that moved format 1 drafts into the library.
// Run with the local stack up: `aws amplifygen3 local run`, then `npm run test:diagrams -w backend`.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import pg from "pg";
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";

const local = JSON.parse(readFileSync(new URL("../../amplify.local.json", import.meta.url), "utf8")).local;
const url = local?.endpoint;
if (!url || !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url)) throw new Error(`Refusing to run: ${url} is not a local backend.`);
const dbUrl = local.db_url;
if (!/@(localhost|127\.0\.0\.1):\d+\//.test(dbUrl ?? "")) throw new Error("Refusing to run: the database is not local.");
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
  const email = `diagrams-${label}-${run}@example.test`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Diagrams ${label}`, data: { emailVerified: true } });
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
// The local database container keeps its throwaway password in its environment.
function localDatabasePassword() {
  if (process.env.PGPASSWORD) return process.env.PGPASSWORD;
  const names = execFileSync("docker", ["ps", "--filter", "name=amplify_", "--format", "{{.Names}}"], { encoding: "utf8" }).split(/\r?\n/).filter((name) => name && !name.endsWith("_mailpit"));
  const env = execFileSync("docker", ["inspect", names[0], "--format", "{{range .Config.Env}}{{println .}}{{end}}"], { encoding: "utf8" });
  return /^POSTGRES_PASSWORD=(.*)$/m.exec(env)?.[1]?.trim() ?? "";
}
const node = (key, label = key) => ({ key, label, x: 1, y: 2, references: [] });
const sha = (n) => String(n).padStart(40, "0");

try {
  const a = await makeUser("a");
  const b = await makeUser("b");
  const anon = createClient(url, KEY);
  const repoA = must(await service.from("repositories").insert({ owner_id: a.id, github_owner: "diagrams-test", github_name: `a-${run}` }).select("id").single(), "repo a");
  const repoB = must(await service.from("repositories").insert({ owner_id: b.id, github_owner: "diagrams-test", github_name: `b-${run}` }).select("id").single(), "repo b");
  const repoNone = must(await service.from("repositories").insert({ owner_id: a.id, github_owner: "diagrams-test", github_name: `none-${run}` }).select("id").single(), "repo none");
  const snapOld = must(await service.from("snapshots").insert({ repository_id: repoA.id, owner_id: a.id, commit_sha: sha(1), status: "ready", completed_at: "2026-01-01T00:00:00Z" }).select("id").single(), "snap old");
  const snapNew = must(await service.from("snapshots").insert({ repository_id: repoA.id, owner_id: a.id, commit_sha: sha(2), status: "ready", completed_at: "2026-02-01T00:00:00Z" }).select("id").single(), "snap new");
  const snapB = must(await service.from("snapshots").insert({ repository_id: repoB.id, owner_id: b.id, commit_sha: sha(3), status: "ready", completed_at: "2026-01-01T00:00:00Z" }).select("id").single(), "snap b");

  // Creating ------------------------------------------------------------------------------------
  const created = await a.client.rpc("create_diagram", { p_repository_id: repoA.id, p_name: "  Upload flow  " });
  const id = created.data;
  check("A creates a diagram on their repository", !created.error && typeof id === "string", created.error?.message);
  const row = await a.client.from("diagrams").select("*").eq("id", id).single();
  check("The name is trimmed and the content starts empty", row.data?.name === "Upload flow" && row.data?.content?.nodes?.length === 0 && row.data?.content?.edges?.length === 0);
  check("It is pinned to the newest finished snapshot", row.data?.snapshot_id === snapNew.id);
  check("It starts at revision 1", row.data?.revision === 1);
  const withContent = await a.client.rpc("create_diagram", { p_repository_id: repoA.id, p_name: "Copy", p_content: { nodes: [node("a")], edges: [] } });
  check("A diagram can be created with content", !withContent.error, withContent.error?.message);
  const noSnap = await a.client.rpc("create_diagram", { p_repository_id: repoNone.id, p_name: "x" });
  check("A repository with no finished import cannot get a diagram", Boolean(noSnap.error) && /no_ready_snapshot/.test(noSnap.error?.message ?? ""), noSnap.error?.message);
  const stolen = await a.client.rpc("create_diagram", { p_repository_id: repoB.id, p_name: "Not mine" });
  check("A cannot create a diagram on B's repository", Boolean(stolen.error));
  const blank = await a.client.rpc("create_diagram", { p_repository_id: repoA.id, p_name: "   " });
  check("An empty name is refused", Boolean(blank.error));
  const longName = await a.client.rpc("create_diagram", { p_repository_id: repoA.id, p_name: "x".repeat(121) });
  check("A name over 120 characters is refused", Boolean(longName.error));
  const direct = await a.client.from("diagrams").insert({ repository_id: repoA.id, snapshot_id: snapOld.id, name: "Direct", content: { nodes: [], edges: [] } }).select("snapshot_id").single();
  check("A diagram can be inserted directly on an older snapshot of their own repository", direct.data?.snapshot_id === snapOld.id, direct.error?.message);
  const crossSnap = await a.client.from("diagrams").insert({ repository_id: repoA.id, snapshot_id: snapB.id, name: "Cross", content: { nodes: [], edges: [] } });
  check("A diagram cannot be pinned to another user's snapshot", Boolean(crossSnap.error), crossSnap.error?.code);
  const crossRepo = await a.client.from("diagrams").insert({ repository_id: repoA.id, snapshot_id: snapB.id, name: "Mismatch", content: { nodes: [], edges: [] } });
  check("A snapshot must belong to the diagram's repository", Boolean(crossRepo.error));
  const asB = await a.client.from("diagrams").insert({ owner_id: b.id, repository_id: repoA.id, snapshot_id: snapNew.id, name: "As B", content: { nodes: [], edges: [] } });
  check("A cannot create a diagram owned by B", Boolean(asB.error), asB.error?.code);

  // Content rules --------------------------------------------------------------------------------
  for (const [label, content] of [["an array", []], ["no nodes list", { edges: [] }], ["no edges list", { nodes: [] }], ["nodes that are not a list", { nodes: {}, edges: [] }]]) {
    const bad = await a.client.from("diagrams").update({ content }).eq("id", id);
    check(`Content that is ${label} is refused`, Boolean(bad.error), bad.error?.code);
  }
  const huge = await a.client.from("diagrams").update({ content: { nodes: [{ key: "x", label: "y".repeat(300_000) }], edges: [] } }).eq("id", id);
  check("Content over 256 KB is refused", Boolean(huge.error), huge.error?.code);

  // Privacy --------------------------------------------------------------------------------------
  const bRead = await b.client.from("diagrams").select("id").eq("id", id);
  check("B cannot read A's diagram", !bRead.error && bRead.data?.length === 0);
  const anonRead = await anon.from("diagrams").select("id").eq("id", id);
  check("A signed-out visitor cannot read diagrams", Boolean(anonRead.error) || anonRead.data?.length === 0, anonRead.error?.code);
  const bUpdate = await b.client.from("diagrams").update({ name: "Hijacked" }).eq("id", id).select();
  check("B cannot rename A's diagram", !bUpdate.error && bUpdate.data?.length === 0);
  const bDelete = await b.client.from("diagrams").delete().eq("id", id).select();
  check("B cannot delete A's diagram", !bDelete.error && bDelete.data?.length === 0);
  const anonCreate = await anon.rpc("create_diagram", { p_repository_id: repoA.id, p_name: "anon" });
  check("A signed-out visitor cannot create a diagram", Boolean(anonCreate.error), anonCreate.error?.code);

  // What the owner can change --------------------------------------------------------------------
  const save1 = await a.client.from("diagrams").update({ content: { nodes: [node("a"), node("b")], edges: [{ key: "e1", from: "a", to: "b" }] } }).eq("id", id).eq("revision", 1).select("revision,content").single();
  check("Saving bumps the revision", save1.data?.revision === 2 && save1.data?.content?.nodes?.length === 2, save1.error?.message);
  const stale = await a.client.from("diagrams").update({ content: { nodes: [], edges: [] } }).eq("id", id).eq("revision", 1).select();
  check("Saving from a stale revision changes nothing", !stale.error && stale.data?.length === 0);
  const rename = await a.client.from("diagrams").update({ name: "Renamed" }).eq("id", id).select("name,revision").single();
  check("A renames their diagram", rename.data?.name === "Renamed", rename.error?.message);
  check("A rename does not move the revision", rename.data?.revision === 2, `revision ${rename.data?.revision}`);
  for (const [label, patch] of [["the owner", { owner_id: b.id }], ["the repository", { repository_id: repoNone.id }], ["the snapshot", { snapshot_id: snapOld.id }], ["the revision", { revision: 99 }]]) {
    const bad = await a.client.from("diagrams").update(patch).eq("id", id);
    check(`A cannot change ${label}`, Boolean(bad.error), bad.error?.code);
  }

  // Usage count ------------------------------------------------------------------------------------
  const tourId = must(await a.client.rpc("create_tour", { p_repository_id: repoA.id, p_title: "Uses it" }), "create_tour");
  const use = (key) => ({ key, title: key, notes: "", recording: null, diagram_id: id, highlights: [] });
  must(await a.client.from("tour_drafts").update({ content: { schema: 2, scenes: [use("one"), use("two"), { key: "three", title: "three", notes: "", recording: null, diagram_id: null, highlights: [] }] } }).eq("tour_id", tourId), "save scenes");
  const usage = await a.client.rpc("diagram_usage", { p_diagram_id: id });
  check("diagram_usage counts the scenes that use a diagram", usage.data === 2, `${usage.data} ${usage.error?.message ?? ""}`);
  const unused = await a.client.rpc("diagram_usage", { p_diagram_id: withContent.data });
  check("An unused diagram has a usage of 0", unused.data === 0);
  const bUsage = await b.client.rpc("diagram_usage", { p_diagram_id: id });
  check("B sees no usage of A's diagram", bUsage.data === 0);

  // Limit and deleting ------------------------------------------------------------------------------
  const filler = Array.from({ length: 200 }, (_, i) => ({ owner_id: a.id, repository_id: repoNone.id, snapshot_id: snapNew.id, name: `f${i}`, content: { nodes: [], edges: [] } }));
  const seed = await service.from("diagrams").insert(filler.slice(0, 197).map((item) => ({ ...item, repository_id: repoA.id })));
  const existing = (await service.from("diagrams").select("id", { count: "exact", head: true }).eq("repository_id", repoA.id)).count;
  check("Diagrams can be added up to the limit", !seed.error && existing === 200, `${existing} rows; ${seed.error?.message ?? "ok"}`);
  const over = await a.client.rpc("create_diagram", { p_repository_id: repoA.id, p_name: "one too many" });
  check("A repository is limited to 200 diagrams", Boolean(over.error) && /too_many_diagrams/.test(over.error.message), `${existing} before; ${over.error?.message ?? "no error"}`);
  const gone = await a.client.from("diagrams").delete().eq("id", id).select("id");
  check("A deletes their diagram", gone.data?.length === 1, gone.error?.message);
  const snapDelete = await service.from("snapshots").delete().eq("id", snapOld.id);
  check("A snapshot that a diagram is pinned to cannot be deleted on its own", Boolean(snapDelete.error), snapDelete.error?.code);
  must(await service.from("repositories").delete().eq("id", repoA.id), "delete repo");
  const cascaded = await service.from("diagrams").select("id", { count: "exact", head: true }).eq("repository_id", repoA.id);
  check("Deleting a repository deletes its diagrams", cascaded.count === 0);

  // The data migration ---------------------------------------------------------------------------------
  // Re-runs the migration's own SQL inside a transaction that is rolled back: puts a format 1 draft
  // in place, runs the conversion block, and reads the result.
  const sql = readFileSync(new URL("../../migrations/20261209100000_create_diagrams.sql", import.meta.url), "utf8");
  const block = sql.slice(sql.indexOf("do $$"), sql.indexOf("$$;", sql.indexOf("do $$") + 5) + 3);
  const repoM = must(await service.from("repositories").insert({ owner_id: b.id, github_owner: "diagrams-test", github_name: `m-${run}` }).select("id").single(), "repo m");
  const snapM = must(await service.from("snapshots").insert({ repository_id: repoM.id, owner_id: b.id, commit_sha: sha(9), status: "ready", completed_at: "2026-03-01T00:00:00Z" }).select("id").single(), "snap m");
  const tourM = must(await b.client.rpc("create_tour", { p_repository_id: repoM.id, p_title: "Legacy" }), "tour m");
  const client = new pg.Client({ user: new URL(dbUrl).username, host: new URL(dbUrl).hostname, port: Number(new URL(dbUrl).port), database: new URL(dbUrl).pathname.slice(1), password: localDatabasePassword() });
  await client.connect();
  try {
    await client.query("begin");
    await client.query("alter table public.tour_drafts drop constraint tour_drafts_content_check");
    const legacy = {
      schema: 1,
      scenes: [
        { key: "s1", title: "Has a diagram", notes: "", recording: null, diagram: { nodes: [node("n1")], edges: [] }, highlights: [{ at_ms: 0, nodes: ["n1"], edges: [] }] },
        { key: "s2", title: "Empty diagram", notes: "", recording: null, diagram: { nodes: [], edges: [] }, highlights: [] },
        { key: "s3", title: "Already format 2", notes: "", recording: null, diagram_id: null, highlights: [] },
      ],
    };
    await client.query("update public.tour_drafts set content = $1 where tour_id = $2", [JSON.stringify(legacy), tourM]);
    await client.query(block);
    const converted = (await client.query("select content from public.tour_drafts where tour_id = $1", [tourM])).rows[0].content;
    const made = (await client.query("select id, name, owner_id, snapshot_id, content from public.diagrams where repository_id = $1", [repoM.id])).rows;
    check("The migration moves format 1 drafts to format 2", converted.schema === 2);
    check("A scene's diagram becomes a library diagram named after the scene", made.length === 1 && made[0].name === "Has a diagram" && made[0].content.nodes[0].key === "n1");
    check("The library diagram is owned by the draft's owner and pinned to its snapshot", made[0]?.owner_id === b.id && made[0]?.snapshot_id === snapM.id);
    check("The scene now points at it and no longer holds a copy", converted.scenes[0].diagram_id === made[0].id && !("diagram" in converted.scenes[0]));
    check("An empty diagram becomes no diagram", converted.scenes[1].diagram_id === null && !("diagram" in converted.scenes[1]));
    check("A scene already in format 2 is left alone", converted.scenes[2].diagram_id === null);
    check("Highlights are kept", converted.scenes[0].highlights.length === 1);
  } finally {
    await client.query("rollback").catch(() => {});
    await client.end();
  }
} catch (error) {
  check("Test completed", false, String(error.message).split("\n")[0]);
} finally {
  let removed = 0;
  for (const user of createdUsers) {
    const done = await admin.deleteUser({ userId: user.id });
    if (!done.error) removed += 1;
  }
  const failed = results.filter((result) => !result.pass).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed. Deleted ${removed} test users.`);
  process.exitCode = failed ? 1 : 0;
}
