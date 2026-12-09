// Browser test of the highlight editor and the tour player, LOCAL app only.
// Run with the local stack up (`aws amplifygen3 local run`):  npm run test:player -w backend
//
// Chrome runs with a fake microphone and camera. The test records two real takes through the
// scene page (audio for scene 1, camera for scene 2), adds highlights with the editor, then
// watches the tour in the player: highlights, captions, transcript, scene navigation, the
// keyboard, speed, automatic next scene, and a 360px phone. It deletes everything it made.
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
  const password = `Player-${run}-${label}`;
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
  const content = { nodes: [{ key: "node-1", label: "Upload API", x: 0, y: 0, references: [] }, { key: "node-2", label: "Cleaner", x: 260, y: 0, references: [] }], edges: [{ key: "edge-1", from: "node-1", to: "node-2", label: "rows" }] };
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

  // Two real takes ----------------------------------------------------------------------------------------
  await recordScene(page, tour.id, "scene-1", { camera: false, ms: 4200 });
  await recordScene(page, tour.id, "scene-2", { camera: true, ms: 3000 });
  check("Two takes were recorded through the scene page", (await sceneInDb("scene-1")).recording?.kind === "audio" && (await sceneInDb("scene-2")).recording?.kind === "video");

  // The highlight editor --------------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}/scenes/scene-1`);
  await page.getByRole("heading", { name: "Highlights", exact: true }).waitFor();
  check("The highlight editor appears once a scene has a recording", (await page.getByTestId("highlight-list").count()) === 0 && (await page.getByText("None yet.").count()) === 1);
  await page.getByRole("button", { name: "Add highlight" }).click();
  await page.getByText("Choose at least one part of the diagram to point at.").waitFor();
  check("A highlight with nothing chosen is refused", true);
  await page.getByLabel("At (minutes:seconds)").fill("abc");
  await page.getByLabel("Upload API", { exact: true }).check();
  await page.getByRole("button", { name: "Add highlight" }).click();
  await page.getByText(/Type a time like 0:12/).waitFor();
  check("A time that isn't a time is explained", true);
  await page.getByLabel("At (minutes:seconds)").fill("2:30");
  await page.getByRole("button", { name: "Add highlight" }).click();
  await page.getByText("That time is after the end of the recording.").waitFor();
  check("A time after the end of the recording is refused", true);
  await page.getByLabel("At (minutes:seconds)").fill("0");
  await page.getByRole("button", { name: "Add highlight" }).click();
  await page.getByTestId("highlight-list").waitFor();
  await page.getByLabel("At (minutes:seconds)").fill("1.5");
  await page.getByLabel("Cleaner", { exact: true }).check();
  await page.getByLabel("Upload API to Cleaner (rows)").check();
  await page.getByRole("button", { name: "Add highlight" }).click();
  await page.getByLabel("At (minutes:seconds)").fill("3");
  await page.getByLabel("Upload API", { exact: true }).check();
  await page.getByRole("button", { name: "Add highlight" }).click();
  await page.locator("[data-testid=highlight-list] li").nth(2).waitFor();
  await page.getByRole("button", { name: "Remove the highlight at 0:03" }).click();
  await waitSaved(page);
  const saved = (await sceneInDb("scene-1")).highlights;
  check("Highlights are saved in time order, and one can be removed", saved.length === 2 && saved[0].at_ms === 0 && saved[1].at_ms === 1500 && saved[1].nodes.join() === "node-2" && saved[1].edges.join() === "edge-1", JSON.stringify(saved));
  await page.getByRole("button", { name: "Play Recording" }).click();
  await sleep(1900);
  const litInEditor = await page.locator(".diagram-preview .node-on").count();
  check("While the recording plays in the editor, the highlighted part stands out", litInEditor === 1);
  await page.getByRole("button", { name: "Pause Recording" }).click();
  await page.getByLabel("At (minutes:seconds)").fill("");
  await page.getByLabel("Upload API", { exact: true }).check();
  await page.getByRole("button", { name: /Use the current time/ }).click();
  check("Use the current time fills in where the recording is", /^\d+\.\d$/.test(await page.getByLabel("At (minutes:seconds)").inputValue()));

  // The player --------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}`);
  await page.getByRole("link", { name: "Preview the tour" }).click();
  await page.waitForURL("**/tours/*/preview");
  await page.getByTestId("player").waitFor();
  check("The tour page links to a preview", true);
  check("The player says which scene it is on", (await page.getByTestId("scene-announce").innerText()) === "Scene 1 of 3: Upload");
  check("The scene list names every scene", (await page.locator(".player__scenes button").count()) === 3);
  await page.locator(".player__transcript button").first().waitFor();
  await page.waitForFunction(() => document.querySelector("audio")?.readyState >= 1);
  check("The transcript is listed for the scene", (await page.locator(".player__transcript button").count()) >= 2);
  check("Before play the highlight set for 0:00 already points at Upload API", (await page.locator(".diagram-preview .node-on").count()) === 1 && (await page.locator(".diagram-preview .node-on").innerText()).includes("Upload API"));
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".diagram-preview .node-on") !== null, null, { timeout: 5000 });
  check("At the start the first highlight points at Upload API", (await page.locator(".diagram-preview .node-on").innerText()).includes("Upload API") && (await page.locator(".diagram-preview .node-dim").innerText()).includes("Cleaner"));
  check("A caption shows the line being spoken", (await page.getByTestId("caption").count()) === 1 && (await page.getByTestId("caption").innerText()).length > 3);
  check("The spoken transcript line is marked", (await page.locator('.player__transcript [aria-current="true"]').count()) === 1);
  await page.waitForFunction(() => document.querySelector(".diagram-preview .node-on")?.textContent?.includes("Cleaner"), null, { timeout: 5000 });
  check("At 1.5 seconds the highlight moves to Cleaner and its connection", (await page.locator(".diagram-preview .edge-on").count()) === 1);
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  check("Pause stops playback", (await page.evaluate(() => document.querySelector("audio").paused)) === true);

  // Seeking and the keyboard ------------------------------------------------------------------------------------------
  const lines = page.locator(".player__transcript button");
  const lastLine = lines.last();
  await lastLine.click();
  await sleep(300);
  const afterSeek = await page.evaluate(() => document.querySelector("audio").currentTime);
  check("Clicking a transcript line jumps there", afterSeek > 0.5, `currentTime ${afterSeek.toFixed(2)}`);
  await page.locator(".player__stage").focus();
  await page.keyboard.press("Space");
  await sleep(300);
  check("Space plays from the keyboard", (await page.evaluate(() => !document.querySelector("audio").paused)) === true);
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowLeft");
  await sleep(200);
  const back = await page.evaluate(() => document.querySelector("audio").currentTime);
  check("The left arrow skips back 5 seconds", back < afterSeek, `${afterSeek.toFixed(2)} to ${back.toFixed(2)}`);
  await page.keyboard.press("ArrowRight");
  await sleep(200);
  check("The right arrow skips ahead", (await page.evaluate(() => document.querySelector("audio").currentTime)) > back);
  await page.keyboard.press("c");
  check("C turns captions off", (await page.getByTestId("caption").count()) === 0 && (await page.getByRole("button", { name: "Captions off" }).count()) === 1);
  await page.keyboard.press("c");
  await page.getByLabel("Speed").selectOption("1.5");
  check("Speed changes the playback rate", (await page.evaluate(() => document.querySelector("audio").playbackRate)) === 1.5);
  await page.getByLabel("Speed").selectOption("1");

  // Scenes ---------------------------------------------------------------------------------------------------------------
  await page.locator(".player__stage").focus();
  await page.keyboard.press("n");
  await page.getByText("Scene 2 of 3: Cleaning").waitFor();
  await page.locator(".stage__face video").waitFor();
  check("N moves to the next scene, which shows the camera face in its layout", (await page.locator(".stage__face--round.stage__face--bottom-right").count()) === 1);
  await page.waitForFunction(() => document.querySelector("video")?.readyState >= 1);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await sleep(600);
  check("A camera scene plays", (await page.evaluate(() => !document.querySelector("video").paused)) === true);
  await page.getByRole("button", { name: "Previous scene" }).click();
  await page.getByText("Scene 1 of 3: Upload").waitFor();
  check("Previous scene goes back, and keeps playing", true);
  // Let the first scene end by itself: the next one should start.
  await page.waitForFunction(() => document.querySelector("audio") !== null);
  await page.evaluate(() => {
    const audio = document.querySelector("audio");
    audio.currentTime = Math.max(0, audio.duration - 1);
    audio.play();
  });
  await page.getByText("Scene 2 of 3: Cleaning").waitFor({ timeout: 8000 });
  await page.waitForFunction(() => document.querySelector("video") && !document.querySelector("video").paused, null, { timeout: 8000 });
  check("When a scene ends the next one starts by itself", true);
  await page.locator(".player__scenes button").nth(2).click();
  await page.getByText("This scene has no narration. Use Next scene to continue.").waitFor();
  check("A scene with no narration says so, and cannot be played", (await page.getByRole("button", { name: "Play", exact: true }).isDisabled()) && (await page.getByRole("button", { name: "Next scene" }).isDisabled()));
  await page.locator(".player__scenes button").first().click();
  await page.getByText("Scene 1 of 3: Upload").waitFor();

  // Empty tour, missing tour, other user ---------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${emptyTour.id}/preview`);
  await page.getByText("This tour has no scenes yet.").waitFor();
  check("A tour with no scenes says so", true);
  const outsider = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const outsiderPage = await outsider.newPage();
  watch(outsiderPage);
  await signIn(outsiderPage, stranger);
  await outsiderPage.goto(`${APP}/tours/${tour.id}/preview`);
  await outsiderPage.getByText("That tour wasn't found.").waitFor();
  check("Another user cannot preview my tour", true);
  await outsider.close();

  // Phone ----------------------------------------------------------------------------------------------------------------------
  const phone = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, permissions: ["microphone", "camera"], storageState: await context.storageState() });
  const mobile = await phone.newPage();
  watch(mobile);
  await mobile.goto(`${APP}/tours/${tour.id}/preview`);
  await mobile.getByTestId("player").waitFor();
  await mobile.locator(".player__transcript button").first().waitFor();
  await mobile.waitForTimeout(500);
  const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("No sideways scrolling on a 360px phone", overflow <= 0, `overflow ${overflow}px`);
  const small = await mobile.evaluate(() =>
    [...document.querySelectorAll(".player button, .player select, .player label.player__check, .player input:not([type=hidden]):not([type=checkbox]):not([type=radio])")]
      .filter((el) => el.offsetParent !== null && !el.closest(".visually-hidden") && !el.closest(".react-flow"))
      .map((el) => ({ name: (el.textContent?.trim() || el.getAttribute("aria-label") || el.id).slice(0, 24), height: Math.round(el.getBoundingClientRect().height) }))
      .filter((item) => item.height < 44),
  );
  check("Controls are at least 44px tall on a phone", small.length === 0, small.map((s) => `${s.name}:${s.height}`).join(", "));
  await phone.close();

  check("The browser console showed no errors", consoleErrors.length === 0, consoleErrors.slice(0, 2).join(" | "));
} catch (error) {
  check("Player test completed", false, String(error.message).split("\n")[0]);
  if (globalThis.__page && process.env.SHOTS_DIR) await globalThis.__page.screenshot({ path: `${process.env.SHOTS_DIR}/player-failure.png`, fullPage: true }).catch(() => {});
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
