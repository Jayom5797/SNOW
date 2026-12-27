import { randomBytes } from "node:crypto";
// Browser test of recording on the stage itself, LOCAL app only (Chrome's fake microphone and camera):
// the recorder opens over the stage, shows the live preview, draws the voice on the timeline while it records,
// and a take is saved or thrown away right there. A new take replaces the old recording only once it is saved.
// Run with the local stack up:  node test/record-in-stage.local.js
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
  const email = `recstage-${label}-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Recstage ${label}`, data: { emailVerified: true } });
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
// Chrome's fake devices sometimes hand over an empty first take. The recorder says so and offers "Try again", which is what a person would press.
async function stopAndReview(page, recorder, { again = 1 } = {}) {
  await recorder.getByRole("button", { name: "Stop recording" }).click();
  for (let attempt = 0; attempt <= again; attempt += 1) {
    const outcome = await Promise.race([
      recorder.getByRole("button", { name: "Save this recording" }).waitFor({ timeout: 15000 }).then(() => "review"),
      recorder.getByText("Nothing was recorded").waitFor({ timeout: 15000 }).then(() => "empty"),
    ]).catch(() => "none");
    if (outcome === "review") return true;
    if (outcome !== "empty" || attempt === again) return false;
    await recorder.getByRole("button", { name: "Try again" }).click();
    await page.waitForFunction(() => [...document.querySelectorAll("[data-testid=stage-recorder] button")].some((b) => b.textContent === "Start recording" && !b.disabled), null, { timeout: 20000 });
    await recorder.getByRole("button", { name: "Start recording" }).click();
    await sleep(2200);
    await recorder.getByRole("button", { name: "Stop recording" }).click();
  }
  return false;
}
const waitSaved = (page) => page.locator(".save-status", { hasText: "All changes saved" }).first().waitFor({ timeout: 20000 });

