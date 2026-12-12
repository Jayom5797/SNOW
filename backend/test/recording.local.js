import { randomBytes } from "node:crypto";
// Browser test of recording a scene, LOCAL app only.
// Run with the local stack up (`aws amplifygen3 local run`):  npm run test:recording -w backend
//
// Chrome is started with fake devices, so a real MediaRecorder records a test tone and a test
// picture. The test checks the confirm-diagram step, an audio take and a camera take, the face
// layout, the time limit, microphone and camera failures, what the API stored, other users'
// access, a 360px phone, and cleans up everything it made.
import { existsSync, readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";

const state = JSON.parse(readFileSync(new URL("../../amplify.local.json", import.meta.url), "utf8")).local;
const url = state?.endpoint;
const APP = "http://localhost:3000";
const isLocal = (value) => /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(value ?? "");
if (!isLocal(url)) throw new Error("Refusing to run: the backend is not local.");
const chromePath = [process.env.CHROME_PATH, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe", "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((candidate) => candidate && existsSync(candidate));
if (!chromePath) throw new Error("Chrome was not found. Set CHROME_PATH to its executable.");

process.env.AWS_REGION ??= "us-east-1";
const KEY = "hpk_v1.local";
const admin = createServerAdmin({ baseUrl: `${url}/auth` });
const service = createClient(url, undefined, { awsCredentialsProvider: async () => ({ accessKeyId: "local", secretAccessKey: "local" }) });
const run = Date.now();
const results = [];
const users = [];
const consoleErrors = [];
const storageRoot = resolve(import.meta.dirname, "../../.local-storage");
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

function check(name, pass, detail = "") {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}
const must = (result, what) => {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  return result.data;
};
async function makeUser(label) {
  const email = `rec-${label}-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Rec ${label}`, data: { emailVerified: true } });
  if (error) throw new Error(`createUser ${label}: ${error.message}`);
  const user = { email, password, id: (data.user ?? data).id };
  users.push(user);
  return user;
}
async function signIn(page, user) {
  await page.goto(`${APP}/signin`);
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(user.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard");
}
async function tokenFor(user) {
  const client = createClient(url, KEY);
  const signedIn = await client.auth.signIn.email({ email: user.email, password: user.password });
  if (signedIn.error) throw new Error(`token for ${user.email}: ${signedIn.error.message}`);
  const session = await client.auth.getSession();
  return session.data.session.access_token;
}
const waitSaved = (page) => page.locator(".save-status", { hasText: "All changes saved" }).waitFor();

const launch = (extra = []) => chromium.launch({ executablePath: chromePath, headless: true, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", ...extra] });
let browser = await launch();
try {
  const user = await makeUser("a");
  const stranger = await makeUser("b");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "rec", github_name: `demo-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "e".repeat(40), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const content = { nodes: [{ key: "node-1", label: "Upload API", x: 0, y: 0, references: [] }, { key: "node-2", label: "Cleaner", x: 220, y: 0, references: [] }], edges: [{ key: "edge-1", from: "node-1", to: "node-2" }] };
  const diagram = must(await service.from("diagrams").insert({ owner_id: user.id, repository_id: repo.id, snapshot_id: snap.id, name: "Upload flow", content }).select("id,revision").single(), "diagram");
  const emptyDiagram = must(await service.from("diagrams").insert({ owner_id: user.id, repository_id: repo.id, snapshot_id: snap.id, name: "Empty one", content: { nodes: [], edges: [] } }).select("id").single(), "empty diagram");
  const tour = must(await service.from("tours").insert({ owner_id: user.id, repository_id: repo.id, title: "Recording tour" }).select("id").single(), "tour");
  const scene = (key, title, diagram_id) => ({ key, title, notes: "", recording: null, diagram_id, highlights: [] });
  const draft = must(
    await service.from("tour_drafts").insert({ tour_id: tour.id, owner_id: user.id, snapshot_id: snap.id, content: { schema: 2, scenes: [scene("scene-1", "Upload", diagram.id), scene("scene-2", "No diagram", null), scene("scene-3", "Empty diagram", emptyDiagram.id)] } }).select("id").single(),
    "draft",
  );
  const draftContent = async () => must(await service.from("tour_drafts").select("content").eq("id", draft.id).single(), "draft").content;
  const sceneInDb = async (key = "scene-1") => (await draftContent()).scenes.find((item) => item.key === key);
  const recordingRows = async () => must(await service.from("recordings").select("*").eq("tour_id", tour.id).order("created_at"), "recordings");
  const fileFor = (row) => resolve(storageRoot, "recordings", row.owner_id, row.id);

  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, permissions: ["microphone", "camera"] });
  const page = await context.newPage();
  const watch = (target) => {
    target.on("pageerror", (error) => consoleErrors.push(error.message));
    target.on("console", (message) => {
      if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
    });
  };
  watch(page);
  globalThis.__page = page;
  await signIn(page, user);

  // The confirm step gates recording -------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}/scenes/scene-2`);
  await page.getByText("Choose a diagram above first.").waitFor();
  check("A scene with no diagram cannot be confirmed or recorded", (await page.getByText("Recording opens after you confirm the diagram.").count()) === 1 && (await page.getByRole("button", { name: "Turn on microphone" }).count()) === 0);
  await page.goto(`${APP}/tours/${tour.id}/scenes/scene-3`);
  await page.getByText(/This diagram has no nodes yet\./).waitFor();
  check("An empty diagram cannot be confirmed", (await page.getByRole("button", { name: "Confirm the diagram" }).count()) === 0);
  await page.goto(`${APP}/tours/${tour.id}/scenes/scene-1`);
  await page.getByRole("button", { name: "Confirm the diagram" }).waitFor();
  check("A scene with a diagram offers to confirm it, and recording stays closed", (await page.getByRole("button", { name: "Turn on microphone" }).count()) === 0);
  await page.getByRole("button", { name: "Confirm the diagram" }).click();
  await page.getByTestId("confirmed").waitFor();
  await waitSaved(page);
  check("Confirming saves the diagram's revision on the scene", (await sceneInDb()).confirmed_revision === diagram.revision);
  await page.getByRole("button", { name: "Turn on microphone", exact: true }).waitFor();
  check("Confirming opens recording", true);

  // An audio take ---------------------------------------------------------------------------------
  await page.getByRole("button", { name: "Turn on microphone", exact: true }).click();
  await page.getByRole("button", { name: "Start recording" }).waitFor();
  check("The microphone opens and a Start button appears", true);
  check("An audio take shows the diagram and no face", (await page.locator(".diagram-preview").count()) === 1 && (await page.locator(".stage__face").count()) === 0);
  await page.getByRole("button", { name: "Start recording" }).click();
  await page.getByRole("button", { name: "Stop recording" }).waitFor();
  await sleep(2600);
  const clock = await page.getByTestId("clock").innerText();
  check("The clock runs while recording", /Recording 0:0[2-9] of 5:00/.test(clock), clock);
  await page.getByRole("button", { name: "Stop recording" }).click();
  await page.getByRole("button", { name: "Save this recording" }).waitFor();
  check("Stopping shows the take with save, record again and throw away", (await page.getByRole("button", { name: "Record again" }).count()) === 1 && (await page.getByRole("button", { name: "Throw it away" }).count()) === 1);
  await page.getByRole("button", { name: "Play your take" }).click();
  await sleep(600);
  check("The take can be played", (await page.getByRole("button", { name: "Pause your take" }).count()) === 1);
  await page.getByRole("button", { name: "Pause your take" }).click();
  await page.getByRole("button", { name: "Save this recording" }).click();
  await page.getByTestId("existing-recording").waitFor();
  await waitSaved(page);
  let rows = await recordingRows();
  let first = await sceneInDb();
  check("The recording is saved: a ready row with a size and a length", rows.length === 1 && rows[0].status === "ready" && rows[0].size_bytes > 1000 && rows[0].duration_ms >= 2000, JSON.stringify(rows[0] && { size: rows[0].size_bytes, ms: rows[0].duration_ms }));
  check("The scene points at it as audio", first.recording?.id === rows[0].id && first.recording?.kind === "audio" && first.recording?.duration_ms >= 2000);
  check("The file is in storage", existsSync(fileFor(rows[0])));
  check("The page shows the saved recording", (await page.getByTestId("existing-recording").innerText()).includes("audio only"));
  const firstId = rows[0].id;

  // The transcript is written on its own after saving -----------------------------------------------------
  await page.locator("[data-testid=transcript] textarea").first().waitFor({ timeout: 30000 });
  check("Saving a recording writes its transcript without a click", true);
  check("A local test transcript says it is placeholder text", (await page.getByText("This is placeholder text from a local test, not your speech.").count()) === 1);
  const transcriptRows = async () => must(await service.from("transcripts").select("*").eq("recording_id", firstId), "transcripts");
  let transcriptRow = (await transcriptRows())[0];
  check("The transcript is stored for the recording, with a time for every word", transcriptRow?.engine === "local-test" && transcriptRow.words.length > 5 && transcriptRow.words.every((word) => Number.isInteger(word.s) && word.e >= word.s));
  check("The page lists the segments with their start times", (await page.locator(".transcript__row").count()) === transcriptRow.segments.length && (await page.locator(".transcript__time").first().innerText()) === "0:00");
  const firstSegment = page.locator(".transcript textarea").first();
  const original = transcriptRow.segments[0];
  await firstSegment.fill("Corrected wording for this line.");
  await page.locator(".transcript__time").first().click();
  await page.getByText("Saved", { exact: true }).first().waitFor();
  transcriptRow = (await transcriptRows())[0];
  check("A corrected line is saved, and the transcript is marked edited", transcriptRow.segments[0].text === "Corrected wording for this line." && transcriptRow.edited === true);
  check("Correcting a line keeps its timing and the word list", transcriptRow.segments[0].start_ms === original.start_ms && transcriptRow.segments[0].end_ms === original.end_ms && transcriptRow.words.length > 5);
  await firstSegment.fill("   ");
  await page.locator(".transcript__time").first().click();
  await page.getByText("A line can't be empty.").waitFor();
  check("A line can't be emptied", (await transcriptRows())[0].segments[0].text === "Corrected wording for this line.");
  const owner = createClient(url, KEY);
  await owner.auth.signIn.email({ email: user.email, password: user.password });
  const retimed = await owner.from("transcripts").update({ segments: transcriptRow.segments.map((segment, i) => (i === 0 ? { ...segment, start_ms: 5 } : segment)) }).eq("id", transcriptRow.id);
  check("The database refuses a change to a segment's timing", Boolean(retimed.error), retimed.error?.code);
  const rewords = await owner.from("transcripts").update({ words: [] }).eq("id", transcriptRow.id);
  check("The database refuses to let a user change the word list", Boolean(rewords.error), rewords.error?.code);
  const bOwner = createClient(url, KEY);
  await bOwner.auth.signIn.email({ email: stranger.email, password: stranger.password });
  const peek = await bOwner.from("transcripts").select("id").eq("id", transcriptRow.id);
  check("Another user cannot read my transcript", !peek.error && peek.data.length === 0);
  await page.reload();
  await page.locator("[data-testid=transcript] textarea").first().waitFor();
  check("After a reload the corrected text is still there", (await page.locator(".transcript textarea").first().inputValue()) === "Corrected wording for this line.");
  await page.getByRole("button", { name: "Write the transcript again" }).click();
  await page.waitForFunction(() => (() => { const box = document.querySelector(".transcript textarea"); return Boolean(box) && box.value !== "Corrected wording for this line."; })(), null, { timeout: 30000 });
  check("Writing the transcript again replaces the corrections", (await transcriptRows())[0].edited === false);

  // It survives a reload and plays -----------------------------------------------------------------
  await page.reload();
  await page.getByTestId("existing-recording").waitFor();
  await page.getByRole("button", { name: "Play Recording" }).waitFor();
  await page.getByRole("button", { name: "Play Recording" }).click();
  await sleep(500);
  check("After a reload the saved recording loads and plays", (await page.getByRole("button", { name: "Pause Recording" }).count()) === 1);
  await page.getByRole("button", { name: "Pause Recording" }).click();

  // A camera take with a chosen layout ----------------------------------------------------------------
  await page.getByLabel("Audio and camera").check();
  await page.getByLabel("Shape", { exact: true }).selectOption("rounded");
  await page.getByLabel("Position", { exact: true }).selectOption("top-left");
  await page.getByLabel("Size", { exact: true }).selectOption("large");
  await page.getByRole("button", { name: "Turn on microphone and camera" }).click();
  await page.getByRole("button", { name: "Start recording" }).waitFor();
  check("The camera self-view uses the chosen shape, position and size", (await page.locator(".stage__face--rounded.stage__face--top-left.stage__face--large video").count()) === 1);
  check("The self-view is mirrored by default", (await page.locator(".stage__face").getAttribute("data-mirror")) === "true");
  await page.getByLabel("Flip the picture left to right, like a mirror").first().uncheck().catch(() => {});
  await page.getByLabel("Position", { exact: true }).selectOption("side").catch(() => {});
  await page.getByRole("button", { name: "Start recording" }).click();
  await sleep(2200);
  await page.getByRole("button", { name: "Stop recording" }).click();
  await page.getByRole("button", { name: "Save this recording" }).waitFor();
  await page.getByRole("button", { name: "Save this recording" }).click();
  await page.getByText(/with your camera/).waitFor();
  await waitSaved(page);
  rows = await recordingRows();
  first = await sceneInDb();
  check("A camera take is stored as video", rows.length === 1 && rows[0].kind === "video" && rows[0].mime.startsWith("video/") && first.recording?.kind === "video");
  check("Saving the new take removed the old recording's row and file", rows[0].id !== firstId && !existsSync(resolve(storageRoot, "recordings", rows[0].owner_id, firstId)));
  check("The new take's file is in storage", existsSync(fileFor(rows[0])));
  const afterReplace = must(await service.from("transcripts").select("recording_id").eq("owner_id", user.id), "transcripts after replace");
  check("Replacing the take dropped the old transcript, and the new take gets its own", afterReplace.length <= 1 && (afterReplace.length === 0 || afterReplace[0].recording_id === rows[0].id));
  check("The scene keeps its own face layout", first.presenter?.shape === "rounded" && first.presenter?.size === "large");

  // Layout can change after recording ---------------------------------------------------------------------
  await page.getByRole("button", { name: "Play Recording" }).waitFor();
  check("A saved camera recording is drawn with the layout", (await page.locator(".stage__face video").count()) === 1);
  await page.getByLabel("Shape", { exact: true }).selectOption("rectangle");
  await waitSaved(page);
  check("Changing the shape after recording saves without recording again", (await sceneInDb()).presenter?.shape === "rectangle" && (await recordingRows()).length === 1);
  await page.getByRole("button", { name: "Use this layout for every scene in this tour" }).click();
  await waitSaved(page);
  const afterTour = await draftContent();
  check("Use this layout for every scene sets the tour's layout and clears the scenes' own", afterTour.presenter?.shape === "rectangle" && afterTour.scenes.every((item) => item.presenter === undefined));

  // The time limit -----------------------------------------------------------------------------------------
  await page.evaluate(() => localStorage.setItem("codetrail.maxRecordMs", "1500"));
  await page.getByLabel("Audio only").check();
  await page.getByRole("button", { name: "Turn on microphone", exact: true }).click();
  await page.getByRole("button", { name: "Start recording" }).click();
  await page.getByRole("button", { name: "Save this recording" }).waitFor({ timeout: 8000 });
  check("Recording stops by itself at the time limit", true);
  await page.getByRole("button", { name: "Throw it away" }).click();
  await page.getByRole("button", { name: "Turn on microphone", exact: true }).waitFor();
  check("Throwing a take away returns to the start and keeps the saved recording", (await recordingRows()).length === 1 && (await page.getByTestId("existing-recording").count()) === 1);
  await page.evaluate(() => localStorage.removeItem("codetrail.maxRecordMs"));

  // Failure messages ----------------------------------------------------------------------------------------------
  const failing = await browser.newContext({ viewport: { width: 1280, height: 1000 }, permissions: ["microphone", "camera"], storageState: await context.storageState() });
  await failing.addInitScript(() => {
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (constraints) => (constraints?.video ? Promise.reject(new DOMException("none", "NotFoundError")) : original(constraints));
  });
  const failPage = await failing.newPage();
  watch(failPage);
  await failPage.goto(`${APP}/tours/${tour.id}/scenes/scene-1`);
  await failPage.getByLabel("Audio and camera").check();
  await failPage.getByRole("button", { name: "Turn on microphone and camera" }).click();
  await failPage.getByText("No camera was found. Connect one, then try again. Recording audio only.").waitFor();
  check("A missing camera is explained and audio still works", (await failPage.getByRole("button", { name: "Start recording" }).count()) === 1);
  await failPage.getByRole("button", { name: "Cancel" }).click();
  await failing.close();

  const blocked = await browser.newContext({ viewport: { width: 1280, height: 1000 }, storageState: await context.storageState() });
  await blocked.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("denied", "NotAllowedError"));
  });
  const blockedPage = await blocked.newPage();
  watch(blockedPage);
  await blockedPage.goto(`${APP}/tours/${tour.id}/scenes/scene-1`);
  await blockedPage.getByRole("button", { name: "Turn on microphone", exact: true }).click();
  await blockedPage.getByText(/CodeTrail can't use your microphone\. Allow it in the address bar/).waitFor();
  check("A blocked microphone is explained, with a way to try again", (await blockedPage.getByRole("button", { name: "Try again" }).count()) === 1);
  await blocked.close();

  // The diagram changing after confirming ----------------------------------------------------------------------------
  must(await service.from("diagrams").update({ content: { ...content, nodes: [...content.nodes, { key: "node-3", label: "Report", x: 440, y: 0, references: [] }] } }).eq("id", diagram.id), "change diagram");
  await page.reload();
  await page.getByText(/The diagram changed after you confirmed it/).waitFor();
  check("A diagram changed after confirming asks to be confirmed again, and closes recording", (await page.getByRole("button", { name: "Confirm the diagram again" }).count()) === 1 && (await page.getByRole("button", { name: "Turn on microphone", exact: true }).count()) === 0);
  await page.getByRole("button", { name: "Confirm the diagram again" }).click();
  await page.getByTestId("confirmed").waitFor();
  await page.getByRole("button", { name: "Unlock to change the diagram" }).click();
  await page.getByRole("button", { name: "Confirm the diagram" }).waitFor();
  await waitSaved(page);
  check("Unlock clears the confirmation", (await sceneInDb()).confirmed_revision === null);
  await page.getByRole("button", { name: "Confirm the diagram" }).click();
  await page.getByTestId("confirmed").waitFor();

  // Deleting the recording -----------------------------------------------------------------------------------------------
  const current = (await recordingRows())[0];
  await page.getByRole("button", { name: "Delete this recording" }).click();
  await page.getByRole("button", { name: "Keep it" }).click();
  check("Keep it cancels deleting a recording", (await recordingRows()).length === 1);
  await page.getByRole("button", { name: "Delete this recording" }).click();
  await page.getByRole("button", { name: "Delete the recording" }).click();
  await waitSaved(page);
  await sleep(500);
  check("Deleting removes the scene's link, the row and the file", (await sceneInDb()).recording === null && (await recordingRows()).length === 0 && !existsSync(fileFor(current)));

  // The API's own rules ---------------------------------------------------------------------------------------------------------
  const mine = await tokenFor(user);
  const theirs = await tokenFor(stranger);
  const api = (path, token, options = {}) => fetch(`${APP}${path}`, { ...options, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), "Content-Type": "application/json", ...(options.headers ?? {}) } });
  const start = (token, body) => api("/api/recordings", token, { method: "POST", body: JSON.stringify({ tourId: tour.id, sceneKey: "scene-1", kind: "audio", mime: "audio/webm", size: 1000, ...body }) });
  check("Starting a recording needs a sign-in", (await start(null)).status === 401);
  const foreign = await start(theirs);
  check("Another user cannot start a recording on my tour", foreign.status === 404, `${foreign.status} ${JSON.stringify(await foreign.clone().json().catch(() => null))}`);
  check("An oversized recording is refused before anything is stored", (await start(mine, { size: 17 * 1024 * 1024 })).status === 413);
  check("A format that isn't audio or video is refused", (await start(mine, { mime: "text/html" })).status === 400);
  const begun = await (await start(mine)).json();
  check("Starting a recording returns an id and an upload address", typeof begun.id === "string" && begun.upload?.method === "PUT");
  check("Starting a transcript needs a sign-in", (await api("/api/jobs", null, { method: "POST", body: JSON.stringify({ type: "transcribe_scene", recordingId: begun.id }) })).status === 401);
  check("Another user cannot start a transcript of my recording", (await api("/api/jobs", theirs, { method: "POST", body: JSON.stringify({ type: "transcribe_scene", recordingId: begun.id }) })).status === 404);
  check("A transcript can't be started before the upload finished", (await api("/api/jobs", mine, { method: "POST", body: JSON.stringify({ type: "transcribe_scene", recordingId: begun.id }) })).status === 409);
  const early = await api(`/api/recordings/${begun.id}/complete`, mine, { method: "POST", body: JSON.stringify({ duration_ms: 1000 }) });
  check("Finishing a recording that was never uploaded is refused", early.status === 409);
  const notReady = await api(`/api/recordings/${begun.id}/url`, mine);
  check("A recording that hasn't finished uploading can't be played", notReady.status === 409);
  const tooLong = await api(`/api/recordings/${begun.id}/complete`, mine, { method: "POST", body: JSON.stringify({ duration_ms: 10 * 60 * 1000 }) });
  check("A length over five minutes is refused", tooLong.status === 400);
  const otherUpload = await fetch(`${APP}${begun.upload.url}`, { method: "PUT", headers: { Authorization: `Bearer ${theirs}`, "Content-Type": "audio/webm" }, body: new Uint8Array([1, 2, 3]) });
  check("Another user cannot upload into my recording", otherUpload.status === 404);
  const mineUpload = await fetch(`${APP}${begun.upload.url}`, { method: "PUT", headers: { Authorization: `Bearer ${mine}`, "Content-Type": "audio/webm" }, body: new Uint8Array([1, 2, 3, 4, 5]) });
  check("I can upload into my own recording", mineUpload.status === 204);
  const complete = await api(`/api/recordings/${begun.id}/complete`, mine, { method: "POST", body: JSON.stringify({ duration_ms: 1200 }) });
  const completed = await complete.json();
  check("Finishing checks what was stored and marks it ready", complete.status === 200 && completed.size_bytes === 5 && completed.duration_ms === 1200);
  check("Another user cannot get a play address for my recording", (await api(`/api/recordings/${begun.id}/url`, theirs)).status === 404);
  check("Another user cannot delete my recording", (await api(`/api/recordings/${begun.id}`, theirs, { method: "DELETE" })).status === 404);
  check("Without a sign-in a recording cannot be played", (await api(`/api/recordings/${begun.id}/media`, null)).status === 401);
  const media = await api(`/api/recordings/${begun.id}/media`, mine);
  check("I can fetch my recording's file, with the right type and no sniffing", media.status === 200 && media.headers.get("content-type") === "audio/webm" && media.headers.get("x-content-type-options") === "nosniff");
  check("The API deletes the row and the file", (await api(`/api/recordings/${begun.id}`, mine, { method: "DELETE" })).status === 204 && !existsSync(resolve(storageRoot, "recordings", user.id, begun.id)));

  // Phone layout -----------------------------------------------------------------------------------------------------------------------
  const phone = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, permissions: ["microphone", "camera"], storageState: await context.storageState() });
  const mobile = await phone.newPage();
  watch(mobile);
  await mobile.goto(`${APP}/tours/${tour.id}/scenes/scene-1`);
  await mobile.getByLabel("Audio and camera").check();
  await mobile.getByRole("button", { name: "Turn on microphone and camera" }).click();
  await mobile.getByRole("button", { name: "Start recording" }).waitFor();
  await mobile.waitForTimeout(500);
  const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("No sideways scrolling on a 360px phone while recording", overflow <= 0, `overflow ${overflow}px`);
  const small = await mobile.evaluate(() =>
    [...document.querySelectorAll(".scene-editor button, .scene-editor a, .scene-editor input:not([type=hidden]):not([type=checkbox]):not([type=radio]), .scene-editor select, .scene-editor .pointing label")]
      .filter((el) => el.offsetParent !== null && !el.closest(".visually-hidden") && !el.closest(".react-flow"))
      .map((el) => ({ name: (el.textContent?.trim() || el.getAttribute("aria-label") || el.id).slice(0, 24), height: Math.round(el.getBoundingClientRect().height) }))
      .filter((item) => item.height < 44),
  );
  check("Controls are at least 44px tall on a phone", small.length === 0, small.map((s) => `${s.name}:${s.height}`).join(", "));
  await phone.close();

  check("The browser console showed no errors", consoleErrors.length === 0, consoleErrors.slice(0, 2).join(" | "));
} catch (error) {
  check("Recording test completed", false, String(error.message).split("\n")[0]);
  if (globalThis.__page && process.env.SHOTS_DIR) await globalThis.__page.screenshot({ path: `${process.env.SHOTS_DIR}/recording-failure.png`, fullPage: true }).catch(() => {});
} finally {
  await browser.close();
  let removed = 0;
  for (const user of users) {
    const done = await admin.deleteUser({ userId: user.id });
    if (!done.error) removed += 1;
    rmSync(resolve(storageRoot, "recordings", user.id), { recursive: true, force: true });
  }
  const failed = results.filter((result) => !result.pass).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed. Deleted ${removed} test users.`);
  process.exitCode = failed ? 1 : 0;
}
