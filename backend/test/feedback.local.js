import { randomBytes } from "node:crypto";
// Access test for feedback pins, LOCAL stack only. A viewer without an account can pin a short comment to a scene of a
// published tour; only the tour's owner can read, resolve or delete pins; the rules and limits hold.
// Run with the local stack up:  node test/feedback.local.js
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
  const email = `feedback-${label}-${run}@example.test`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Feedback ${label}`, data: { emailVerified: true } });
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
const refused = (result, code) => Boolean(result.error) && new RegExp(code).test(result.error.message ?? "");
const sha = (n) => String(n).padStart(40, "0");

try {
  const a = await makeUser("a");
  const b = await makeUser("b");
  const anon = createClient(url, KEY);
  const repo = must(await service.from("repositories").insert({ owner_id: a.id, github_owner: "feedback", github_name: `a-${run}` }).select("id").single(), "repo");
  must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: a.id, commit_sha: sha(3), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const tourId = must(await a.client.rpc("create_tour", { p_repository_id: repo.id, p_title: "Feedback tour" }), "create tour");
  const slug = must(await a.client.from("tours").select("slug").eq("id", tourId).single(), "slug").slug;
  const scene = (key, title) => ({ key, title, notes: "", recording: null, diagram_id: null, highlights: [], duration_ms: 4000 });
  must(await a.client.from("tour_drafts").update({ content: { schema: 2, scenes: [scene("scene-1", "One"), scene("scene-2", "Two")] } }).eq("tour_id", tourId).select("revision").single(), "draft");
  const pin = (client, over = {}) => client.rpc("add_feedback_pin", { p_slug: slug, p_version: 1, p_scene_key: "scene-1", p_at_ms: 42000, p_body: "This is confusing here.", p_name: null, ...over });

  // Before publishing -------------------------------------------------------------------------------------------------
  check("A tour that was never published takes no pins", refused(await pin(anon), "tour_not_found"));
  must(await a.client.rpc("publish_tour", { p_tour_id: tourId, p_visibility: "unlisted" }), "publish");

  // A viewer with no account ------------------------------------------------------------------------------------------------
  const first = await pin(anon, { p_body: "  This is confusing here.  ", p_name: "  Sam  " });
  check("A signed-out viewer can pin a comment on a published tour", !first.error && Boolean(first.data?.id), first.error?.message);
  const stored = must(await service.from("feedback_pins").select("*").eq("tour_id", tourId), "read pins");
  check("The pin is stored for the tour's owner with the version, scene, time and trimmed text", stored.length === 1 && stored[0].owner_id === a.id && stored[0].version === 1 && stored[0].scene_key === "scene-1" && stored[0].at_ms === 42000 && stored[0].body === "This is confusing here." && stored[0].author_name === "Sam" && stored[0].resolved_at === null);
  const noName = await pin(anon, { p_name: "   " });
  check("A blank name is stored as no name", !noName.error && must(await service.from("feedback_pins").select("author_name").eq("id", noName.data.id).single(), "name").author_name === null);

  // Refusals ---------------------------------------------------------------------------------------------------------------------
  check("A version that does not exist is refused", refused(await pin(anon, { p_version: 2 }), "tour_not_found"));
  check("A wrong slug is refused the same way as a private tour", refused(await anon.rpc("add_feedback_pin", { p_slug: "000000000000", p_version: 1, p_scene_key: "scene-1", p_at_ms: 0, p_body: "x", p_name: null }), "tour_not_found"));
  check("A scene that is not in that version is refused", refused(await pin(anon, { p_scene_key: "scene-9" }), "scene_not_found"));
  check("An empty comment is refused", refused(await pin(anon, { p_body: "   " }), "bad_body"));
  check("A comment over 500 characters is refused", refused(await pin(anon, { p_body: "x".repeat(501) }), "bad_body"));
  check("A comment of exactly 500 characters is accepted", !(await pin(anon, { p_body: "x".repeat(500), p_at_ms: 1 })).error);
  check("A name over 60 characters is refused", refused(await pin(anon, { p_name: "n".repeat(61) }), "bad_name"));
  check("A time before the start is refused", refused(await pin(anon, { p_at_ms: -1 }), "bad_time"));
  check("A time over an hour is refused", refused(await pin(anon, { p_at_ms: 3600001 }), "bad_time"));
  const html = await pin(anon, { p_body: "<script>alert(1)</script>", p_at_ms: 2 });
  check("Markup is kept as plain text, not interpreted", !html.error && must(await service.from("feedback_pins").select("body").eq("id", html.data.id).single(), "html").body === "<script>alert(1)</script>");

  // The table itself ------------------------------------------------------------------------------------------------------------------
  const anonRead = await anon.from("feedback_pins").select("id");
  check("A signed-out visitor cannot read pins", Boolean(anonRead.error) || anonRead.data.length === 0);
  check("A signed-out visitor cannot insert a pin straight into the table", Boolean((await anon.from("feedback_pins").insert({ tour_id: tourId, owner_id: a.id, version: 1, scene_key: "scene-1", at_ms: 1, body: "direct" })).error));
  const bRead = await b.client.from("feedback_pins").select("id");
  check("Another signed-in user cannot read the owner's pins", !bRead.error && bRead.data.length === 0);
  check("A signed-in user cannot insert a pin straight into the table either", Boolean((await a.client.from("feedback_pins").insert({ tour_id: tourId, owner_id: a.id, version: 1, scene_key: "scene-1", at_ms: 1, body: "direct" })).error));
  const mine = must(await a.client.from("feedback_pins").select("id,body,resolved_at").order("created_at", { ascending: true }), "owner reads");
  check("The owner reads all of their pins", mine.length === 4 && mine[0].body === "This is confusing here.");

  // Resolving and deleting ------------------------------------------------------------------------------------------------------------------
  const target = mine[0].id;
  const bResolve = await b.client.from("feedback_pins").update({ resolved_at: new Date().toISOString() }).eq("id", target).select();
  check("Another user cannot resolve a pin", !bResolve.error && bResolve.data.length === 0);
  const resolved = await a.client.from("feedback_pins").update({ resolved_at: new Date().toISOString() }).eq("id", target).select("resolved_at");
  check("The owner can mark a pin resolved", !resolved.error && resolved.data.length === 1 && Boolean(resolved.data[0].resolved_at));
  const reopened = await a.client.from("feedback_pins").update({ resolved_at: null }).eq("id", target).select("resolved_at");
  check("And open it again", !reopened.error && reopened.data[0].resolved_at === null);
  check("The owner cannot rewrite what a viewer wrote", Boolean((await a.client.from("feedback_pins").update({ body: "changed" }).eq("id", target).select()).error));
  const bDelete = await b.client.from("feedback_pins").delete().eq("id", target).select();
  check("Another user cannot delete a pin", !bDelete.error && bDelete.data.length === 0);
  const aDelete = await a.client.from("feedback_pins").delete().eq("id", target).select();
  check("The owner can delete a pin", !aDelete.error && aDelete.data.length === 1);

  // Limits -----------------------------------------------------------------------------------------------------------------------------------------------
  const recent = must(await service.from("feedback_pins").select("id").eq("tour_id", tourId).gt("created_at", new Date(Date.now() - 60000).toISOString()), "recent").length;
  let last = null;
  for (let i = recent; i < 12; i += 1) last = await pin(anon, { p_body: `burst ${i}`, p_at_ms: i });
  check("Twelve pins arrive within a minute", last === null || !last.error, last?.error?.message);
  check("The thirteenth within the minute is told to slow down", refused(await pin(anon, { p_body: "one too many" }), "slow_down"));
  // Fill the tour to 300 with older pins, so only the total limit can refuse.
  const have = must(await service.from("feedback_pins").select("id").eq("tour_id", tourId), "count").length;
  const old = new Date(Date.now() - 3600000).toISOString();
  const rows = Array.from({ length: 300 - have }, (_, i) => ({ tour_id: tourId, owner_id: a.id, version: 1, scene_key: "scene-2", at_ms: i, body: `old ${i}`, created_at: old }));
  for (let i = 0; i < rows.length; i += 100) must(await service.from("feedback_pins").insert(rows.slice(i, i + 100)), "fill");
  await new Promise((resolve) => setTimeout(resolve, 100));
  const burst = must(await service.from("feedback_pins").select("id").eq("tour_id", tourId).gt("created_at", new Date(Date.now() - 60000).toISOString()), "burst").length;
  check("A tour with 300 pins takes no more", refused(await pin(anon, { p_body: "past the cap" }), burst >= 12 ? "slow_down|too_many_pins" : "too_many_pins"));

  // Stop sharing, and cleanup -------------------------------------------------------------------------------------------------------------------------------
  must(await a.client.from("tours").update({ visibility: "private" }).eq("id", tourId).select("id").single(), "stop sharing");
  check("A tour that is no longer shared takes no pins", refused(await pin(anon), "tour_not_found"));
  must(await a.client.from("tours").delete().eq("id", tourId).select("id"), "delete tour");
  check("Deleting the tour deletes its pins", must(await service.from("feedback_pins").select("id").eq("tour_id", tourId), "after delete").length === 0);
} catch (error) {
  console.error(error);
  check("The test ran to the end", false, String(error.message ?? error).slice(0, 200));
} finally {
  for (const user of createdUsers) await admin.deleteUser({ userId: user.id }).catch(() => {});
}
const failed = results.filter((item) => !item.pass).length;
console.log(`\n${results.length - failed} passed, ${failed} failed. Deleted ${createdUsers.length} test users.`);
process.exit(failed ? 1 : 0);
