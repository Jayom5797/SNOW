import { randomBytes } from "node:crypto";
// Browser and API test of made voices, LOCAL app only. There is no Amazon Polly locally, so the worker uses a labelled stand-in
// (a silent MP3 and evenly spaced words). The test checks the whole path around it: the script is edited in the studio, the voice is
// made, a recording and a transcript appear, the scene is labelled as AI and plays, and what the API refuses.
// Run with the local stack up:  node test/voice.local.js
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { chromium } from "playwright-core";
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
const state = JSON.parse(readFileSync(new URL("../../amplify.local.json", import.meta.url), "utf8")).local;
const url = state?.endpoint;
const APP = "http://localhost:3000";
const STORAGE = new URL("../../.local-storage/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const KEY = "hpk_v1.local";
const isLocal = (value) => /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(value ?? "");
if (!isLocal(url)) throw new Error("Refusing to run: the backend is not local.");
const chromePath = [process.env.CHROME_PATH, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe", "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((candidate) => candidate && existsSync(candidate));
if (!chromePath) throw new Error("Chrome was not found. Set CHROME_PATH to its executable.");
process.env.AWS_REGION ??= "us-east-1";
const admin = createServerAdmin({ baseUrl: `${url}/auth` });
const service = createClient(url, undefined, { awsCredentialsProvider: async () => ({ accessKeyId: "local", secretAccessKey: "local" }) });
const run = Date.now();
const results = [];
const users = [];
const consoleErrors = [];
const cleanup = [];
function check(name, pass, detail = "") {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}
const must = (result, what) => {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  return result.data;
};
async function makeUser(label) {
  const email = `voice-${label}-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Voice ${label}`, data: { emailVerified: true } });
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
// A tiny but real PNG: the signature, then a 1 by 1 image. The checks read the first bytes, so the signature is what counts.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const DISGUISED = Buffer.concat([Buffer.from("this is text, not a picture")]);
const storyboard = (path) => ({
  kind: "storyboard",
  title: "A tour with the project's logo",
  scenes: [
    { layout: "title", seconds: 3, lines: ["Ghostlight Isles", "A pirate strategy game"] },
    { layout: "picture", seconds: 5, lines: ["This is the logo players see first"], narration: "This is the logo players see first.", picture: { path } },
    { layout: "statement", seconds: 4, lines: ["Ships sail between islands"] },
    { layout: "end", seconds: 3, lines: ["Ghostlight Isles"] },
  ],
});
const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  const user = await makeUser("a");
  const stranger = await makeUser("b");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "voice", github_name: `demo-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "6".repeat(40), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const tour = must(await service.from("tours").insert({ owner_id: user.id, repository_id: repo.id, title: "Voice tour" }).select("id,slug").single(), "tour");
  const scene = (key, title, notes) => ({ key, title, notes, recording: null, diagram_id: null, highlights: [], duration_ms: 4000, layers: [{ key: "layer-1", kind: "text", text: title, size: "large", style: "plain", x: 1000, y: 3000, w: 8000 }] });
  const SCRIPT = "The upload returns at once. The cleaning runs in the background, and the report appears when it is ready.";
  const draft = must(await service.from("tour_drafts").insert({ tour_id: tour.id, owner_id: user.id, snapshot_id: snap.id, content: { schema: 2, scenes: [scene("scene-1", "Upload", SCRIPT), scene("scene-2", "Empty", "")] } }).select("id").single(), "draft");
  const sceneInDb = async (key) => must(await service.from("tour_drafts").select("content").eq("id", draft.id).single(), "draft").content.scenes.find((item) => item.key === key);
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
  });
  await signIn(page, user);

  // The panel ------------------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}?scene=scene-1`);
  await page.getByTestId("studio-stage").waitFor();
  await page.getByRole("button", { name: "Hide the side panel" }).waitFor().catch(() => {});
  const panel = page.getByTestId("voice-panel");
  await panel.waitFor();
  check("The side panel offers a voice for the selected scene, with its script", (await panel.locator("textarea").inputValue()) === SCRIPT);
  check("The voices are a fixed list with a default", (await panel.locator("select option").count()) === 7 && (await panel.locator("select").inputValue()) === "Joanna");
  check("It counts the script's characters", new RegExp(`${SCRIPT.length} of 2800 characters`).test(await panel.innerText()));
  check("It says the scene has no recording and a made voice is labelled", /always labelled as AI/.test(await page.getByTestId("voice-source").innerText()));

  // Making the voice ---------------------------------------------------------------------------------------------------------------
  await panel.locator("select").selectOption("Kajal");
  await panel.getByRole("button", { name: "Make the voice" }).click();
  await panel.getByText(/The voice is on this scene/).waitFor({ timeout: 60000 }).catch(async (error) => {
    console.log("PANEL:", (await panel.innerText()).replace(/\n+/g, " | ").slice(0, 600));
    console.log("JOBS:", JSON.stringify(must(await service.from("jobs").select("type,status,progress,message,error").eq("owner_id", user.id).order("created_at", { ascending: false }).limit(2), "jobs")));
    throw error;
  });
  await page.locator(".save-status", { hasText: "All changes saved" }).first().waitFor({ timeout: 20000 });
  const made = await sceneInDb("scene-1");
  check("The scene has a recording and is labelled as an AI voice with its name", Boolean(made.recording?.id) && made.recording.kind === "audio" && made.voice?.source === "ai" && made.voice.name === "Kajal", JSON.stringify(made.voice));
  const row = must(await service.from("recordings").select("kind,mime,status,size_bytes,duration_ms,owner_id,tour_id,scene_key").eq("id", made.recording.id).single(), "recording");
  check("The recording is a ready MP3 owned by the creator, in that tour and scene", row.kind === "audio" && row.mime === "audio/mpeg" && row.status === "ready" && row.owner_id === user.id && row.tour_id === tour.id && row.scene_key === "scene-1");
  check("Its length is the one the scene stores", row.duration_ms === made.recording.duration_ms && row.duration_ms > 3000, `${row.duration_ms} ms`);
  check("The file is stored under the owner and the recording id", existsSync(join(STORAGE, "recordings", user.id, made.recording.id)) && readFileSync(join(STORAGE, "recordings", user.id, made.recording.id)).length === row.size_bytes);
  const transcript = must(await service.from("transcripts").select("engine,words,segments").eq("recording_id", made.recording.id).single(), "transcript");
  check("A transcript came with it, word for word from the script", transcript.words.map((word) => word.w).join(" ").replace(/[.,]/g, "") === SCRIPT.replace(/[.,]/g, "") && transcript.segments.length === 2 && transcript.engine === "local-test");
  // The real service writes engine "polly-neural"; the stand-in writes "local-test". The database must accept the real value too (the first real run failed here).
  const engineChange = await service.from("transcripts").update({ engine: "polly-neural" }).eq("recording_id", made.recording.id).select("engine");
  check("The database accepts the engine the real speech service writes", !engineChange.error && engineChange.data?.[0]?.engine === "polly-neural", engineChange.error?.message ?? "");
  check("The panel now says an AI voice reads the scene", /read by an AI voice \(Kajal\)/.test(await page.getByTestId("voice-source").innerText()));
  check("The button offers to make it again", (await panel.getByRole("button", { name: "Make the voice again" }).count()) === 1);

  // It plays, and viewers are told ------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}/preview?player=1`);
  await page.getByTestId("player").waitFor();
  await page.getByTestId("voice-label").waitFor({ timeout: 15000 });
  check("The preview tells the viewer the voice is made by AI, with its name", /made by AI \(Kajal\)/.test(await page.getByTestId("voice-label").innerText()));
  await page.waitForFunction(() => document.querySelector("audio")?.readyState >= 1, null, { timeout: 15000 });
  check("The made voice is a real audio file the player loads", await page.evaluate(() => document.querySelector("audio").duration > 3));

  // The API refuses what it should ------------------------------------------------------------------------------------------------------
  const tokenFor = async (who) => {
    const client = createClient(url, KEY);
    const signedIn = await client.auth.signIn.email({ email: who.email, password: who.password });
    if (signedIn.error) throw new Error(`signIn: ${signedIn.error.message}`);
    return (await client.auth.getSession()).data.session.access_token;
  };
  const ownerToken = await tokenFor(user);
  const strangerToken = await tokenFor(stranger);
  const start = async (token, body) => {
    const answer = await fetch(`${APP}/api/jobs`, { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ type: "synthesize_scene", ...body }) });
    return { status: answer.status, error: (await answer.json().catch(() => ({}))).error ?? null };
  };
  const good = { tourId: tour.id, sceneKey: "scene-1", voice: "Joanna" };
  check("A voice that is not in the list is refused", (await start(ownerToken, { ...good, voice: "Evil" })).status === 400);
  check("A bad scene key is refused", (await start(ownerToken, { ...good, sceneKey: "../x" })).status === 400);
  check("A scene that is not in the tour is refused", (await start(ownerToken, { ...good, sceneKey: "scene-9" })).status === 404);
  const noScript = await start(ownerToken, { ...good, sceneKey: "scene-2" });
  check("A scene with no script is refused, with a reason", noScript.status === 409 && /no script/.test(noScript.error), JSON.stringify(noScript));
  const tooLong = await start(ownerToken, { ...good, script: "word ".repeat(700) });
  check("A script over the limit is refused with the number", tooLong.status === 400 && /2800/.test(tooLong.error), JSON.stringify(tooLong));
  check("A script that is not text is refused", (await start(ownerToken, { ...good, script: 5 })).status === 400);
  check("Without a sign-in it is refused", (await start(null, good)).status === 401);
  check("Another account can't make a voice for my tour", (await start(strangerToken, good)).status === 404);
  check("Nothing was made for the other account", must(await service.from("jobs").select("id").eq("owner_id", stranger.id), "their jobs").length === 0);
  check("The browser's upload route still refuses MP3 files", await (async () => {
    const answer = await fetch(`${APP}/api/recordings`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${ownerToken}` }, body: JSON.stringify({ tourId: tour.id, sceneKey: "scene-1", kind: "audio", mime: "audio/mpeg", size: 100 }) });
    return answer.status === 400;
  })());

  // Making it again replaces the voice with a new recording --------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}?scene=scene-1`);
  await page.getByTestId("voice-panel").waitFor();
  await page.getByTestId("voice-panel").locator("textarea").fill("A shorter script.");
  await page.getByTestId("voice-panel").getByRole("button", { name: "Make the voice again" }).click();
  await page.getByText(/The voice is on this scene/).waitFor({ timeout: 60000 });
  await page.locator(".save-status", { hasText: "All changes saved" }).first().waitFor({ timeout: 20000 });
  const again = await sceneInDb("scene-1");
  check("Making it again gives a new recording and keeps the label", again.recording.id !== made.recording.id && again.voice?.name === "Kajal" && again.notes === "A shorter script.");
  check("The empty-script button stays off", await (async () => {
    await page.getByTestId("voice-panel").locator("textarea").fill("");
    return page.getByTestId("voice-panel").getByRole("button", { name: /Make the voice/ }).isDisabled();
  })());

  // A phone ------------------------------------------------------------------------------------------------------------------------------------------
  const phone = await browser.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true });
  const mobile = await phone.newPage();
  await signIn(mobile, user);
  await mobile.goto(`${APP}/tours/${tour.id}?scene=scene-1`);
  await mobile.getByTestId("studio-stage").waitFor();
  const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("On a phone the studio does not scroll sideways", overflow <= 1, `${overflow}px`);
  await phone.close();
  check("No script errors in the browser", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "));
} catch (error) {
  console.error(error);
  check("The test ran to the end", false, String(error.message ?? error).slice(0, 200));
} finally {
  await browser.close();
  for (const user of users) {
    cleanup.push(join(STORAGE, "recordings", user.id));
    await admin.deleteUser({ userId: user.id }).catch(() => {});
  }
  for (const path of cleanup) rmSync(path, { recursive: true, force: true });
}
const failed = results.filter((item) => !item.pass);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);