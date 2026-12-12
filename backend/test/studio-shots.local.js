import { randomBytes } from "node:crypto";
// Takes screenshots of the studio at several window sizes into SHOTS_DIR. LOCAL app only.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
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
  const email = `player-${label}-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Player ${label}`, data: { emailVerified: true } });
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
const waitSaved = (page) => page.locator(".save-status", { hasText: "All changes saved" }).waitFor();

// Confirms the scene's diagram, records a take of about `ms` milliseconds, saves it.
async function recordScene(page, tourId, sceneKey, { camera, ms }) {
  await page.goto(`${APP}/tours/${tourId}/scenes/${sceneKey}`);
  await page.getByRole("button", { name: "Confirm the diagram" }).click();
  await page.getByTestId("confirmed").waitFor();
  if (camera) await page.getByLabel("Audio and camera").check();
  await page.getByRole("button", { name: camera ? "Turn on microphone and camera" : "Turn on microphone", exact: true }).click();
  await page.getByRole("button", { name: "Start recording" }).click();
  if (process.env.DEBUG_CONSOLE) console.log("  step: recording", sceneKey);
  await sleep(ms);
  if (process.env.DEBUG_CONSOLE) console.log("  step: stopping", sceneKey, await page.getByTestId("clock").innerText().catch(() => "no clock"));
  await page.getByRole("button", { name: "Stop recording" }).click();
  if (process.env.DEBUG_CONSOLE) console.log("  step: stopped", sceneKey, (await page.locator(".record-panel").innerText().catch(() => "")).slice(0, 160).replace(/\n/g, " | "));
  await page.getByRole("button", { name: "Save this recording" }).click();
  await page.getByTestId("existing-recording").waitFor({ timeout: 30000 });
  await waitSaved(page);
  await page.locator("[data-testid=transcript] textarea").first().waitFor({ timeout: 30000 });
}

