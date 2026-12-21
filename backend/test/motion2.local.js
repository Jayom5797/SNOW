import { randomBytes } from "node:crypto";
// Browser test of the shapes, slow drift, camera moves and caption styles, LOCAL app only.
// Run with the local stack up:  node test/motion2.local.js
import { existsSync, readFileSync } from "node:fs";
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
function check(name, pass, detail = "") {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}
const must = (result, what) => {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  return result.data;
};
async function makeUser(label) {
  const email = `motion2-${label}-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Tour ${label}`, data: { emailVerified: true } });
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
// A direct call as a visitor with nothing but the site's key.
const countCall = (kind, name) =>
  fetch(`${url}/rest/rpc/count_stuck`, { method: "POST", headers: { "content-type": "application/json", apikey: KEY }, body: JSON.stringify({ p_kind: kind, p_key: name }) });
async function totals() {
  const result = await service.from("stuck_counts").select("kind, key, n");
  if (result.error) return null;
  return Object.fromEntries(result.data.map((row) => [`${row.kind}:${row.key}`, row.n]));
}

async function draftOf(tourId) {
  return must(await service.from("tour_drafts").select("content").eq("tour_id", tourId).single(), "draft").content;
}
const matrixScale = (transform) => {
  const m = /matrix\(([^)]+)\)/.exec(transform ?? "");
  return m ? Number(m[1].split(",")[0]) : 1;
};
const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  const user = await makeUser("a");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "motion2", github_name: `demo-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "6".repeat(40), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const tour = must(await service.from("tours").insert({ owner_id: user.id, repository_id: repo.id, title: "Motion tour" }).select("id").single(), "tour");
  const scene = {
    key: "one", title: "First", notes: "", recording: null, diagram_id: null, highlights: [], duration_ms: 4000,
    camera: { move: "push-in", amount: 20 },
    layers: [
      { key: "l-shape", kind: "shape", shape: "rect", fill: "flame", x: 2000, y: 6000, w: 6000, h: 1400 },
      { key: "l-text", kind: "text", text: "Hello there", size: "large", style: "plain", x: 3000, y: 1000, w: 4000, animate: { drift: { from: 100, to: 140, x: 0, y: 0 } } },
    ],
  };
  const plain = { key: "two", title: "Second", notes: "", recording: null, diagram_id: null, highlights: [], duration_ms: 3000 };
  must(await service.from("tour_drafts").insert({ tour_id: tour.id, owner_id: user.id, snapshot_id: snap.id, content: { schema: 2, scenes: [scene, plain], caption_style: "karaoke" } }).select("id").single(), "draft");

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(() => window.localStorage.setItem("snow.studio.monitor", "edit"));
  const page = await context.newPage();
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
  });
  await signIn(page, user);
  await page.evaluate(() => window.localStorage.setItem("snow.onboarding", JSON.stringify({ status: "dismissed", index: 0, offered: true })));

  // The player ------------------------------------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}/preview?chapters=1`);
  await page.getByTestId("player").waitFor({ timeout: 10000 });
  await page.getByTestId("stage-camera").waitFor({ timeout: 10000 });
  const shape = page.getByTestId("layer-l-shape");
  check("A shape is drawn with its palette colour", (await shape.getAttribute("data-fill")) === "flame" && (await shape.locator(".layer__shape").evaluate((node) => getComputedStyle(node).backgroundColor)) === "rgb(128, 244, 255)");
  const stage = await page.locator(".player__stage .stage__diagram").boundingBox();
  const band = await shape.boundingBox();
  check("Its size follows the stage (6000 wide, 1400 high, in tenths of a percent)", Math.abs(band.width / stage.width - 0.6) < 0.02 && Math.abs(band.height / stage.height - 0.14) < 0.02, `${(band.width / stage.width).toFixed(3)} ${(band.height / stage.height).toFixed(3)}`);
  const scaleAt = async () => matrixScale(await page.getByTestId("stage-camera").evaluate((node) => getComputedStyle(node).transform));
  const textScale = async () => matrixScale(await page.getByTestId("layer-l-text").locator(".layer__text").evaluate((node) => getComputedStyle(node).transform));
  const first = await scaleAt();
  const firstText = await textScale();
  check("Before it plays the camera and the drift are at their start", Math.abs(first - 1) < 0.001 && Math.abs(firstText - 1) < 0.001, `${first} ${firstText}`);
  await page.getByRole("button", { name: /^Play/ }).first().click();
  await page.waitForTimeout(2200);
  const later = await scaleAt();
  const laterText = await textScale();
  check("While it plays the camera pushes in", later > 1.02 && later <= 1.2, `${later}`);
  check("While it plays the text drifts bigger", laterText > 1.02 && laterText <= 1.4, `${laterText}`);
  await page.waitForTimeout(2600);
  check("The next scene, with no camera move, is drawn without the wrapper", (await page.getByTestId("stage-camera").count()) === 0 || (await scaleAt()) === 1);
  const captionSetting = (await draftOf(tour.id)).caption_style;
  check("The tour keeps its caption style", captionSetting === "karaoke");

  // The studio ------------------------------------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}`);
  await page.getByTestId("camera-panel").waitFor({ timeout: 10000 });
  await page.getByLabel("Add a template").selectOption("shape:ellipse");
  await page.getByRole("region", { name: "Shape" }).waitFor({ timeout: 5000 });
  check("Adding a shape selects it and shows its properties", (await page.getByRole("region", { name: "Shape" }).getByLabel("Fill").count()) === 1);
  await page.getByRole("region", { name: "Shape" }).getByLabel("Fill").selectOption("cream");
  await page.getByRole("region", { name: "Shape" }).getByLabel("Height").fill("3000");
  await page.getByText("All changes saved").waitFor({ timeout: 10000 });
  await page.waitForTimeout(700);
  let saved = (await draftOf(tour.id)).scenes[0].layers;
  const added = saved.find((layer) => layer.key !== "l-shape" && layer.kind === "shape");
  check("The new shape is saved with its fill and height", added?.shape === "ellipse" && added?.fill === "cream" && added?.h === 3000, JSON.stringify(added));
  await page.getByTestId("layer-l-text").click();
  const region = page.getByRole("region", { name: "Text" });
  await region.waitFor({ timeout: 5000 });
  await region.getByLabel("Slow drift for as long as it shows").selectOption("pan-right");
  await page.waitForTimeout(1500);
  saved = (await draftOf(tour.id)).scenes[0].layers.find((layer) => layer.key === "l-text");
  check("A ready-made drift is stored as numbers", saved.animate?.drift?.x === 7 && saved.animate?.drift?.from === 115, JSON.stringify(saved.animate));
  await region.getByLabel("Slow drift for as long as it shows").selectOption("");
  await page.waitForTimeout(1500);
  saved = (await draftOf(tour.id)).scenes[0].layers.find((layer) => layer.key === "l-text");
  check("No drift removes the motion entirely", saved.animate === undefined, JSON.stringify(saved.animate));
  const move = page.getByTestId("camera-panel").getByLabel("Slow move over this scene");
  check("The camera panel shows the scene's move", (await move.inputValue()) === "push-in");
  await move.selectOption("pan-left");
  await page.waitForTimeout(1500);
  check("A new camera move is saved", (await draftOf(tour.id)).scenes[0].camera?.move === "pan-left");
  await move.selectOption("");
  await page.waitForTimeout(1500);
  check("No camera move removes it", (await draftOf(tour.id)).scenes[0].camera === undefined);
  const captions = page.getByTestId("transition-panel").getByLabel("How the words of the captions are drawn");
  check("The caption style shows the tour's choice", (await captions.inputValue()) === "karaoke");
  await captions.selectOption("plain");
  await page.waitForTimeout(1500);
  check("Plain captions store nothing", (await draftOf(tour.id)).caption_style === undefined);
  await captions.selectOption("bold");
  await page.waitForTimeout(1500);
  check("Another caption style is saved", (await draftOf(tour.id)).caption_style === "bold");
  await page.getByRole("button", { name: "Undo", exact: true }).first().click();
  await page.waitForTimeout(1500);
  check("Undo brings the earlier caption style back", (await draftOf(tour.id)).caption_style === undefined);
  check("No script errors in the browser", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "));
} catch (error) {
  console.error(error);
  check("The test ran to the end", false, String(error.message ?? error).slice(0, 200));
} finally {
  await browser.close();
  for (const user of users) await admin.deleteUser({ userId: user.id }).catch(() => {});
}
const failed = results.filter((item) => !item.pass);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);