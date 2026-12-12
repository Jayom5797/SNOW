import { randomBytes } from "node:crypto";
// Access-rule tests for tours and drafts against the LOCAL Amplify backend.
// Run with the local stack up: `aws amplifygen3 local run`, then `npm run test:tours -w backend`.
// It creates two temporary users, a repository and a finished snapshot for the first one (as
// the worker would), checks what each user and a signed-out visitor can do, and cleans up.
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
const service = createClient(url, undefined, { awsCredentialsProvider: async () => ({ accessKeyId: "local", secretAccessKey: "local" }) });
const run = Date.now();
const results = [];
const createdUsers = [];

function check(name, pass, detail = "") {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

async function makeUser(label) {
  const email = `tours-${label}-${run}@example.test`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Tours ${label}`, data: { emailVerified: true } });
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

try {
  const a = await makeUser("a");
  const b = await makeUser("b");
  const anon = createClient(url, KEY);

  // What the worker would have created: A's repository with one finished snapshot, plus a
  // repository of B's and one unfinished snapshot of A's.
  const repoA = must(await service.from("repositories").insert({ owner_id: a.id, github_owner: "tours-test", github_name: `a-${run}` }).select("id").single(), "repo a");
  const repoB = must(await service.from("repositories").insert({ owner_id: b.id, github_owner: "tours-test", github_name: `b-${run}` }).select("id").single(), "repo b");
  const repoPending = must(await service.from("repositories").insert({ owner_id: a.id, github_owner: "tours-test", github_name: `pending-${run}` }).select("id").single(), "repo pending");
  const sha = (n) => String(n).padStart(40, "0");
  const snapOld = must(await service.from("snapshots").insert({ repository_id: repoA.id, owner_id: a.id, commit_sha: sha(1), status: "ready", completed_at: "2026-01-01T00:00:00Z" }).select("id").single(), "snap old");
  const snapNew = must(await service.from("snapshots").insert({ repository_id: repoA.id, owner_id: a.id, commit_sha: sha(2), status: "ready", completed_at: "2026-02-01T00:00:00Z" }).select("id").single(), "snap new");
  must(await service.from("snapshots").insert({ repository_id: repoPending.id, owner_id: a.id, commit_sha: sha(3), status: "importing" }), "snap pending");
  const snapB = must(await service.from("snapshots").insert({ repository_id: repoB.id, owner_id: b.id, commit_sha: sha(4), status: "ready", completed_at: "2026-01-01T00:00:00Z" }).select("id").single(), "snap b");

  // Creating a tour ---------------------------------------------------------------------------
  const created = await a.client.rpc("create_tour", { p_repository_id: repoA.id, p_title: "  First tour  " });
  const tourId = created.data;
  check("A creates a tour for their own repository", !created.error && typeof tourId === "string", created.error?.message);

  const tour = await a.client.from("tours").select("*").eq("id", tourId).single();
  check("The title is trimmed and the tour starts private", tour.data?.title === "First tour" && tour.data?.visibility === "private");
  check("The tour has a random share slug", /^[0-9a-f]{12}$/.test(tour.data?.slug ?? ""));

  const draft = await a.client.from("tour_drafts").select("*").eq("tour_id", tourId).single();
  check("The draft is pinned to the newest finished snapshot", draft.data?.snapshot_id === snapNew.id);
  check("A new draft is empty at revision 1", draft.data?.revision === 1 && draft.data?.content?.scenes?.length === 0);

  const twice = await a.client.from("tour_drafts").insert({ tour_id: tourId, snapshot_id: snapOld.id });
  check("A tour cannot get a second draft", Boolean(twice.error), twice.error?.code);

  const pending = await a.client.rpc("create_tour", { p_repository_id: repoPending.id, p_title: "No snapshot" });
  check("A repository with no finished import cannot get a tour", Boolean(pending.error) && /no_ready_snapshot/.test(pending.error?.message ?? ""), pending.error?.message);

  const stolen = await a.client.rpc("create_tour", { p_repository_id: repoB.id, p_title: "Not mine" });
  check("A cannot create a tour on B's repository", Boolean(stolen.error));

  const blank = await a.client.rpc("create_tour", { p_repository_id: repoA.id, p_title: "   " });
  check("An empty title is refused", Boolean(blank.error));
  const long = await a.client.rpc("create_tour", { p_repository_id: repoA.id, p_title: "x".repeat(121) });
  check("A title over 120 characters is refused", Boolean(long.error));

  // Privacy ------------------------------------------------------------------------------------
  const bList = await b.client.from("tours").select("id").eq("id", tourId);
  check("B cannot read A's tour", !bList.error && bList.data?.length === 0);
  const bDraft = await b.client.from("tour_drafts").select("id").eq("tour_id", tourId);
  check("B cannot read A's draft", !bDraft.error && bDraft.data?.length === 0);
  const anonList = await anon.from("tours").select("id").eq("id", tourId);
  check("A signed-out visitor cannot read tours", Boolean(anonList.error) || anonList.data?.length === 0, anonList.error?.code);
  const anonDraft = await anon.from("tour_drafts").select("id").eq("tour_id", tourId);
  check("A signed-out visitor cannot read drafts", Boolean(anonDraft.error) || anonDraft.data?.length === 0, anonDraft.error?.code);
  const anonCreate = await anon.rpc("create_tour", { p_repository_id: repoA.id, p_title: "anon" });
  check("A signed-out visitor cannot create a tour", Boolean(anonCreate.error), anonCreate.error?.code);

  const bUpdate = await b.client.from("tours").update({ title: "Hijacked" }).eq("id", tourId).select();
  check("B cannot rename A's tour", !bUpdate.error && bUpdate.data?.length === 0);
  const bDelete = await b.client.from("tours").delete().eq("id", tourId).select();
  check("B cannot delete A's tour", !bDelete.error && bDelete.data?.length === 0);
  const bSave = await b.client.from("tour_drafts").update({ content: { schema: 2, scenes: [] } }).eq("tour_id", tourId).select();
  check("B cannot save into A's draft", !bSave.error && bSave.data?.length === 0);
  const bOwnDraft = await b.client.from("tour_drafts").insert({ tour_id: tourId, snapshot_id: snapB.id });
  check("B cannot add a draft to A's tour", Boolean(bOwnDraft.error), bOwnDraft.error?.code);

  // What a creator can and cannot change ---------------------------------------------------------
  const rename = await a.client.from("tours").update({ title: "Renamed" }).eq("id", tourId).select("title").single();
  check("A renames their tour", rename.data?.title === "Renamed", rename.error?.message);
  const badRename = await a.client.from("tours").update({ title: "" }).eq("id", tourId);
  check("A cannot rename a tour to nothing", Boolean(badRename.error));
  const slug = await a.client.from("tours").update({ slug: "chosen" }).eq("id", tourId);
  check("A cannot choose the slug", Boolean(slug.error), slug.error?.code);
  const owner = await a.client.from("tours").update({ owner_id: b.id }).eq("id", tourId);
  check("A cannot give the tour to someone else", Boolean(owner.error), owner.error?.code);
  const repoMove = await a.client.from("tours").update({ repository_id: repoPending.id }).eq("id", tourId);
  check("A cannot move the tour to another repository", Boolean(repoMove.error), repoMove.error?.code);
  const vis = await a.client.from("tours").update({ visibility: "unlisted" }).eq("id", tourId).select("visibility").single();
  check("A can set visibility", vis.data?.visibility === "unlisted");
  const badVis = await a.client.from("tours").update({ visibility: "everyone" }).eq("id", tourId);
  check("An unknown visibility is refused", Boolean(badVis.error));
  const snapSwap = await a.client.from("tour_drafts").update({ snapshot_id: snapOld.id }).eq("tour_id", tourId);
  check("A cannot re-pin a draft to another snapshot", Boolean(snapSwap.error), snapSwap.error?.code);
  const revSet = await a.client.from("tour_drafts").update({ revision: 99 }).eq("tour_id", tourId);
  check("A cannot set the revision", Boolean(revSet.error), revSet.error?.code);

  // Saving ---------------------------------------------------------------------------------------
  const content1 = { schema: 2, scenes: [{ key: "intro", title: "Intro" }] };
  const save1 = await a.client.from("tour_drafts").update({ content: content1 }).eq("tour_id", tourId).eq("revision", 1).select("revision,content").single();
  check("Saving bumps the revision", save1.data?.revision === 2 && save1.data?.content?.scenes?.[0]?.key === "intro", save1.error?.message);

  const stale = await a.client.from("tour_drafts").update({ content: { schema: 2, scenes: [] } }).eq("tour_id", tourId).eq("revision", 1).select();
  check("Saving from a stale revision changes nothing", !stale.error && stale.data?.length === 0);
  const after = await a.client.from("tour_drafts").select("revision,content").eq("tour_id", tourId).single();
  check("The newer content survived the stale save", after.data?.revision === 2 && after.data?.content?.scenes?.length === 1);

  const bump = await a.client.from("tours").select("updated_at,created_at").eq("id", tourId).single();
  check("Saving moves the tour's updated time forward", new Date(bump.data?.updated_at) > new Date(bump.data?.created_at));

  const notObject = await a.client.from("tour_drafts").update({ content: [1, 2] }).eq("tour_id", tourId);
  check("Content that is not an object is refused", Boolean(notObject.error), notObject.error?.code);
  const wrongSchema = await a.client.from("tour_drafts").update({ content: { schema: 3, scenes: [] } }).eq("tour_id", tourId);
  check("An unknown schema version is refused", Boolean(wrongSchema.error), wrongSchema.error?.code);
  const noScenes = await a.client.from("tour_drafts").update({ content: { schema: 2 } }).eq("tour_id", tourId);
  check("Content with no scenes list is refused", Boolean(noScenes.error), noScenes.error?.code);
  const huge = await a.client.from("tour_drafts").update({ content: { schema: 2, scenes: [{ key: "x", notes: "y".repeat(600_000) }] } }).eq("tour_id", tourId);
  check("Content over 512 KB is refused", Boolean(huge.error), huge.error?.code);

  // Deleting -------------------------------------------------------------------------------------
  const gone = await a.client.from("tours").delete().eq("id", tourId).select("id");
  check("A deletes their tour", gone.data?.length === 1, gone.error?.message);
  const draftGone = await service.from("tour_drafts").select("id").eq("tour_id", tourId);
  check("Deleting a tour deletes its draft", draftGone.data?.length === 0);

  // Deleting a repository removes its tours too.
  const second = await a.client.rpc("create_tour", { p_repository_id: repoA.id, p_title: "Cascade" });
  must(await service.from("repositories").delete().eq("id", repoA.id), "delete repo");
  const cascaded = await service.from("tours").select("id").eq("id", second.data);
  check("Deleting a repository deletes its tours", cascaded.data?.length === 0);
} catch (error) {
  check("Test completed", false, String(error.message).split("\n")[0]);
} finally {
  // Rows hang off the users and repositories, so deleting the users removes everything.
  let removed = 0;
  for (const user of createdUsers) {
    const { error } = await admin.deleteUser({ userId: user.id });
    if (!error) removed += 1;
  }
  const failed = results.filter((result) => !result.pass).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed. Deleted ${removed} test users.`);
  process.exitCode = failed ? 1 : 0;
}
