import { randomBytes } from "node:crypto";
// Browser test of the background blur, LOCAL app only. Chrome's fake camera shows a test pattern, so this checks the
// pipeline (the model loads from our own site, the preview gets blurred, the take is recorded and saved, and a failure
// falls back to the plain camera) and not how well a real person is cut out. That needs a real camera and a real person.
// Run with the local stack up:  node test/blur.local.js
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
  const email = `blur-${label}-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Blur ${label}`, data: { emailVerified: true } });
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

// How much fine detail the self-view shows right now: the mean difference between neighbouring pixels of a small copy.
const detail = (page) =>
  page.evaluate(async () => {
    const video = document.querySelector('[data-testid="stage-recorder"] video[aria-label^="Your camera"]');
    if (!video || !video.videoWidth) return null;
    const canvas = Object.assign(document.createElement("canvas"), { width: 160, height: 90 });
    const context = canvas.getContext("2d", { willReadFrequently: true });
    let total = 0;
    const frames = 8;
    for (let f = 0; f < frames; f += 1) {
      context.drawImage(video, 0, 0, 160, 90);
      const { data } = context.getImageData(0, 0, 160, 90);
      let sum = 0;
      for (let y = 0; y < 89; y += 1) {
        for (let x = 0; x < 159; x += 1) {
          const i = (y * 160 + x) * 4;
          const j = i + 4;
          const k = i + 160 * 4;
          sum += Math.abs(data[i] - data[j]) + Math.abs(data[i] - data[k]);
        }
      }
      total += sum / (159 * 89);
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
    return total / frames;
  });

// The average brightness and the average red and blue of the self-view right now, from a small copy of it.
const colour = (page) =>
  page.evaluate(async () => {
    const video = document.querySelector('[data-testid="stage-recorder"] video[aria-label^="Your camera"]');
    if (!video || !video.videoWidth) return null;
    const canvas = Object.assign(document.createElement("canvas"), { width: 64, height: 36 });
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const total = { r: 0, g: 0, b: 0 };
    for (let f = 0; f < 4; f += 1) {
      context.drawImage(video, 0, 0, 64, 36);
      const { data } = context.getImageData(0, 0, 64, 36);
      for (let i = 0; i < data.length; i += 4) {
        total.r += data[i];
        total.g += data[i + 1];
        total.b += data[i + 2];
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const n = 4 * 64 * 36;
    return { r: total.r / n, g: total.g / n, b: total.b / n, luma: (total.r * 0.3 + total.g * 0.59 + total.b * 0.11) / n };
  });
const browser = await chromium.launch({ executablePath: chromePath, headless: true, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
try {
  const user = await makeUser("a");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "blur", github_name: `demo-${run}` }).select("id").single(), "repo");
  must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "e".repeat(40), status: "ready", completed_at: new Date().toISOString() }), "snapshot");
  const dataClient = createClient(url, "hpk_v1.local");
  must(await dataClient.auth.signIn.email({ email: user.email, password: user.password }), "sign in data client");
  const tourId = must(await dataClient.rpc("create_tour", { p_repository_id: repo.id, p_title: "Blur tour" }), "create tour");
  must(await dataClient.from("tour_drafts").update({ content: { schema: 2, scenes: [{ key: "scene-1", title: "One", notes: "", recording: null, diagram_id: null, highlights: [], duration_ms: 5000, layers: [{ key: "layer-1", kind: "text", text: "One", x: 1000, y: 4000, w: 6000, size: "large", style: "plain" }] }] } }).eq("tour_id", tourId).select("revision").single(), "draft");

  const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, permissions: ["microphone", "camera"] });
  await context.addInitScript(() => {
    window.localStorage.setItem("codetrail.studio.monitor", "edit");
    window.localStorage.removeItem("codetrail.studio.recorder");
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource|^INFO:/.test(message.text())) consoleErrors.push(message.text());
  });
  const wasmRequests = [];
  page.on("response", (response) => /\/mediapipe\//.test(response.url()) && wasmRequests.push(`${response.status()} ${response.url().split("/mediapipe/")[1]}`));
  await signIn(page, user);
  await page.goto(`${APP}/tours/${tourId}`);
  await page.getByTestId("studio-stage").waitFor();
  await page.getByRole("button", { name: "Record this scene" }).click();
  const recorder = page.getByTestId("stage-recorder");
  await recorder.waitFor();

  // Off by default, and only offered with the camera -----------------------------------------------------------------------------
  const toggle = recorder.getByLabel("Blur my background");
  check("The blur is off by default and cannot be chosen without the camera", !(await toggle.isChecked()) && (await toggle.isDisabled()));
  // Chrome's fake camera sometimes ends its track a moment after it is given (the recorder asks once more by itself, and
  // the fake device may still refuse). That is the test browser's flake, so switch the camera off and on again, up to three times.
  const cameraLive = () => page.evaluate(() => (document.querySelector('[data-testid="stage-recorder"] video[aria-label^="Your camera"]')?.srcObject?.getVideoTracks?.() ?? []).some((track) => track.readyState === "live") && document.querySelector('[data-testid="stage-recorder"] video[aria-label^="Your camera"]').videoWidth > 0);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const camera = recorder.getByLabel("Camera", { exact: true });
    if (await camera.isChecked()) await camera.uncheck();
    await camera.check();
    await page.waitForFunction(() => document.querySelector('[data-testid="stage-recorder"] video[aria-label^="Your camera"]')?.videoWidth > 0, null, { timeout: 20000 }).catch(() => {});
    await sleep(3200);
    if (await cameraLive()) break;
  }
  check("With the camera on, the blur can be chosen", await toggle.isEnabled());
  const plain = await detail(page);
  check("The plain camera shows fine detail", plain !== null && plain > 0.5, `${plain?.toFixed(2)}`);

  // Blur on -----------------------------------------------------------------------------------------------------------------------------------
  await toggle.check();
  // The first time, the model and its WebAssembly files load from our own site.
  await page.waitForFunction(() => document.querySelector('[data-testid="stage-recorder"] video[aria-label^="Your camera"]')?.srcObject?.getVideoTracks?.()[0]?.label?.includes("canvas") || false, null, { timeout: 4000 }).catch(() => {});
  await sleep(1500);
  const problem = await page.getByTestId("blur-problem").count();
  check("The blur starts without an error message", problem === 0, problem ? await page.getByTestId("blur-problem").innerText() : "");
  check("The model and the WebAssembly files came from our own site", wasmRequests.some((line) => /^200 selfie_segmenter_landscape\.tflite/.test(line)) && wasmRequests.some((line) => /^200 wasm\/vision_wasm.*\.wasm/.test(line)), wasmRequests.join(", ").slice(0, 200));
  const blurred = await detail(page);
  check("With the blur on, the self-view shows much less fine detail", blurred !== null && plain !== null && blurred < plain * 0.9, `${blurred?.toFixed(2)} against ${plain?.toFixed(2)}`);
  check("The self-view is a drawn picture, not the camera device itself", await page.evaluate(() => { const label = document.querySelector('[data-testid="stage-recorder"] video[aria-label^="Your camera"]')?.srcObject?.getVideoTracks?.()[0]?.label ?? "x"; return !/fake/i.test(label); }));
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/blur-on.png` });

  // Recording and saving with the blur ------------------------------------------------------------------------------------------------------
  await recorder.getByRole("button", { name: "Start recording" }).click();
  await sleep(2500);
  await recorder.getByRole("button", { name: "Stop recording" }).click();
  await recorder.getByRole("button", { name: "Save this recording" }).waitFor({ timeout: 20000 });
  await recorder.getByRole("button", { name: "Save this recording" }).click();
  await page.getByTestId("monitor").waitFor({ timeout: 30000 });
  let saved = null;
  for (let i = 0; i < 40 && !saved; i += 1) {
    const row = must(await service.from("recordings").select("kind,status,duration_ms,size_bytes").eq("tour_id", tourId), "recordings")[0];
    if (row?.status === "ready") saved = row;
    else await sleep(500);
  }
  check("The blurred take is saved as a ready video recording", saved?.kind === "video" && saved.duration_ms > 1500 && saved.size_bytes > 5000, JSON.stringify(saved));
  const monitorFace = await page.waitForFunction(() => Boolean(document.querySelector('[data-testid="monitor"] video, [data-testid="monitor"] .stage__face')), null, { timeout: 30000 }).then(() => true, () => false);
  check("The saved scene shows the presenter in the preview", monitorFace);

  // Off again --------------------------------------------------------------------------------------------------------------------------------------------
  await page.getByRole("button", { name: "Record this scene" }).click();
  const second = page.getByTestId("stage-recorder");
  await second.waitFor();
  check("The choice is remembered for the next take", await second.getByLabel("Blur my background").isChecked());
  await second.getByLabel("Blur my background").uncheck();
  await sleep(1500);
  const again = await detail(page);
  check("Turning it off returns the plain camera", again !== null && blurred !== null && again > blurred * 1.05, `${again?.toFixed(2)} against ${blurred?.toFixed(2)}`);
  // Studio looks: a dark room with a rim light, and a golden silhouette. They need the person finder, like the blur ----------------------------
  const lookPanel = page.getByTestId("stage-recorder");
  await lookPanel.getByLabel("Blur my background").uncheck();
  await lookPanel.getByLabel("Studio light").selectOption("none");
  await sleep(2500);
  const normal = await colour(page);
  check("While a studio look is chosen the blur switch is off and cannot be used", await (async () => { await lookPanel.getByLabel("Studio light").selectOption("rim"); return lookPanel.getByLabel("Blur my background").isDisabled(); })());
  await page.waitForFunction(() => /fake/i.test(document.querySelector('[data-testid="stage-recorder"] video[aria-label^="Your camera"]')?.srcObject?.getVideoTracks?.()[0]?.label ?? "x") === false, null, { timeout: 60000 }).catch(() => {});
  await sleep(2000);
  const rimmed = await colour(page);
  check("Rim light: the room goes almost black", normal && rimmed && rimmed.luma < normal.luma * 0.55, `${rimmed?.luma?.toFixed(1)} against ${normal?.luma?.toFixed(1)}`);
  check("Rim light starts without an error message", (await page.getByTestId("blur-problem").count()) === 0);
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/studio-rim.png` });
  await lookPanel.getByLabel("Studio light").selectOption("silhouette");
  await sleep(4500);
  const gold = await colour(page);
  check("Golden silhouette: the picture turns warm, with more red than blue", gold && gold.r > gold.b * 1.25, `r ${gold?.r?.toFixed(0)} b ${gold?.b?.toFixed(0)}`);
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/studio-silhouette.png` });
  await lookPanel.getByLabel("Studio light").selectOption("none");
  await sleep(2500);
  const back = await colour(page);
  check("None returns the plain camera", back && normal && Math.abs(back.luma - normal.luma) < normal.luma * 0.5, `${back?.luma?.toFixed(1)} against ${normal?.luma?.toFixed(1)}`);  check("No script errors in the browser", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "));
} catch (error) {
  console.error(error);
  check("The test ran to the end", false, String(error.message ?? error).slice(0, 220));
} finally {
  await browser.close();
  for (const user of users) await admin.deleteUser({ userId: user.id }).catch(() => {});
}
const failed = results.filter((item) => !item.pass);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