const browser = await chromium.launch({ executablePath: chromePath, headless: true, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
try {
  const user = await makeUser("a");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "recstage", github_name: `demo-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "d".repeat(40), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const diagram = must(
    await service.from("diagrams").insert({ owner_id: user.id, repository_id: repo.id, snapshot_id: snap.id, name: "Flow", content: { nodes: [{ key: "node-1", label: "Upload", x: 0, y: 0, references: [] }, { key: "node-2", label: "Clean", x: 260, y: 0, references: [] }], edges: [{ key: "edge-1", from: "node-1", to: "node-2" }] } }).select("id").single(),
    "diagram",
  );
  const tour = must(await service.from("tours").insert({ owner_id: user.id, repository_id: repo.id, title: "Record tour" }).select("id").single(), "tour");
  const scene = (key, title) => ({ key, title, notes: key === "scene-1" ? "Say hello to the viewer." : "", recording: null, diagram_id: diagram.id, highlights: [] });
  const draft = must(await service.from("tour_drafts").insert({ tour_id: tour.id, owner_id: user.id, snapshot_id: snap.id, content: { schema: 2, scenes: [scene("scene-1", "Intro"), scene("scene-2", "Second")] } }).select("id").single(), "draft");
  const sceneInDb = async (key) => must(await service.from("tour_drafts").select("content").eq("id", draft.id).single(), "draft").content.scenes.find((item) => item.key === key);
  const recordingRows = async () => must(await service.from("recordings").select("id,kind,status,duration_ms").eq("owner_id", user.id), "recordings");

  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, permissions: ["microphone", "camera"] });
  const page = await context.newPage();
  globalThis.__page = page;
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
  });
  await signIn(page, user);
  await page.goto(`${APP}/tours/${tour.id}`);
  await page.getByTestId("studio-stage").waitFor();

  // Open the recorder over the stage -------------------------------------------------------------------------------------
  await page.getByRole("button", { name: "Record this scene" }).click();
  const recorder = page.getByTestId("stage-recorder");
  await recorder.waitFor();
  await recorder.getByRole("button", { name: "Start recording" }).waitFor({ state: "visible" });
  await page.waitForFunction(() => !document.querySelector("[data-testid=stage-recorder] button")?.closest("[data-testid=stage-recorder]").querySelector("[role=status]")?.textContent?.includes("Waiting"));
  await page.waitForFunction(() => [...document.querySelectorAll("[data-testid=stage-recorder] button")].some((b) => b.textContent === "Start recording" && !b.disabled), null, { timeout: 20000 });
  check("Record opens a recorder over the stage, for this scene", (await recorder.getAttribute("aria-label")) === "Recording Intro");
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=stage-recorder] .react-flow__node").length === 2, null, { timeout: 15000 });
  check("The middle shows the live preview with the scene's diagram", (await recorder.locator(".monitor__screen").count()) === 1);
  check("The scene's script is shown beside the preview, ready to read", (await recorder.locator("#rec-script").inputValue()) === "Say hello to the viewer." && /5 words/.test(await recorder.locator(".stage-recorder__script-count").innerText()));
  await recorder.locator("#rec-script").fill("Say hello to the viewer. Then show the upload.");
  await waitSaved(page);
  check("Editing the script saves it with the scene", (await sceneInDb("scene-1")).notes === "Say hello to the viewer. Then show the upload.");
  check("Voice clean-up is on, the extra polish and the camera are off", (await recorder.getByLabel("Clean up my voice").isChecked()) && !(await recorder.getByLabel("Even out my voice").isChecked()) && !(await recorder.getByLabel("Camera", { exact: true }).isChecked()));
  check("There is no camera picture until the camera is turned on", (await recorder.locator("video").count()) === 0);
  await recorder.getByLabel("Camera", { exact: true }).check();
  await recorder.locator("video").waitFor({ timeout: 15000 });
  check("Turning the camera on shows it in the preview", (await recorder.locator("video").getAttribute("aria-label")) === "Your camera, as viewers will see it");
  await page.waitForFunction(() => [...document.querySelectorAll("[data-testid=stage-recorder] button")].some((b) => b.textContent === "Start recording" && !b.disabled), null, { timeout: 20000 });

  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/recorder-ready.png` });
  await recorder.locator("details.rec-look > summary").click();
  await recorder.getByLabel("Camera look preset").selectOption("brighter");
  await waitSaved(page);
  check("A camera look is stored with the scene's face layout", (await sceneInDb("scene-1")).presenter?.look?.brightness === 114);
  check("The live picture is adjusted by it", /brightness\(114%\)/.test((await recorder.locator(".stage__face").getAttribute("style")) ?? ""));
  // A take, thrown away ----------------------------------------------------------------------------------------------------------
  await recorder.getByRole("button", { name: "Start recording" }).click();
  await page.getByTestId("live-wave").waitFor({ timeout: 10000 });
  check("While recording, the narration track draws the voice as it comes in", (await page.getByTestId("live-wave").count()) === 1);
  await sleep(1800);
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/recorder-recording.png` });
  check("The clock runs", /Recording 0:0[1-9]/.test(await recorder.getByTestId("clock").innerText()), await recorder.getByTestId("clock").innerText());
  check("Options cannot be changed in the middle of a take", await recorder.getByLabel("Camera", { exact: true }).isDisabled());
  await stopAndReview(page, recorder);
  check("After stopping, the take can be played, saved, redone or thrown away", (await recorder.getByRole("button", { name: "Record again" }).count()) === 1 && (await recorder.getByRole("button", { name: "Throw it away" }).count()) === 1);
  check("The live voice is gone from the timeline once the take stops", (await page.getByTestId("live-wave").count()) === 0);
  await recorder.getByRole("button", { name: "Throw it away" }).click();
  await recorder.waitFor({ state: "detached" });
  check("Throwing it away closes the recorder and saves nothing", (await sceneInDb("scene-1")).recording === null && (await recordingRows()).length === 0);

  // A take, saved ------------------------------------------------------------------------------------------------------------------
  await page.getByRole("button", { name: "Record this scene" }).click();
  await recorder.waitFor();
  check("The camera choice is remembered for next time", await recorder.getByLabel("Camera", { exact: true }).isChecked());
  await page.waitForFunction(() => [...document.querySelectorAll("[data-testid=stage-recorder] button")].some((b) => b.textContent === "Start recording" && !b.disabled), null, { timeout: 20000 });
  await recorder.getByRole("button", { name: "Start recording" }).click();
  await sleep(2400);
  await stopAndReview(page, recorder);
  await recorder.getByRole("button", { name: "Save this recording" }).click();
  await recorder.waitFor({ state: "detached", timeout: 30000 });
  await waitSaved(page);
  const first = (await sceneInDb("scene-1")).recording;
  check("Saving puts the recording on the scene", Boolean(first?.id) && first.kind === "video" && first.duration_ms > 1500, JSON.stringify(first));
  check("The diagram counts as confirmed", Number.isInteger((await sceneInDb("scene-1")).confirmed_revision));
  await page.getByTestId("remotion-stage").waitFor({ timeout: 30000 });
  check("The stage then shows the result on the Scene view, drawn by the video's own components", (await page.getByTestId("remotion-stage").count()) === 1);
  await page.locator("[data-testid=remotion-stage] [data-face]").waitFor({ timeout: 30000 });
  check("The stage shows the camera with the same look", /brightness\(114%\)/.test((await page.locator("[data-testid=remotion-stage] [data-face]").evaluate((element) => element.firstElementChild.style.filter)) ?? ""));
  const jobs = must(await service.from("jobs").select("type,input").eq("owner_id", user.id).eq("type", "transcribe_scene"), "jobs");
  check("The transcript is started for the saved take", jobs.length === 1 && jobs[0].input.recording_id === first.id);
  check("The recording file is stored and ready", (await recordingRows()).filter((row) => row.id === first.id && row.status === "ready").length === 1);

  // Recording again: voice polish on, camera off; the old one goes only after the new one is saved -----------------------------------------------
  await page.getByRole("button", { name: "Record this scene" }).click();
  await recorder.waitFor();
  await recorder.getByLabel("Camera", { exact: true }).uncheck();
  await recorder.getByLabel("Even out my voice").check();
  await page.waitForFunction(() => [...document.querySelectorAll("[data-testid=stage-recorder] button")].some((b) => b.textContent === "Start recording" && !b.disabled), null, { timeout: 20000 });
  await recorder.getByRole("button", { name: "Start recording" }).click();
  await sleep(2200);
  await stopAndReview(page, recorder);
  check("Until the new take is saved, the old recording stays", (await sceneInDb("scene-1")).recording.id === first.id);
  await recorder.getByRole("button", { name: "Save this recording" }).click();
  await recorder.waitFor({ state: "detached", timeout: 30000 });
  await waitSaved(page);
  const second = (await sceneInDb("scene-1")).recording;
  check("The new take replaced it (audio only, with the voice evened out)", second.id !== first.id && second.kind === "audio" && second.duration_ms > 1500, JSON.stringify(second));
  await sleep(1200);
  const rows = await recordingRows();
  check("The old recording's file was removed after the new one was saved", rows.length === 1 && rows[0].id === second.id);

  // Closing without a take ---------------------------------------------------------------------------------------------------------------------
  await page.getByRole("button", { name: "Record this scene" }).click();
  await recorder.waitFor();
  await page.getByRole("button", { name: "Close the recorder" }).click();
  await recorder.waitFor({ state: "detached" });
  check("Closing the recorder changes nothing", (await sceneInDb("scene-1")).recording.id === second.id);

  // Phone ------------------------------------------------------------------------------------------------------------------------------------------
  const phone = await browser.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true });
  const mobile = await phone.newPage();
  await signIn(mobile, user);
  await mobile.goto(`${APP}/tours/${tour.id}`);
  await mobile.getByRole("button", { name: "Record this scene" }).waitFor();
  const box = await mobile.getByRole("button", { name: "Record this scene" }).boundingBox();
  check("On a phone the Record button is at least 44 px tall", box.height >= 43.5, `${box.height}px`);
  check("On a phone nothing scrolls sideways", (await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 1);
  await phone.close();
  check("No script errors in the browser", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "));
} catch (error) {
  console.error(error);
  check("The test ran to the end", false, String(error.message ?? error).slice(0, 200));
  if (globalThis.__page && process.env.SHOTS_DIR) await globalThis.__page.screenshot({ path: `${process.env.SHOTS_DIR}/record-in-stage-failure.png`, fullPage: true }).catch(() => {});
} finally {
  await browser.close();
  for (const user of users) await admin.deleteUser({ userId: user.id }).catch(() => {});
}
const failed = results.filter((item) => !item.pass);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
