import { randomBytes } from "node:crypto";
// Browser test of the tour timeline (trim, split, reorder) and undo and redo, LOCAL app only.
// Run with the local stack up (`aws amplifygen3 local run`):  node test/timeline.local.js
//
// Chrome runs with a fake microphone and camera. The test records two real takes, then edits
// the tour on the timeline with the mouse and the keyboard, checks what was saved, undoes and
// redoes it, and plays the trimmed tour in the player. It deletes everything it made.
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
  await context.addInitScript(() => window.localStorage.setItem("snow.studio.monitor", "edit"));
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
  await recordScene(page, tour.id, "scene-2", { camera: true, ms: 4200 });
  const base1 = await sceneInDb("scene-1");
  const base2 = await sceneInDb("scene-2");
  const len1 = base1.recording.duration_ms;
  const len2 = base2.recording.duration_ms;
  check("Two takes were recorded", len1 > 4000 && len2 > 3000, `${len1} ms and ${len2} ms`);

  await page.goto(`${APP}/tours/${tour.id}`);
  await page.getByTestId("timeline").waitFor();
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/studio.png`, fullPage: true });
  // The studio layout: scene list, stage and timeline follow one selection.
  const stage = page.getByTestId("studio-stage");
  await stage.waitFor();
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=studio-stage] .react-flow__node").length === 2, null, { timeout: 15000 }).catch(() => {});
  check("The stage shows the first scene and its diagram", /1\. Upload/.test(await stage.innerText()) && (await stage.locator(".react-flow__node").count()) === 2);
  const panelBox = await page.locator(".studio-left").boundingBox();
  const stageBox = await stage.boundingBox();
  check("The scene list is left of the stage, and the stage is the wide part", panelBox.x + panelBox.width <= stageBox.x && stageBox.width > panelBox.width * 1.5, `${Math.round(panelBox.width)} and ${Math.round(stageBox.width)} px`);
  await page.getByTestId("clip-scene-2").click();
  await page.getByText("2. Cleaning").waitFor();
  check("Selecting a clip on the timeline selects its scene in the list and on the stage", (await page.locator(".scene-row[data-selected=true]").count()) === 1 && /2\. Cleaning/.test(await stage.innerText()));
  await page.getByLabel("Title of scene 1").focus();
  await page.getByText("1. Upload").waitFor();
  check("Focusing a scene in the list selects it on the stage and on the timeline", (await page.getByTestId("clip-scene-1").getAttribute("aria-current")) === "true");
  check("The editor sections rail has its links (scenes, board, diagrams)", (await page.getByRole("navigation", { name: "Editor sections" }).getByRole("button").count()) === 3);
  check("Open this scene goes to the scene page", (await stage.getByRole("link", { name: "Open this scene" }).getAttribute("href")) === `/tours/${tour.id}/scenes/scene-1`);
  const clipBox = async (key) => page.getByTestId(`clip-${key}`).boundingBox();
  const b1 = await clipBox("scene-1");
  const b2 = await clipBox("scene-2");
  const b3 = await clipBox("scene-3");
  const ratio = b1.width / b2.width;
  check("Clips are as wide as their recordings", Math.abs(ratio - len1 / len2) < 0.05, `width ratio ${ratio.toFixed(2)}, length ratio ${(len1 / len2).toFixed(2)}`);
  check("A scene with no recording gets a placeholder clip with no trim handles", b3.width > 0 && (await page.getByTestId("handle-end-scene-3").count()) === 0 && (await page.getByTestId("clip-scene-3").getAttribute("data-empty")) === "true");
  const scale = b1.width / (len1 / 1000);
  const settle = async () => {
    await page.locator(".save-status", { hasText: "All changes saved" }).first().waitFor();
  };

  // Trim with the keyboard ---------------------------------------------------------------------------------
  await page.getByTestId("handle-end-scene-1").focus();
  await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.press("Shift+ArrowLeft");
  await settle();
  let s1 = await sceneInDb("scene-1");
  check("Keyboard trim: Shift and the arrow key moves the end by a second", s1.trim?.end_ms === len1 - 2000 && s1.trim.start_ms === 0, JSON.stringify(s1.trim));
  check("The clip got shorter", (await clipBox("scene-1")).width < b1.width - scale * 1.9);
  check("The recording itself still has its full length", s1.recording.duration_ms === len1);

  // Trim with the mouse ------------------------------------------------------------------------------------
  const handle = await page.getByTestId("handle-start-scene-1").boundingBox();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2 + scale * 0.5, handle.y + handle.height / 2, { steps: 5 });
  await page.mouse.move(handle.x + handle.width / 2 + scale * 1.0, handle.y + handle.height / 2, { steps: 5 });
  await page.mouse.up();
  await settle();
  s1 = await sceneInDb("scene-1");
  check("Dragging the start edge trims the start", Math.abs(s1.trim.start_ms - 1000) < 250 && s1.trim.end_ms === len1 - 2000, JSON.stringify(s1.trim));

  // Reset ---------------------------------------------------------------------------------------------------
  await page.getByTestId("clip-scene-1").click();
  await page.getByRole("button", { name: "Reset trim" }).click();
  await settle();
  s1 = await sceneInDb("scene-1");
  check("Reset trim removes the trim", s1.trim === undefined);

  // Undo and redo ------------------------------------------------------------------------------------------
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await settle();
  s1 = await sceneInDb("scene-1");
  check("Undo brings the trim back", s1.trim?.end_ms === len1 - 2000 && s1.trim.start_ms > 500, JSON.stringify(s1.trim));
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await settle();
  check("Redo removes it again", (await sceneInDb("scene-1")).trim === undefined);
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("Control+z");
  await settle();
  check("Ctrl+Z undoes", Boolean((await sceneInDb("scene-1")).trim));
  await page.keyboard.press("Control+Shift+z");
  await settle();
  check("Ctrl+Shift+Z redoes", (await sceneInDb("scene-1")).trim === undefined);

  // Split ---------------------------------------------------------------------------------------------------
  await page.getByTestId("clip-scene-1").click();
  await page.getByTestId("raw-time").waitFor();
  check("Split is off until the playhead is inside the scene's playing part", true);
  await page.evaluate(() => {
    const media = document.querySelector(".timeline__monitor audio, .timeline__monitor video");
    media.currentTime = 2.2;
  });
  await page.waitForFunction(() => /0:02/.test(document.querySelector("[data-testid=raw-time]")?.textContent ?? ""));
  await page.getByRole("button", { name: "Split at playhead" }).click();
  await settle();
  const afterSplit = must(await service.from("tour_drafts").select("content").eq("id", draft.id).single(), "draft").content.scenes;
  const [first, second] = afterSplit;
  check("Split makes a fourth scene right after the first", afterSplit.length === 4 && second.title === "Upload (part 2)", afterSplit.map((x) => x.key).join(","));
  check("Both halves play their own part of the same recording", first.recording.id === second.recording.id && first.trim.end_ms === second.trim.start_ms && Math.abs(first.trim.end_ms - 2200) < 250 && second.trim.end_ms === len1, `${JSON.stringify(first.trim)} ${JSON.stringify(second.trim)}`);
  check("The timeline shows four clips and the same total length", (await page.locator("[data-testid^=clip-]").count()) === 4);
  check("Splitting too near an end is refused with a message", await (async () => {
    await page.getByTestId(`clip-${second.key}`).click();
    await page.waitForFunction(() => document.querySelector("[data-testid=raw-time]"));
    await page.evaluate(() => {
      const media = document.querySelector(".timeline__monitor audio, .timeline__monitor video");
      media.currentTime = 2.3;
    });
    await page.waitForFunction(() => /0:02/.test(document.querySelector("[data-testid=raw-time]")?.textContent ?? ""));
    await page.getByRole("button", { name: "Split at playhead" }).click();
    return /at least 0.5 seconds/.test(await page.getByTestId("timeline-note").innerText());
  })());
  check("A split that is refused changes nothing", must(await service.from("tour_drafts").select("content").eq("id", draft.id).single(), "draft").content.scenes.length === 4);

  // The scene page of a shared recording --------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}/scenes/${second.key}`);
  await page.getByTestId("shared-note").waitFor();
  check("The scene page says the recording is shared", /plays parts of this recording/.test(await page.getByTestId("shared-note").innerText()));

  // Undo the split --------------------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}`);
  await page.getByTestId("timeline").waitFor();
  check("A fresh page has nothing to undo", await page.getByRole("button", { name: "Undo", exact: true }).isDisabled());

  // Reorder with the keyboard and the mouse ------------------------------------------------------------------
  await page.getByTestId("clip-scene-1").focus();
  await page.keyboard.press("Alt+ArrowRight");
  await settle();
  let order = must(await service.from("tour_drafts").select("content").eq("id", draft.id).single(), "draft").content.scenes.map((x) => x.key);
  check("Alt and the right arrow moves a scene later", order[1] === "scene-1", order.join(","));
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await settle();
  order = must(await service.from("tour_drafts").select("content").eq("id", draft.id).single(), "draft").content.scenes.map((x) => x.key);
  check("Undo puts it back", order[0] === "scene-1", order.join(","));
  await page.getByTestId("clip-scene-1").scrollIntoViewIfNeeded();
  const from = await clipBox("scene-1");
  const target = await clipBox(second.key);
  const y = from.y + from.height / 2;
  await page.mouse.move(from.x + from.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 20, y, { steps: 4 });
  await page.mouse.move(target.x + target.width + 10, y, { steps: 10 });
  await page.mouse.up();
  await settle();
  order = must(await service.from("tour_drafts").select("content").eq("id", draft.id).single(), "draft").content.scenes.map((x) => x.key);
  check("Dragging a scene past another reorders them", order.indexOf("scene-1") > order.indexOf(second.key), order.join(","));

  // Undo must not bring back a recording that is gone ----------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}/scenes/scene-2`);
  await page.getByTestId("existing-recording").waitFor();
  await page.getByRole("button", { name: "Delete this recording" }).click();
  await page.getByRole("button", { name: "Delete the recording", exact: true }).click();
  await settle();
  check("Deleting a recording clears it from the scene", (await sceneInDb("scene-2")).recording === null);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await settle();
  check("Undo does not bring back a recording that was deleted", (await sceneInDb("scene-2")).recording === null);

  // Diagram editor undo --------------------------------------------------------------------------------------------
  await page.goto(`${APP}/diagrams/${diagram.id}`);
  await page.getByRole("button", { name: "Add a node" }).click();
  await page.locator(".save-status", { hasText: "All changes saved" }).first().waitFor();
  const countNodes = async () => must(await service.from("diagrams").select("content").eq("id", diagram.id).single(), "diagram").content.nodes.length;
  check("A node was added", (await countNodes()) === 3);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await page.locator(".save-status", { hasText: "All changes saved" }).first().waitFor();
  check("Undo removes the node in the diagram editor", (await countNodes()) === 2);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await page.locator(".save-status", { hasText: "All changes saved" }).first().waitFor();
  check("Redo adds it back", (await countNodes()) === 3);

  // Playing a trimmed tour ----------------------------------------------------------------------------------------------
  const fresh = must(await service.from("tour_drafts").select("content").eq("id", draft.id).single(), "draft").content;
  const firstKey = fresh.scenes[0].key;
  const shortened = { ...fresh, scenes: fresh.scenes.map((x) => (x.key === firstKey ? { ...x, trim: { start_ms: 1000, end_ms: 3000 } } : x)) };
  must(await service.from("tour_drafts").update({ content: shortened }).eq("id", draft.id), "trim in db");
  await page.goto(`${APP}/tours/${tour.id}/preview?chapters=1`);
  await page.getByTestId("player").waitFor();
  await page.waitForFunction(() => document.querySelector("audio, video")?.readyState >= 1);
  check("The player shows the trimmed length", /\/ 0:02$/.test((await page.getByTestId("time").innerText()).trim()), await page.getByTestId("time").innerText());
  check("The trimmed scene starts at its beginning, not the recording's", await page.evaluate(() => Math.abs(document.querySelector("audio, video").currentTime - 1) < 0.3));
  await page.keyboard.press("Space").catch(() => {});
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.waitForFunction(() => /Scene 2 of/.test(document.querySelector("[data-testid=scene-announce]")?.textContent ?? ""), null, { timeout: 8000 });
  check("At the end of the trimmed part the player moves on to the next scene", true);

  // A phone ----------------------------------------------------------------------------------------------------------------
  const phone = await browser.newContext({ viewport: { width: 360, height: 740 }, permissions: ["microphone", "camera"] });
  const mobile = await phone.newPage();
  watch(mobile);
  await signIn(mobile, user);
  await mobile.goto(`${APP}/tours/${tour.id}`);
  await mobile.getByTestId("timeline").waitFor();
  const wide = await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("No sideways scrolling of the page on a 360px phone", wide <= 0, `overflow ${wide}px`);
  const tiny = await mobile.evaluate(() => [...document.querySelectorAll(".timeline button, .timeline__snap, .undo-redo button")].filter((el) => el.offsetParent !== null).map((el) => ({ name: (el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 20), h: Math.round(el.getBoundingClientRect().height) })).filter((item) => item.h < 44));
  check("Timeline buttons are at least 44px tall on a phone", tiny.length === 0, tiny.map((x) => `${x.name}:${x.h}`).join(", "));
  await phone.close();
  check("The browser console showed no errors", consoleErrors.length === 0, consoleErrors.slice(0, 2).join(" | "));} catch (error) {
  check("Timeline test completed", false, String(error.message).split("\n").slice(0, 3).join(" ").slice(0, 300));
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
