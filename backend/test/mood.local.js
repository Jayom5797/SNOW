import { randomBytes } from "node:crypto";
// Browser test of the offer of help when the pointer suggests someone is stuck (Libraries.dev mood recognition), LOCAL app only.
// Needs frontend/src/mood-recognition (kept out of git); with no folder the test says so and passes nothing.
// Run with the local stack up:  node test/mood.local.js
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
  const email = `mood-${label}-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Mood ${label}`, data: { emailVerified: true } });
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
if (!existsSync(new URL("../../frontend/src/mood-recognition/index.ts", import.meta.url))) {
  console.log("SKIP  frontend/src/mood-recognition is not here, so there is no mood help to test.");
  process.exit(0);
}
const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  const user = await makeUser("a");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "mood", github_name: `demo-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "3".repeat(40), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const tour = must(await service.from("tours").insert({ owner_id: user.id, repository_id: repo.id, title: "Mood tour" }).select("id").single(), "tour");
  const scene = { key: "scene-1", title: "First", notes: "", recording: null, diagram_id: null, highlights: [] };
  must(await service.from("tour_drafts").insert({ tour_id: tour.id, owner_id: user.id, snapshot_id: snap.id, content: { schema: 2, scenes: [scene] } }).select("id").single(), "draft");
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const outside = [];
  page.on("request", (request) => {
    const target = new URL(request.url());
    if (!/^(localhost|127\.0\.0\.1)$/.test(target.hostname) && !/^(data|blob):$/.test(target.protocol)) outside.push(request.url());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
  });
  await signIn(page, user);

  // Off until chosen: nothing is loaded and nothing is offered ----------------------------------------------------------------------------
  const loadedChunks = [];
  page.on("request", (request) => { if (/MoodRecognition|mood-recognition/.test(request.url())) loadedChunks.push(request.url()); });
  await page.goto(`${APP}/tours/${tour.id}`);
  await page.getByTestId("studio-stage").waitFor();
  await page.waitForTimeout(1500);
  check("With the setting off, the reader is not even loaded", loadedChunks.length === 0, loadedChunks.join(", "));
  await page.goto(`${APP}/settings`);
  const setting = page.getByTestId("mood-setting");
  await setting.waitFor();
  check("Settings explains it, says it stays on the device, and starts unchecked", /on this device only/.test(await setting.innerText()) && /never reads what you type/.test(await setting.innerText()) && !(await setting.getByRole("checkbox").isChecked()));
  check("It names the EU limit", /European Union/.test(await setting.innerText()));
  await setting.getByRole("checkbox").check();
  check("Turning it on is remembered on this device", (await page.evaluate(() => window.localStorage.getItem("codetrail.mood"))) === "on");

  // Frustration: pressing a button that is switched off, again and again ---------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}`);
  await page.getByTestId("studio-stage").waitFor();
  await page.waitForFunction(() => performance.getEntriesByType("resource").some((entry) => /MoodRecognition|mood-recognition/.test(entry.name)), null, { timeout: 15000 });
  check("With it on, the reader loads", true);
  const undo = page.getByRole("button", { name: /^Undo/ }).first();
  check("Undo is switched off before anything changed", await undo.isDisabled());
  const box = await undo.boundingBox();
  const chip = page.getByTestId("mood-chip");
  for (let round = 0; round < 12 && (await chip.count()) === 0; round += 1) {
    for (let i = 0; i < 8; i += 1) {
      await page.mouse.move(box.x + box.width / 2 + (i % 2 ? 3 : -3), box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.up();
      await page.waitForTimeout(70);
    }
    await page.waitForTimeout(300);
  }
  check("Pressing a switched-off button again and again brings up a hint", (await chip.count()) === 1, await chip.count() ? await chip.getAttribute("data-hint") : "none");
  if ((await chip.count()) === 1) {
    check("It says what is going on and offers a way forward", /Something not working|Not sure|Looking for/.test(await chip.innerText()) && (await chip.getByRole("button").count()) >= 2);
    check("It says it is read on the device and not kept", /read on your device and not kept/.test(await chip.innerText()));
    const place = await chip.boundingBox();
    check("It sits at the top, away from the work, and inside the window", place.y < 120 && place.x >= 0 && place.x + place.width <= 1440);
    await chip.getByRole("button", { name: "Not now" }).click();
    check("Not now closes it", (await chip.count()) === 0);
    for (let i = 0; i < 16; i += 1) {
      await page.mouse.down();
      await page.mouse.up();
      await page.waitForTimeout(60);
    }
    await page.waitForTimeout(800);
    check("After Not now it does not come straight back", (await chip.count()) === 0);
  }
  check("The reader sent nothing out of the page", outside.length === 0, outside.slice(0, 3).join(" | "));
  const stored = await page.evaluate(() => Object.keys(window.localStorage).filter((key) => /mood/i.test(key)));
  check("It kept nothing between visits except the person's own setting", stored.join(",") === "codetrail.mood", stored.join(","));

  // Off again: it goes away -------------------------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/settings`);
  await page.getByTestId("mood-setting").getByRole("checkbox").uncheck();
  check("Turning it off is remembered", (await page.evaluate(() => window.localStorage.getItem("codetrail.mood"))) === "off");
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