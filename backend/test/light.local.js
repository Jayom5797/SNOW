import { randomBytes } from "node:crypto";
// Browser test of the camera lighting looks, LOCAL app only. A look is chosen in the Camera panel on the monitor; it is
// drawn as overlays on the camera picture, stored as a name on the scene, never changes the recording, and shows on the
// public page. The recording is a small generated test video, so the colours are easy to see in the screenshots.
// Run with the local stack up:  node test/light.local.js
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { chromium } from "playwright-core";
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";

const state = JSON.parse(readFileSync(new URL("../../amplify.local.json", import.meta.url), "utf8")).local;
const url = state?.endpoint;
const APP = "http://localhost:3000";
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
const work = mkdtempSync(join(tmpdir(), "codetrail-light-"));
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
  const email = `light-${label}-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Light ${label}`, data: { emailVerified: true } });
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
const waitSaved = (page) => page.locator(".save-status", { hasText: "All changes saved" }).first().waitFor({ timeout: 20000 });

// A 3 second test video with sound, made with ffmpeg, to stand in for a take with the camera.
const clip = join(work, "take.webm");
const made = spawnSync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=duration=3:size=320x240:rate=15", "-f", "lavfi", "-i", "sine=f=440:d=3", "-c:v", "libvpx", "-b:v", "300k", "-pix_fmt", "yuv420p", "-c:a", "libopus", "-shortest", clip]);
if (made.status !== 0 || !existsSync(clip)) throw new Error("ffmpeg could not make the test video.");

