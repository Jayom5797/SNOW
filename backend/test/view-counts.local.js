import { randomBytes } from "node:crypto";
// Access test for the anonymous view counts of a published video, LOCAL stack only. A viewer without an account adds to the totals of an
// unlisted or public tour that has a version; nothing else is counted; the owner reads the totals of their own tours and nobody else reads
// anything; the rules and the cap hold.
// Run with the local stack up and the migration applied:  node test/view-counts.local.js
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
  const email = `viewcounts-${label}-${run}@example.test`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Counts ${label}`, data: { emailVerified: true } });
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
const sha = (n) => String(n).padStart(40, "0");
try {
  const a = await makeUser("a");
  const b = await makeUser("b");
  const anon = createClient(url, KEY);
  const repo = must(await service.from("repositories").insert({ owner_id: a.id, github_owner: "counts", github_name: `a-${run}` }).select("id").single(), "repo");
  must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: a.id, commit_sha: sha(5), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const tourId = must(await a.client.rpc("create_tour", { p_repository_id: repo.id, p_title: "Counted tour" }), "create tour");
  const slug = must(await a.client.from("tours").select("slug").eq("id", tourId).single(), "slug").slug;
  must(await a.client.from("tour_drafts").update({ content: { schema: 2, scenes: [{ key: "scene-1", title: "One", notes: "", recording: null, diagram_id: null, highlights: [], duration_ms: 4000 }] } }).eq("tour_id", tourId).select("revision").single(), "draft");
  const count = (client, kind, key = "all", n = 1, s = slug) => client.rpc("count_tour_view", { p_slug: s, p_kind: kind, p_key: key, p_n: n });
  const rows = async () => must(await service.from("tour_view_counts").select("kind,key,n").eq("tour_id", tourId), "read counts");
  const total = async (kind, key = "all") => (await rows()).filter((r) => r.kind === kind && r.key === key).reduce((sum, r) => sum + Number(r.n), 0);

  // A tour that was never published -----------------------------------------------------------------------------------
  const early = await count(anon, "view");
  check("Counting a tour that was never published is ignored without an error", !early.error && (await rows()).length === 0, early.error?.message);
  must(await a.client.rpc("publish_tour", { p_tour_id: tourId, p_visibility: "unlisted" }), "publish");

  // A viewer with no account ------------------------------------------------------------------------------------------------
  check("A signed-out viewer adds a view", !(await count(anon, "view")).error && (await total("view")) === 1);
  await count(anon, "view");
  await count(anon, "play");
  await count(anon, "finish");
  check("Views add up, and a play and a finish are counted", (await total("view")) === 2 && (await total("play")) === 1 && (await total("finish")) === 1);
  await count(anon, "seconds", "all", 41);
  await count(anon, "seconds", "all", 9);
  check("Seconds watched are added, not counted as one", (await total("seconds")) === 50);
  await count(anon, "leave", "3");
  await count(anon, "leave", "3");
  await count(anon, "leave", "9");
  check("Where viewers stopped is counted by tenth", (await total("leave", "3")) === 2 && (await total("leave", "9")) === 1);

  // Things that do not fit are ignored, never an error ------------------------------------------------------------------
  const before = JSON.stringify(await rows());
  const refusals = [
    count(anon, "email"),
    count(anon, "view", "3"),
    count(anon, "view", "all", 5),
    count(anon, "leave", "all"),
    count(anon, "leave", "10"),
    count(anon, "leave", "3", 2),
    count(anon, "seconds", "all", 0),
    count(anon, "seconds", "all", 7201),
    count(anon, "seconds", "all", -3),
    count(anon, "view", "all", 1, "000000000000"),
    count(anon, "view", "all", 1, `'; drop table public.tours; --`),
  ];
  const answers = await Promise.all(refusals);
  check("Unknown kinds, keys, sizes and slugs are ignored without an error", answers.every((answer) => !answer.error), answers.find((answer) => answer.error)?.error?.message);
  check("Nothing was added by those calls", JSON.stringify(await rows()) === before);

  // Who can read ------------------------------------------------------------------------------------------------------------------
  const asOwner = await a.client.from("tour_view_counts").select("kind,key,n").eq("tour_id", tourId);
  check("The owner reads the totals of their own tour", !asOwner.error && asOwner.data.length === JSON.parse(before).length && asOwner.data.length > 0, asOwner.error?.message);
  const asOther = await b.client.from("tour_view_counts").select("kind,key,n").eq("tour_id", tourId);
  check("Another signed-in person reads nothing of it", !asOther.error && asOther.data.length === 0, asOther.error?.message);
  const asAnon = await anon.from("tour_view_counts").select("kind,key,n").eq("tour_id", tourId);
  check("A viewer cannot read the totals", Boolean(asAnon.error) || asAnon.data.length === 0);
  const write = await a.client.from("tour_view_counts").insert({ tour_id: tourId, kind: "view", key: "all", n: 999 });
  check("Not even the owner can write a total directly", Boolean(write.error));
  const edit = await a.client.from("tour_view_counts").update({ n: 0 }).eq("tour_id", tourId).select("n");
  check("Nor change one", Boolean(edit.error) || (edit.data ?? []).length === 0);
  const wipe = await a.client.from("tour_view_counts").delete().eq("tour_id", tourId).select("n");
  check("Nor delete one", Boolean(wipe.error) || (wipe.data ?? []).length === 0);

  // The cap ------------------------------------------------------------------------------------------------------------------------
  must(await service.from("tour_view_counts").update({ n: 999999999 }).eq("tour_id", tourId).eq("kind", "play").select("n"), "set near the cap");
  await count(anon, "play");
  await count(anon, "play");
  check("A count stops growing at its cap", (await total("play")) === 1000000000);

  // After the tour is made private, and after it is deleted ------------------------------------------------------------------
  const countBefore = (await rows()).length;
  must(await a.client.from("tours").update({ visibility: "private" }).eq("id", tourId).select("id"), "make private");
  const viewsBefore = await total("view");
  await count(anon, "view");
  check("A tour that was made private is no longer counted", (await total("view")) === viewsBefore && (await rows()).length === countBefore);
  must(await a.client.from("tours").delete().eq("id", tourId).select("id"), "delete tour");
  check("Deleting the tour deletes its totals", (await rows()).length === 0);
} catch (error) {
  console.error("ERROR", error.message);
  check("The test completed", false, error.message);
} finally {
  for (const user of createdUsers) await admin.deleteUser({ userId: user.id }).catch(() => {});
}
const failed = results.filter((result) => !result.pass);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed.`);
process.exit(failed.length === 0 ? 0 : 1);
