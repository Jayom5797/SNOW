import { randomBytes } from "node:crypto";
// Tests for pictures on scenes against the LOCAL stack: the upload routes (a picture rides the
// recordings routes), what is refused, publishing a tour that has a picture layer, and what a
// signed-out viewer can fetch. Run with the local stack up:  node test/images.local.js
import { readFileSync } from "node:fs";
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
const local = JSON.parse(readFileSync(new URL("../../amplify.local.json", import.meta.url), "utf8")).local;
const url = local?.endpoint;
if (!url || !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url)) throw new Error(`Refusing to run: ${url} is not a local backend.`);
const APP = "http://localhost:3000";
const KEY = "hpk_v1.local";
process.env.AWS_REGION ??= "us-east-1";
const admin = createServerAdmin({ baseUrl: `${url}/auth` });
const service = createClient(url, undefined, { awsCredentialsProvider: async () => ({ accessKeyId: "local", secretAccessKey: "local" }) });
const run = Date.now();
const results = [];
const created = [];
function check(name, pass, detail = "") {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}
const must = (result, what) => {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  return result.data;
};
async function makeUser(label) {
  const email = `images-${label}-${run}@example.test`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Images ${label}`, data: { emailVerified: true } });
  if (error) throw new Error(`createUser ${label}: ${error.message}`);
  created.push(data.user ?? data);
  const client = createClient(url, KEY);
  const signedIn = await client.auth.signIn.email({ email, password });
  if (signedIn.error) throw new Error(`signIn ${label}: ${signedIn.error.message}`);
  const session = await client.auth.getSession();
  return { client, id: (data.user ?? data).id, token: session.data.session.access_token };
}
const call = (user, path, options = {}) => fetch(`${APP}${path}`, { ...options, headers: { ...(options.body && !(options.body instanceof Uint8Array) ? { "Content-Type": "application/json" } : {}), ...(user ? { Authorization: `Bearer ${user.token}` } : {}), ...options.headers } });
// Small real files: the first bytes are what the server looks at.
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("not a whole png but the signature is right")]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("jpeg-ish")]);
const GIF = Buffer.from("GIF89a-test-gif");
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.from([1, 2, 3, 4]), Buffer.from("WEBPVP8 ")]);
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
async function upload(user, tourId, { kind = "image", mime, bytes, size = bytes.length, duration = 0 }) {
  const started = await call(user, "/api/recordings", { method: "POST", body: JSON.stringify({ tourId, sceneKey: "scene-1", kind, mime, size }) });
  const body = await started.json();
  if (!started.ok) return { step: "start", status: started.status, body };
  const sent = await call(user, body.upload.url, { method: "PUT", body: new Uint8Array(bytes), headers: { "Content-Type": mime } });
  if (!sent.ok) return { step: "upload", status: sent.status };
  const done = await call(user, `/api/recordings/${body.id}/complete`, { method: "POST", body: JSON.stringify({ duration_ms: duration }) });
  return { step: "complete", status: done.status, id: body.id, body: await done.json().catch(() => null) };
}
try {
  const a = await makeUser("a");
  const b = await makeUser("b");
  const repo = must(await service.from("repositories").insert({ owner_id: a.id, github_owner: "images", github_name: `a-${run}` }).select("id").single(), "repo");
  must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: a.id, commit_sha: "1".repeat(40), status: "ready", completed_at: new Date().toISOString() }), "snapshot");
  const tourId = must(await a.client.rpc("create_tour", { p_repository_id: repo.id, p_title: "Pictures" }), "tour");
  const slug = must(await a.client.from("tours").select("slug").eq("id", tourId).single(), "slug").slug;

  // Each allowed type goes through -----------------------------------------------------------------------
  const ids = {};
  for (const [mime, bytes] of [["image/png", PNG], ["image/jpeg", JPG], ["image/gif", GIF], ["image/webp", WEBP]]) {
    const result = await upload(a, tourId, { mime, bytes });
    ids[mime] = result.id;
    check(`A ${mime} picture is accepted`, result.status === 200 && result.body?.kind === "image" && result.body?.duration_ms === 0, `${result.step} ${result.status}`);
  }
  const row = must(await service.from("recordings").select("kind,mime,status,size_bytes,duration_ms").eq("id", ids["image/png"]).single(), "row");
  check("It is stored as a ready recording of kind image with no length", row.kind === "image" && row.status === "ready" && row.size_bytes === PNG.length && row.duration_ms === 0);

  // What is refused ---------------------------------------------------------------------------------------
  const svg = await upload(a, tourId, { mime: "image/svg+xml", bytes: SVG });
  check("SVG is refused before anything is stored", svg.step === "start" && svg.status === 400 && /PNG, JPG, WebP or GIF/.test(svg.body.error));
  const wrongKind = await upload(a, tourId, { kind: "image", mime: "audio/webm", bytes: PNG });
  check("An audio type cannot be claimed for a picture", wrongKind.status === 400);
  const imageAsVideo = await upload(a, tourId, { kind: "video", mime: "image/png", bytes: PNG });
  check("A picture type cannot be claimed for a video", imageAsVideo.status === 400);
  const big = await upload(a, tourId, { mime: "image/png", bytes: PNG, size: 5 * 1024 * 1024 + 1 });
  check("A picture over 5 MB is refused with a plain message", big.status === 413 && /5 MB/.test(big.body.error));
  const lie = await upload(a, tourId, { mime: "image/jpeg", bytes: PNG });
  check("A PNG that says it is a JPG is refused after the upload and nothing is kept", lie.status === 415 && /isn't the kind of picture/.test(lie.body.error));
  check("The refused file's row is gone", (await service.from("recordings").select("id").eq("id", lie.id)).data.length === 0);
  const script = await upload(a, tourId, { mime: "image/png", bytes: SVG });
  check("An SVG renamed to PNG is refused by its first bytes", script.status === 415);
  const empty = await call(a, "/api/recordings", { method: "POST", body: JSON.stringify({ tourId, sceneKey: "scene-1", kind: "image", mime: "image/png", size: 0 }) });
  check("An empty picture is refused", empty.status === 400);
  const strangerTour = await call(b, "/api/recordings", { method: "POST", body: JSON.stringify({ tourId, sceneKey: "scene-1", kind: "image", mime: "image/png", size: 10 }) });
  check("Nobody can add a picture to someone else's tour", strangerTour.status === 404);

  // Viewing and deleting -------------------------------------------------------------------------------------
  const view = await (await call(a, `/api/recordings/${ids["image/png"]}/url`)).json();
  check("The owner gets an address and the picture type", view.kind === "image" && view.mime === "image/png" && typeof view.url === "string");
  const media = await call(a, view.url);
  const bytes = Buffer.from(await media.arrayBuffer());
  check("The picture comes back byte for byte, as an image, in a sandbox", media.status === 200 && bytes.equals(PNG) && media.headers.get("content-type") === "image/png" && /sandbox/.test(media.headers.get("content-security-policy") ?? "") && media.headers.get("x-content-type-options") === "nosniff");
  const otherView = await call(b, `/api/recordings/${ids["image/png"]}/url`);
  check("Another user cannot get the picture", otherView.status === 404);
  const anon = await call(null, `/api/recordings/${ids["image/png"]}/url`);
  check("A signed-out visitor cannot get it", anon.status === 401);

  // Publishing a tour that has a picture layer --------------------------------------------------------------------
  const layer = (asset, key = "layer-1") => ({ key, kind: "image", asset, alt: "A diagram", x: 3000, y: 2000, w: 3000 });
  const save = async (layers) => must(await a.client.from("tour_drafts").update({ content: { schema: 2, scenes: [{ key: "scene-1", title: "One", notes: "", recording: null, diagram_id: null, highlights: [], layers }] } }).eq("tour_id", tourId).select("revision").single(), "save draft");
  await save([layer(ids["image/png"])]);
  const published = await a.client.rpc("publish_tour", { p_tour_id: tourId, p_visibility: "unlisted" });
  check("A tour with a picture layer publishes", !published.error && published.data?.version === 1, published.error?.message);
  const version = must(await service.from("tour_versions").select("content").eq("tour_id", tourId).eq("version", 1).single(), "version").content;
  check("The version carries the picture's facts, and the layer", version.recordings[ids["image/png"]]?.kind === "image" && version.recordings[ids["image/png"]]?.mime === "image/png" && version.tour.scenes[0].layers[0].asset === ids["image/png"]);

  const pending = must(await a.client.from("recordings").insert({ tour_id: tourId, scene_key: "scene-1", kind: "image", mime: "image/png" }).select("id").single(), "pending");
  await save([layer(pending.id)]);
  const refused = await a.client.rpc("publish_tour", { p_tour_id: tourId, p_visibility: "unlisted" });
  check("A picture that never finished uploading stops publishing", Boolean(refused.error) && /image_not_ready/.test(refused.error.message), refused.error?.message);
  const stranger = await b.client.from("recordings").select("id").eq("id", ids["image/png"]);
  check("Another user cannot see the picture's row", stranger.data?.length === 0);
  await save([layer(ids["image/png"])]);

  // A viewer who is not signed in -------------------------------------------------------------------------------------
  const pub = await call(null, `/api/public/tours/${slug}/recordings/${ids["image/png"]}/url`);
  const pubBody = await pub.json();
  check("A visitor gets the published picture's address and type", pub.status === 200 && pubBody.kind === "image" && pubBody.mime === "image/png");
  const pubMedia = await call(null, pubBody.url);
  check("And the picture itself", pubMedia.status === 200 && Buffer.from(await pubMedia.arrayBuffer()).equals(PNG) && /image\/png/.test(pubMedia.headers.get("content-type")));
  const unpublishedPic = await call(null, `/api/public/tours/${slug}/recordings/${ids["image/gif"]}/url`);
  check("A picture that no published version uses is not available to visitors", unpublishedPic.status === 404);

  // Removing it from the draft keeps what a published version uses ----------------------------------------------------
  await call(a, `/api/recordings/${ids["image/png"]}`, { method: "DELETE" });
  const kept = await call(null, `/api/public/tours/${slug}/recordings/${ids["image/png"]}/media`);
  check("Deleting a published picture's row keeps its file for the published tour", kept.status === 200 && Buffer.from(await kept.arrayBuffer()).equals(PNG));
  await call(a, `/api/recordings/${ids["image/gif"]}`, { method: "DELETE" });
  const gone = await call(a, `/api/recordings/${ids["image/gif"]}/media`);
  check("An unpublished picture is deleted for good", gone.status === 404);
} catch (error) {
  check("Pictures test completed", false, String(error.message).slice(0, 300));
} finally {
  let removed = 0;
  for (const user of created) {
    const done = await admin.deleteUser({ userId: user.id });
    if (!done.error) removed += 1;
  }
  const failed = results.filter((r) => !r.pass).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed. Deleted ${removed} test users.`);
  process.exitCode = failed ? 1 : 0;
}