const browser = await chromium.launch({ executablePath: chromePath, headless: true, args: ["--autoplay-policy=no-user-gesture-required"] });
let recordingKey = null;
try {
  const user = await makeUser("a");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "light", github_name: `demo-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "b".repeat(40), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const diagram = must(
    await service.from("diagrams").insert({ owner_id: user.id, repository_id: repo.id, snapshot_id: snap.id, name: "Flow", content: { nodes: [{ key: "node-1", label: "Upload", x: 0, y: 0, references: [] }, { key: "node-2", label: "Clean", x: 260, y: 0, references: [] }], edges: [{ key: "edge-1", from: "node-1", to: "node-2" }] } }).select("id").single(),
    "diagram",
  );
  const dataClient = createClient(url, KEY);
  must(await dataClient.auth.signIn.email({ email: user.email, password: user.password }), "sign in data client");
  const tourId = must(await dataClient.rpc("create_tour", { p_repository_id: repo.id, p_title: "Light tour" }), "create tour");
  const slug = must(await dataClient.from("tours").select("slug").eq("id", tourId).single(), "slug").slug;
  const recording = must(await service.from("recordings").insert({ owner_id: user.id, tour_id: tourId, scene_key: "scene-1", kind: "video", mime: "video/webm", status: "ready", size_bytes: statSync(clip).size, duration_ms: 3000 }).select("id,size_bytes").single(), "recording");
  recordingKey = join(storageRoot, "recordings", user.id, recording.id);
  mkdirSync(dirname(recordingKey), { recursive: true });
  copyFileSync(clip, recordingKey);
  // create_tour already made the draft row: put the scene into it.
  must(await service.from("tour_drafts").update({ snapshot_id: snap.id, content: { schema: 2, scenes: [{ key: "scene-1", title: "Intro", notes: "", recording: { id: recording.id, kind: "video", duration_ms: 3000 }, diagram_id: diagram.id, highlights: [] }] } }).eq("tour_id", tourId).select("id").single(), "draft");
  const saveDraft = async () => must(await service.from("tour_drafts").select("id,content").eq("tour_id", tourId).single(), "draft");
  const presenterInDb = async () => (await saveDraft()).content.scenes[0].presenter;
  const recordingRow = async () => must(await service.from("recordings").select("*").eq("id", recording.id).single(), "recording row");
  const recordingBefore = JSON.stringify(await recordingRow());

  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  await context.addInitScript(() => window.localStorage.setItem("codetrail.studio.monitor", "preview"));
  const page = await context.newPage();
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
  });
  await signIn(page, user);
  await page.goto(`${APP}/tours/${tourId}`);
  const monitor = page.getByTestId("monitor");
  await monitor.waitFor({ timeout: 20000 });
  const face = monitor.locator(".stage__face");
  await face.waitFor();
  await page.waitForFunction(() => document.querySelector('[data-testid="monitor"] .stage__face video')?.readyState >= 2, null, { timeout: 20000 });
  const panel = page.locator(".stage-tools details.rec-look");
  await panel.locator("summary").click();
  const select = panel.getByLabel("Lighting look");

  check("The Camera panel has a Lighting choice, set to None at first", (await select.inputValue()) === "none" && (await face.getByTestId("face-light").count()) === 0);
  const options = await select.locator("option").allInnerTexts();
  check("It offers the six looks by name", options.join("|") === "None|Window blinds|Moody warm light|Red and blue neon|Blue night|Neon green sign|Golden backlight", options.join("|"));

  const shot = async (name) => process.env.SHOTS_DIR && (await face.screenshot({ path: `${process.env.SHOTS_DIR}/light-${name}.png` }));
  await shot("none");
  const looks = [["window", "Window blinds"], ["warm", "Moody warm light"], ["neon", "Red and blue neon"], ["night", "Blue night"], ["green", "Neon green sign"], ["golden", "Golden backlight"]];
  for (const [id, name] of looks) {
    await select.selectOption({ label: name });
    await face.getByTestId("face-light").first().waitFor({ timeout: 10000 });
    const count = await face.getByTestId("face-light").count();
    const filter = await face.evaluate((element) => element.style.getPropertyValue("--face-filter"));
    await waitSaved(page);
    const stored = await presenterInDb();
    check(`${name}: overlays are drawn on the picture, a filter is set, and the name is stored`, count >= 2 && /brightness\(/.test(filter) && stored?.light === id, `${count} overlays, ${filter}, stored ${stored?.light}`);
    await shot(id);
  }

  // The overlays stay inside the frame.
  const frameBox = await face.boundingBox();
  const overlayBox = await face.getByTestId("face-light").first().boundingBox();
  check("The overlays are exactly as big as the camera frame, so its shape clips them", Math.abs(frameBox.width - overlayBox.width) <= 6 && Math.abs(frameBox.height - overlayBox.height) <= 6 && Math.abs(frameBox.x - overlayBox.x) <= 4);
  check("An overlay does not catch the mouse, so the frame can still be dragged", await face.getByTestId("face-light").first().evaluate((element) => getComputedStyle(element).pointerEvents === "none"));
  check("The hint describes the look in plain words", /golden light from behind/i.test(await panel.innerText()));

  // The recording is never touched.
  check("Choosing looks changes nothing in the recording row or its file", JSON.stringify(await recordingRow()) === recordingBefore && statSync(recordingKey).size === recording.size_bytes);

  // It works together with the camera look sliders.
  await select.selectOption({ label: "Red and blue neon" });
  await panel.getByLabel("Brightness").fill("120");
  await waitSaved(page);
  const stored = await presenterInDb();
  const filter = await face.evaluate((element) => element.style.getPropertyValue("--face-filter"));
  check("The brightness slider and the lighting look multiply (120% of 78% is 94%)", stored?.look?.brightness === 120 && stored?.light === "neon" && /brightness\(94%\)/.test(filter), filter);

  // Published, a signed-out viewer sees it.
  must(await dataClient.rpc("publish_tour", { p_tour_id: tourId, p_visibility: "unlisted" }), "publish");
  const viewerContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const viewer = await viewerContext.newPage();
  await viewer.goto(`${APP}/t/${slug}?chapters=1`);
  await viewer.getByTestId("player").waitFor({ timeout: 20000 });
  await viewer.locator(".stage__face").waitFor({ timeout: 20000 });
  check("A signed-out viewer of the published tour sees the same lighting", (await viewer.locator(".stage__face [data-testid=face-light]").count()) === 2 && /brightness\(94%\)/.test(await viewer.locator(".stage__face").evaluate((element) => element.style.getPropertyValue("--face-filter"))));
  await viewerContext.close();
  // Changing the look afterwards does not change the published version.
  await select.selectOption({ label: "None" });
  await waitSaved(page);
  const afterNone = await presenterInDb();
  check("None takes the look away and stores no name", afterNone && !("light" in afterNone) && (await face.getByTestId("face-light").count()) === 0);
  const published = must(await service.from("tour_versions").select("content").eq("tour_id", tourId).order("version", { ascending: false }).limit(1).single(), "version");
  check("The published version keeps the look it was published with", published.content.tour.scenes[0].presenter?.light === "neon");

  // A phone.
  const phone = await browser.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true });
  const mobile = await phone.newPage();
  await mobile.goto(`${APP}/t/${slug}?chapters=1`);
  await mobile.getByTestId("player").waitFor({ timeout: 20000 });
  const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("On a phone the lit camera does not make the page scroll sideways", overflow <= 1, `${overflow}px`);
  await phone.close();
  check("No script errors in the browser", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "));
} catch (error) {
  console.error(error);
  check("The test ran to the end", false, String(error.message ?? error).slice(0, 220));
} finally {
  await browser.close();
  for (const user of users) await admin.deleteUser({ userId: user.id }).catch(() => {});
  if (recordingKey) rmSync(recordingKey, { force: true });
  rmSync(work, { recursive: true, force: true });
}
const failed = results.filter((item) => !item.pass);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