const browser = await chromium.launch({ executablePath: chromePath, headless: true, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
try {
  const user = await makeUser("a");
  const stranger = await makeUser("b");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "player", github_name: `demo-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "f".repeat(40), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const MAIN_PY = ["import os", "", "def upload(path):", "    data = open(path).read()", "    return clean(data)", "", "class Cleaner:", "    def run(self, rows):", "        return [r.strip() for r in rows]", "", "VALUE = 1", ""].join("\n");
  const UTIL_PY = ["def clean(data):", "    return data.strip()", ""].join("\n");
  const content = {
    nodes: [
      { key: "node-1", label: "Upload API", x: 0, y: 0, references: [{ path: "app/main.py", start_line: 3, end_line: 5, symbol: "app.main.upload" }, { path: "app/util.py", start_line: 1, end_line: 2 }] },
      { key: "node-2", label: "Cleaner", x: 260, y: 0, references: [{ path: "app/main.py", start_line: 7, end_line: 9 }, { path: "gone/missing.py", start_line: 1, end_line: 1 }] },
    ],
    edges: [{ key: "edge-1", from: "node-1", to: "node-2", label: "rows" }] };
  must(
    await service.from("snapshot_files").insert([
      { snapshot_id: snap.id, owner_id: user.id, path: "app/main.py", language: "python", support_level: "deep", size_bytes: MAIN_PY.length, line_count: 12 },
      { snapshot_id: snap.id, owner_id: user.id, path: "app/util.py", language: "python", support_level: "deep", size_bytes: UTIL_PY.length, line_count: 3 },
    ]),
    "files",
  );
  for (const [path, text] of [["app/main.py", MAIN_PY], ["app/util.py", UTIL_PY]]) {
    const full = resolve(storageRoot, "snapshots", snap.id, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, text);
  }
  const diagram = must(await service.from("diagrams").insert({ owner_id: user.id, repository_id: repo.id, snapshot_id: snap.id, name: "Upload flow", content }).select("id").single(), "diagram");
  const tour = must(await service.from("tours").insert({ owner_id: user.id, repository_id: repo.id, title: "Player tour" }).select("id").single(), "tour");
  const scene = (key, title, diagram_id) => ({ key, title, notes: "", recording: null, diagram_id, highlights: [] });
  const emptyTour = must(await service.from("tours").insert({ owner_id: user.id, repository_id: repo.id, title: "Empty tour" }).select("id").single(), "empty tour");
  must(await service.from("tour_drafts").insert({ tour_id: emptyTour.id, owner_id: user.id, snapshot_id: snap.id, content: { schema: 2, scenes: [] } }), "empty draft");
  const draft = must(
    await service.from("tour_drafts").insert({ tour_id: tour.id, owner_id: user.id, snapshot_id: snap.id, content: { schema: 2, scenes: [scene("scene-1", "Upload", diagram.id), scene("scene-2", "Cleaning", diagram.id), scene("scene-3", "No narration", null)] } }).select("id").single(),
    "draft",
  );
  const sceneInDb = async (key) => must(await service.from("tour_drafts").select("content").eq("id", draft.id).single(), "draft").content.scenes.find((item) => item.key === key);

  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, permissions: ["microphone", "camera"] });
  await context.addInitScript(() => window.localStorage.setItem("codetrail.studio.monitor", "edit"));
  const page = await context.newPage();
  const watch = (target) => {
    target.on("pageerror", (error) => consoleErrors.push(error.message));
    if (process.env.DEBUG_CONSOLE) target.on("console", (message) => console.log("  [browser]", message.type(), message.text().slice(0, 200)));
    target.on("console", (message) => {
      if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
    });
  };
  watch(page);
  globalThis.__page = page;
  await signIn(page, user);
  await recordScene(page, tour.id, "scene-1", { camera: false, ms: 5200 });
  const rec = (await sceneInDb("scene-1")).recording;
  const W = (w, s, e) => ({ w, s, e });
  const words = [W("So", 100, 300), W("the", 1000, 1150), W("upload", 1200, 1600), W("endpoint", 1650, 2100), W("takes", 2150, 2400), W("the", 2450, 2550), W("file", 2600, 2900), W("the", 3500, 3650), W("cleaner", 3700, 4200)];
  const segments = [{ start_ms: 100, end_ms: 2900, text: "So the upload endpoint takes the file" }, { start_ms: 3500, end_ms: 4200, text: "the cleaner fixes it" }];
  await service.from("transcripts").delete().eq("recording_id", rec.id);
  must(await service.from("transcripts").insert({ owner_id: user.id, recording_id: rec.id, engine: "local-test", words, segments }), "transcript");
  const current = must(await service.from("tour_drafts").select("content").eq("id", draft.id).single(), "draft").content;
  must(await service.from("tour_drafts").update({ content: { ...current, scenes: current.scenes.map((scene) => (scene.key === "scene-1" ? { ...scene, highlights: [{ at_ms: 950, nodes: ["node-1"], edges: [] }, { at_ms: 3250, nodes: ["node-2"], edges: [] }], cuts: [{ start_ms: 2950, end_ms: 3450 }] } : scene)) } }).eq("id", draft.id), "scene");
  const out = process.env.SHOTS_DIR;
  for (const [name, w, h] of [["studio-1920", 1920, 1080], ["studio-1366", 1366, 640], ["studio-1092", 1092, 600], ["studio-1024", 1024, 520], ["studio-phone", 360, 740]]) {
    const shot = await browser.newPage({ viewport: { width: w, height: h } });
    await shot.addInitScript(() => window.localStorage.setItem("codetrail.studio.monitor", "edit"));
    await shot.goto(`${APP}/signin`);
    await shot.getByLabel("Email").fill(user.email);
    await shot.getByLabel("Password", { exact: true }).fill(user.password);
    await shot.getByRole("button", { name: "Sign in", exact: true }).click();
    await shot.waitForURL("**/dashboard");
    await shot.goto(`${APP}/tours/${tour.id}`);
    await shot.getByTestId("timeline").waitFor();
    await shot.waitForTimeout(2500);
    await shot.screenshot({ path: `${out}/${name}.png` });
    if (w < 800) {
      await shot.getByRole("button", { name: "Show the scene list" }).click();
      await shot.waitForTimeout(400);
      await shot.screenshot({ path: `${out}/${name}-scenes.png` });
      await shot.mouse.click(340, 400);
    }
    if (w >= 1000) {
      await shot.locator("[data-testid=studio-stage] .react-flow__node").first().click();
      await shot.waitForTimeout(500);
      await shot.screenshot({ path: `${out}/${name}-props.png` });
      await shot.keyboard.press("Escape");
    }
    if (w >= 1000 && w < 1200) {
      await shot.getByRole("button", { name: "Show suggestions and publishing" }).click();
      await shot.waitForTimeout(400);
      await shot.screenshot({ path: `${out}/${name}-right.png` });
    }
    if (w > 1200) {
      await shot.getByRole("button", { name: "Publish", exact: true }).click();
      await shot.waitForTimeout(800);
      await shot.screenshot({ path: `${out}/${name}-publish.png` });
    }
    await shot.goto(`${APP}/tours/${tour.id}/scenes/scene-1`);
    await shot.getByRole("heading", { name: "Highlights", exact: true }).waitFor({ timeout: 20000 });
    await shot.waitForTimeout(800);
    await shot.screenshot({ path: `${out}/${name}-scene.png` });
    await shot.close();
  }
  check("Screenshots taken", true);
} catch (error) {
  check("Screenshots completed", false, String(error.message).split("\n").slice(0, 3).join(" ").slice(0, 300));
  if (globalThis.__page && process.env.SHOTS_DIR) await globalThis.__page.screenshot({ path: `${process.env.SHOTS_DIR}/timeline-failure.png`, fullPage: true }).catch(() => {});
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
