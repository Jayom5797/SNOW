import { randomBytes } from "node:crypto";
// Browser test of the stage's preview monitor, LOCAL app only: a recorded scene opens on what a viewer will see
// (the diagram with the part being discussed lit, the text, the presenter's camera), the Edit view brings back the
// canvas, the choice is remembered, and a scene with nothing recorded opens on the canvas.
// Run with the local stack up:  node test/monitor.local.js
import { existsSync, readFileSync } from "node:fs";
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
  const email = `monitor-${label}-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Monitor ${label}`, data: { emailVerified: true } });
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

const browser = await chromium.launch({ executablePath: chromePath, headless: true, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
try {
  const user = await makeUser("a");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "monitor", github_name: `demo-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "b".repeat(40), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const diagram = must(
    await service.from("diagrams").insert({ owner_id: user.id, repository_id: repo.id, snapshot_id: snap.id, name: "Flow", content: { nodes: [{ key: "node-1", label: "Upload", x: 0, y: 0, references: [] }, { key: "node-2", label: "Clean", x: 260, y: 0, references: [] }], edges: [{ key: "edge-1", from: "node-1", to: "node-2" }] } }).select("id").single(),
    "diagram",
  );
  const tour = must(await service.from("tours").insert({ owner_id: user.id, repository_id: repo.id, title: "Monitor tour" }).select("id").single(), "tour");
  const scene = (key, title, extra = {}) => ({ key, title, notes: "", recording: null, diagram_id: diagram.id, highlights: [], ...extra });
  const draft = must(
    await service.from("tour_drafts").insert({
      tour_id: tour.id,
      owner_id: user.id,
      snapshot_id: snap.id,
      content: { schema: 2, scenes: [scene("scene-1", "Intro", { highlights: [{ at_ms: 0, nodes: ["node-1"], edges: [] }], layers: [{ key: "layer-1", kind: "text", text: "Hello monitor", size: "large", style: "plain", x: 1000, y: 700, w: 8000 }] }), scene("scene-2", "Second")] },
    }).select("id").single(),
    "draft",
  );

  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, permissions: ["microphone", "camera"] });
  const page = await context.newPage();
  globalThis.__page = page;
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
  });
  await signIn(page, user);

  // Record scene 1 with the camera, so the monitor has a face to show.
  await page.goto(`${APP}/tours/${tour.id}/scenes/scene-1`);
  await page.getByRole("button", { name: "Confirm the diagram" }).click();
  await page.getByTestId("confirmed").waitFor();
  await page.getByLabel("Audio and camera").check();
  await page.getByRole("button", { name: "Turn on microphone and camera" }).click();
  await page.getByRole("button", { name: "Start recording" }).click();
  await sleep(2500);
  await page.getByRole("button", { name: "Stop recording" }).click();
  // Chrome's fake devices sometimes hand over an empty first take. The page says so and offers "Try again", which a person would press.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const saved = await page.getByRole("button", { name: "Save this recording" }).waitFor({ timeout: 8000 }).then(() => true).catch(() => false);
    if (saved) break;
    await page.getByRole("button", { name: "Try again" }).click();
    await page.getByRole("button", { name: "Start recording" }).click();
    await sleep(2500);
    await page.getByRole("button", { name: "Stop recording" }).click();
  }
  await page.getByRole("button", { name: "Save this recording" }).click();
  await page.getByTestId("existing-recording").waitFor({ timeout: 30000 });
  await waitSaved(page);

  // A recorded scene opens on the monitor -------------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}`);
  const monitor = page.getByTestId("monitor");
  // The first view is the scene as the video draws it (Remotion), whether or not it has a recording; Preview is one click away.
  await page.getByTestId("remotion-stage").waitFor({ timeout: 30000 });
  check("A recorded scene opens on the Scene view, drawn by Remotion", (await page.getByRole("button", { name: "Scene", exact: true }).getAttribute("aria-pressed")) === "true" && (await page.locator("[data-testid=remotion-stage] [data-node-key]").count()) === 2);
  // The camera is drawn in the Scene view itself, in the frame the export uses (the old Preview tab is gone) ------------------------------------
  const stage = page.getByTestId("remotion-stage");
  check("There is no separate Preview tab: the stage views are Scene and Edit", JSON.stringify(await page.locator(".stage-mode button").allInnerTexts()) === JSON.stringify(["Scene", "Edit"]));
  check("The Scene view is a 16 by 9 screen", await page.evaluate(() => { const box = document.querySelector(".monitor__screen").getBoundingClientRect(); return Math.abs(box.width / box.height - 16 / 9) < 0.03; }));
  check("It draws the diagram", (await stage.locator("[data-node-key]").count()) === 2);
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/monitor.png` });
  check("It has no editing canvas controls", (await page.locator("[data-testid=studio-stage] .react-flow__controls").count()) === 0);
  check("It draws the scene's text", (await stage.innerText()).includes("Hello monitor"));
  await stage.locator("[data-face] video").waitFor({ timeout: 20000 });
  check("It shows the presenter's camera inside the video's frame", (await stage.locator("[data-face] video").getAttribute("src"))?.startsWith("blob:") === true);
  check("The camera makes no sound of its own", await stage.locator("[data-face] video").evaluate((video) => video.muted));
  check("The camera can be selected and moved on the stage", (await page.getByTestId("so-face-camera").count()) === 1);
  check("The camera's panel (size, shape, place, look, lighting) is offered", (await page.locator("summary", { hasText: "Camera" }).count()) >= 1 && (await page.getByLabel("Lighting look").count()) === 1);
  const playButton = page.getByTestId("monitor-play");
  check("Play and Play all sit under the stage", (await playButton.isVisible()) && (await page.getByTestId("monitor-play-all").isVisible()));
  const timeBefore = await page.getByTestId("timeline-time").innerText();
  await playButton.click();
  await page.waitForTimeout(1300);
  check("Play plays the selected scene and the button turns into Pause", /Pause/.test(await playButton.innerText()) && (await page.getByTestId("timeline-time").innerText()) !== timeBefore);
  await playButton.click();
  await page.waitForTimeout(300);
  check("Pause stops it", /Play/.test(await playButton.innerText()) && !/Pause/.test(await playButton.innerText()));
  await page.getByTestId("monitor-play-all").click();
  await page.getByTestId("play-all").waitFor({ timeout: 10000 });
  await page.getByTestId("play-all").locator('[data-testid="video-preview"]').waitFor({ timeout: 60000 }).catch(() => {});
  check("Play all opens the whole video (Remotion) in a window over the studio", (await page.getByTestId("play-all").locator('[data-testid="video-preview"]').count()) === 1);
  await page.getByTestId("play-all").getByRole("button", { name: "Player", exact: true }).click();
  await page.getByTestId("play-all").locator('[data-testid="player"]').waitFor({ timeout: 10000 }).catch(() => {});
  check("The interactive player is one button away", (await page.getByTestId("play-all").locator('[data-testid="player"]').count()) === 1);
  await page.waitForTimeout(1500);
  check("It starts playing by itself", (await page.getByTestId("play-all").getByRole("button", { name: /^Pause/ }).count()) >= 1);
  await page.keyboard.press("Escape");
  // The editing canvas comes back, and the choice sticks ---------------------------------------------------------------------------------
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.locator("[data-testid=studio-stage] .react-flow__controls").waitFor();
  check("Edit brings back the canvas and its tools", (await page.getByRole("button", { name: "Add a node" }).count()) === 1 && (await stage.count()) === 0);
  await page.reload();
  await page.locator("[data-testid=studio-stage] .react-flow__controls").waitFor();
  check("The choice is remembered after a reload", (await page.getByRole("button", { name: "Edit", exact: true }).getAttribute("aria-pressed")) === "true");
  await page.getByRole("button", { name: "Scene", exact: true }).click();
  await stage.waitFor();
  check("Scene switches back", (await stage.count()) === 1);
  // With no choice made, any scene opens on the Scene view, recorded or not -----------------------------------------------------------------
  await page.evaluate(() => window.localStorage.removeItem("snow.studio.monitor"));
  await page.reload();
  await page.getByTestId("remotion-stage").waitFor({ timeout: 30000 });
  check("With no choice made a recorded scene opens on the Scene view", (await page.getByRole("button", { name: "Scene", exact: true }).getAttribute("aria-pressed")) === "true");
  await page.locator(".studio-left .scene-row").nth(1).locator(".scene-row__number").click();
  await page.getByTestId("remotion-stage").waitFor({ timeout: 30000 });
  check("A scene with no recording opens on the Scene view too", (await page.getByRole("button", { name: "Scene", exact: true }).getAttribute("aria-pressed")) === "true");

  // The Preview page opens on the same video (Remotion), with the camera in it ------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}/preview`);
  await page.getByTestId("video-preview").waitFor({ timeout: 60000 });
  await page.locator("[data-testid=video-preview] [data-face] video").first().waitFor({ timeout: 30000 });
  check("The Preview page opens on the video the export draws, with the presenter's camera in it", (await page.getByTestId("player").count()) === 0 && (await page.locator("[data-testid=video-preview] [data-face]").count()) >= 1);
  check("Its video has no sound of its own in the camera picture (the narration plays once)", await page.locator("[data-testid=video-preview] [data-face] video").first().evaluate((video) => video.muted));
  await page.getByTestId("open-interactive").click();
  await page.getByTestId("player").waitFor({ timeout: 20000 });
  check("The interactive player is one link away", /player=1/.test(page.url()));
  // Phone ----------------------------------------------------------------------------------------------------------------------------------
  const phone = await browser.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true });
  const mobile = await phone.newPage();
  await signIn(mobile, user);
  await mobile.goto(`${APP}/tours/${tour.id}`);
  await mobile.getByRole("button", { name: "Scene", exact: true }).waitFor();
  const small = [];
  for (const name of ["Scene", "Edit"]) {
    const box = await mobile.getByRole("button", { name, exact: true }).boundingBox();
    if (!box || box.height < 43.5) small.push(`${name} ${box?.height}`);
  }
  check("On a phone the Scene and Edit buttons are at least 44 px tall", small.length === 0, small.join(", "));
  check("On a phone nothing scrolls sideways", (await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 1);
  await phone.close();
  check("No script errors in the browser", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "));
} catch (error) {
  console.error(error);
  check("The test ran to the end", false, String(error.message ?? error).slice(0, 200));
  if (globalThis.__page && process.env.SHOTS_DIR) await globalThis.__page.screenshot({ path: `${process.env.SHOTS_DIR}/monitor-failure.png`, fullPage: true }).catch(() => {});
} finally {
  await browser.close();
  for (const user of users) await admin.deleteUser({ userId: user.id }).catch(() => {});
}
const failed = results.filter((item) => !item.pass);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
