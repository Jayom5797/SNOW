import { randomBytes } from "node:crypto";
// Access-rule tests for publishing against the LOCAL Amplify backend.
// Run with the local stack up: `aws amplifygen3 local run`, then `npm run test:versions -w backend`.
// It checks what the owner, another user and a signed-out visitor can do with tour versions:
// publishing, reading a published tour, immutability, and that a published version is a frozen copy.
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
  const email = `versions-${label}-${run}@example.test`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Versions ${label}`, data: { emailVerified: true } });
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
const node = (key, label, references = []) => ({ key, label, x: 0, y: 0, references });
const scene = (key, title, diagram_id, recordingId = null) => ({ key, title, notes: "private note", recording: recordingId ? { id: recordingId, duration_ms: 4000, kind: "audio" } : null, diagram_id, highlights: [] });

try {
  const a = await makeUser("a");
  const b = await makeUser("b");
  const anon = createClient(url, KEY);
  const repo = must(await service.from("repositories").insert({ owner_id: a.id, github_owner: "versions", github_name: `a-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: a.id, commit_sha: sha(1), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  must(await service.from("snapshot_files").insert([{ snapshot_id: snap.id, owner_id: a.id, path: "app/main.py", language: "python", support_level: "deep", size_bytes: 100, line_count: 12 }, { snapshot_id: snap.id, owner_id: a.id, path: "app/secret.py", language: "python", support_level: "deep", size_bytes: 50, line_count: 5 }]), "files");
  const diagram = must(await service.from("diagrams").insert({ owner_id: a.id, repository_id: repo.id, snapshot_id: snap.id, name: "Upload flow", content: { nodes: [node("n1", "Upload API", [{ path: "app/main.py", start_line: 3, end_line: 5 }]), node("n2", "Cleaner")], edges: [{ key: "e1", from: "n1", to: "n2" }] } }).select("id").single(), "diagram");
  const tourId = must(await a.client.rpc("create_tour", { p_repository_id: repo.id, p_title: "Published tour" }), "create tour");
  const slug = must(await a.client.from("tours").select("slug").eq("id", tourId).single(), "slug").slug;
  const recording = must(await service.from("recordings").insert({ owner_id: a.id, tour_id: tourId, scene_key: "scene-1", kind: "audio", mime: "audio/webm", status: "ready", size_bytes: 1000, duration_ms: 4000 }).select("id").single(), "recording");
  must(await service.from("transcripts").insert({ owner_id: a.id, recording_id: recording.id, engine: "local-test", words: [{ w: "Hi", s: 0, e: 100 }], segments: [{ start_ms: 0, end_ms: 100, text: "Hi there." }] }), "transcript");
  const saveDraft = async (scenes, extra = {}) => must(await a.client.from("tour_drafts").update({ content: { schema: 2, scenes, ...extra } }).eq("tour_id", tourId).select("revision").single(), "save draft");
  await saveDraft([scene("scene-1", "Upload", diagram.id, recording.id)]);

  // Who may publish ---------------------------------------------------------------------------------
  const anonPublish = await anon.rpc("publish_tour", { p_tour_id: tourId, p_visibility: "unlisted" });
  check("A signed-out visitor cannot publish", Boolean(anonPublish.error), anonPublish.error?.code);
  const bPublish = await b.client.rpc("publish_tour", { p_tour_id: tourId, p_visibility: "unlisted" });
  check("Another user cannot publish my tour", Boolean(bPublish.error) && /tour_not_found/.test(bPublish.error.message), bPublish.error?.message);
  const badVisibility = await a.client.rpc("publish_tour", { p_tour_id: tourId, p_visibility: "private" });
  check("Publishing as private is refused (that is unpublishing)", Boolean(badVisibility.error) && /bad_visibility/.test(badVisibility.error.message));
  check("Nothing was published by the refused attempts", (await service.from("tour_versions").select("id").eq("tour_id", tourId)).data.length === 0);

  // Before publishing nothing is visible -----------------------------------------------------------------
  const before = await anon.rpc("get_published_tour", { p_slug: slug });
  check("A tour that was never published answers null for a visitor", !before.error && before.data === null);

  // Publishing -------------------------------------------------------------------------------------------------
  const published = await a.client.rpc("publish_tour", { p_tour_id: tourId, p_visibility: "unlisted" });
  check("The owner publishes a version", !published.error && published.data?.version === 1 && published.data?.slug === slug, published.error?.message);
  const visibility = await a.client.from("tours").select("visibility").eq("id", tourId).single();
  check("Publishing makes the tour unlisted", visibility.data?.visibility === "unlisted");
  const viewer = await anon.rpc("get_published_tour", { p_slug: slug });
  const content = viewer.data?.content;
  check("A signed-out visitor can read the published tour by its slug", !viewer.error && viewer.data?.title === "Published tour" && viewer.data?.version === 1, viewer.error?.message);
  check("The version holds the scenes, the diagram, the recording facts and the transcript", content?.tour?.scenes?.length === 1 && content?.diagrams?.[diagram.id]?.content?.nodes?.length === 2 && content?.recordings?.[recording.id]?.duration_ms === 4000 && content?.transcripts?.[recording.id]?.[0]?.text === "Hi there.");
  check("It holds the facts of the code files the diagram points at, and only those", Object.keys(content?.files ?? {}).join() === `${snap.id}:app/main.py`);
  check("It does not contain the code itself, or the owner's id", !JSON.stringify(viewer.data).includes(a.id) && !JSON.stringify(viewer.data).includes("import os"));
  const peek = await anon.rpc("get_published_tour", { p_slug: "no-such-slug" });
  check("An unknown slug answers null, like a private tour", !peek.error && peek.data === null);

  // Tables stay closed --------------------------------------------------------------------------------------------
  const anonTable = await anon.from("tour_versions").select("id");
  check("A visitor cannot read the versions table", Boolean(anonTable.error) || anonTable.data.length === 0, anonTable.error?.code);
  const bTable = await b.client.from("tour_versions").select("id").eq("tour_id", tourId);
  check("Another user cannot read my versions", !bTable.error && bTable.data.length === 0);
  const ownTable = await a.client.from("tour_versions").select("version,title,draft_revision").eq("tour_id", tourId);
  check("The owner can list their versions", !ownTable.error && ownTable.data.length === 1 && ownTable.data[0].version === 1);
  const insert = await a.client.from("tour_versions").insert({ tour_id: tourId, version: 9, draft_revision: 1, title: "forged", content: {} });
  check("Nobody can insert a version directly", Boolean(insert.error), insert.error?.code);
  const update = await a.client.from("tour_versions").update({ title: "changed" }).eq("tour_id", tourId).select();
  check("The owner cannot edit a version", Boolean(update.error) || update.data.length === 0, update.error?.code);
  const forced = await service.from("tour_versions").update({ title: "changed" }).eq("tour_id", tourId);
  check("Even a direct database write cannot edit a version", Boolean(forced.error), forced.error?.message);
  const del = await a.client.from("tour_versions").delete().eq("tour_id", tourId).select();
  check("The owner cannot delete a version", Boolean(del.error) || del.data.length === 0, del.error?.code);

  // A version is a frozen copy ------------------------------------------------------------------------------------------
  must(await a.client.from("tours").update({ title: "Renamed later" }).eq("id", tourId), "rename");
  must(await a.client.from("diagrams").update({ content: { nodes: [node("n1", "Changed label", [{ path: "app/main.py", start_line: 3, end_line: 5 }])], edges: [] } }).eq("id", diagram.id), "edit diagram");
  await saveDraft([scene("scene-1", "Edited scene title", diagram.id, recording.id), scene("scene-2", "A new scene", null)]);
  must(await service.from("transcripts").update({ segments: [{ start_ms: 0, end_ms: 100, text: "Changed text." }] }).eq("recording_id", recording.id), "edit transcript");
  const frozen = (await anon.rpc("get_published_tour", { p_slug: slug })).data;
  check("Editing the draft, the diagram, the transcript or the title does not change the published version", frozen.title === "Published tour" && frozen.content.tour.scenes.length === 1 && frozen.content.tour.scenes[0].title === "Upload" && frozen.content.diagrams[diagram.id].content.nodes[0].label === "Upload API" && frozen.content.transcripts[recording.id][0].text === "Hi there.");

  // A second version, and unpublishing ---------------------------------------------------------------------------------------
  const second = await a.client.rpc("publish_tour", { p_tour_id: tourId, p_visibility: "public" });
  check("Publishing again makes version 2 and the tour public", second.data?.version === 2 && second.data?.visibility === "public", second.error?.message);
  const latest = (await anon.rpc("get_published_tour", { p_slug: slug })).data;
  check("Viewers get the newest version", latest.version === 2 && latest.title === "Renamed later" && latest.content.tour.scenes.length === 2);
  check("The owner still has both versions", (await a.client.from("tour_versions").select("version").eq("tour_id", tourId)).data.length === 2);
  must(await a.client.from("tours").update({ visibility: "private" }).eq("id", tourId), "unpublish");
  const hidden = await anon.rpc("get_published_tour", { p_slug: slug });
  check("Making the tour private hides it from visitors at once", !hidden.error && hidden.data === null);
  const mediaPrivate = await anon.rpc("published_media_info", { p_slug: slug, p_recording_id: recording.id });
  check("A private tour's recordings can't be looked up by a visitor", mediaPrivate.data === null);

  // Media and file lookups ---------------------------------------------------------------------------------------------------------
  must(await a.client.from("tours").update({ visibility: "unlisted" }).eq("id", tourId), "republish");
  const media = (await anon.rpc("published_media_info", { p_slug: slug, p_recording_id: recording.id })).data;
  check("A published recording can be looked up, with its owner for the storage key", media?.owner_id === a.id && media?.mime === "audio/webm" && media?.kind === "audio");
  const strangerRecording = must(await service.from("recordings").insert({ owner_id: a.id, tour_id: tourId, scene_key: "scene-2", kind: "audio", mime: "audio/webm", status: "ready", size_bytes: 10, duration_ms: 100 }).select("id").single(), "other recording");
  const notPart = await anon.rpc("published_media_info", { p_slug: slug, p_recording_id: strangerRecording.id });
  check("A recording that is not part of the version can't be looked up", notPart.data === null);
  const fileOk = (await anon.rpc("published_file_info", { p_slug: slug, p_path: "app/main.py" })).data;
  check("A code file the diagram points at can be looked up", fileOk?.snapshot_id === snap.id && fileOk?.line_count === 12);
  const fileNo = await anon.rpc("published_file_info", { p_slug: slug, p_path: "app/secret.py" });
  check("A file in the same commit that no diagram points at cannot", fileNo.data === null);
  const traversal = await anon.rpc("published_file_info", { p_slug: slug, p_path: "../../etc/passwd" });
  check("A made-up or traversing path cannot", traversal.data === null);
  const inUse = await a.client.rpc("recording_is_published", { p_recording_id: recording.id });
  check("The owner can ask whether a recording is part of a published version", inUse.data === true);
  const notInUse = await a.client.rpc("recording_is_published", { p_recording_id: strangerRecording.id });
  check("And whether it is not", notInUse.data === false);

  // Checks inside the function ------------------------------------------------------------------------------------------------------
  await saveDraft([]);
  const empty = await a.client.rpc("publish_tour", { p_tour_id: tourId, p_visibility: "unlisted" });
  check("A tour with no scenes cannot be published", Boolean(empty.error) && /no_scenes/.test(empty.error.message));
  await saveDraft([scene("scene-1", "Gone", "00000000-0000-4000-8000-000000000000")]);
  const noDiagram = await a.client.rpc("publish_tour", { p_tour_id: tourId, p_visibility: "unlisted" });
  check("A scene pointing at a missing diagram cannot be published", Boolean(noDiagram.error) && /diagram_missing/.test(noDiagram.error.message));
  const pending = must(await service.from("recordings").insert({ owner_id: a.id, tour_id: tourId, scene_key: "scene-3", kind: "audio", mime: "audio/webm", status: "pending" }).select("id").single(), "pending recording");
  await saveDraft([scene("scene-1", "Pending", null, pending.id)]);
  const notReady = await a.client.rpc("publish_tour", { p_tour_id: tourId, p_visibility: "unlisted" });
  check("A scene whose recording hasn't finished uploading cannot be published", Boolean(notReady.error) && /recording_not_ready/.test(notReady.error.message));
  const repoB = must(await service.from("repositories").insert({ owner_id: b.id, github_owner: "versions", github_name: `b-${run}` }).select("id").single(), "repo b");
  must(await service.from("snapshots").insert({ repository_id: repoB.id, owner_id: b.id, commit_sha: sha(2), status: "ready", completed_at: new Date().toISOString() }), "snapshot b");
  const tourB = must(await b.client.rpc("create_tour", { p_repository_id: repoB.id, p_title: "B" }), "tour b");
  const theirRecording = must(await service.from("recordings").insert({ owner_id: b.id, tour_id: tourB, scene_key: "scene-1", kind: "audio", mime: "audio/webm", status: "ready", size_bytes: 10, duration_ms: 100 }).select("id").single(), "b recording");
  await saveDraft([scene("scene-1", "Stolen", null, theirRecording.id)]);
  const stolen = await a.client.rpc("publish_tour", { p_tour_id: tourId, p_visibility: "unlisted" });
  check("A scene cannot publish another user's recording", Boolean(stolen.error) && /recording_not_ready/.test(stolen.error.message));

  // Deleting the tour deletes its versions ------------------------------------------------------------------------------------------------
  must(await a.client.from("tours").delete().eq("id", tourId), "delete tour");
  check("Deleting a tour deletes its versions", (await service.from("tour_versions").select("id").eq("tour_id", tourId)).data.length === 0);
  check("And a visitor can no longer read it", (await anon.rpc("get_published_tour", { p_slug: slug })).data === null);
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
