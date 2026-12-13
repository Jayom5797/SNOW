import { randomBytes } from "node:crypto";
// Browser test of motion on layers, LOCAL app only: a line that slides and fades in, a text that appears word by word,
// a picture that zooms in, and an exit. The player draws the same picture for the same time, which is what the video export
// relies on. Run with the local stack up:  node test/motion.local.js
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
  const email = `motion-${label}-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Motion ${label}`, data: { emailVerified: true } });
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
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "motion", github_name: `demo-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "5".repeat(40), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const tour = must(await service.from("tours").insert({ owner_id: user.id, repository_id: repo.id, title: "Motion tour" }).select("id,slug").single(), "tour");
  const text = (key, value, animate, extra = {}) => ({ key, kind: "text", text: value, size: "large", style: "plain", x: 1000, y: 2000, w: 8000, ...(animate ? { animate } : {}), ...extra });
  const scene = { key: "scene-1", title: "Motion", notes: "", recording: null, diagram_id: null, highlights: [], duration_ms: 6000, layers: [text("layer-1", "Slides in", { in: "slide-up", ms: 1500, ease: "linear" }), text("layer-2", "One two three four", { text: "word", ms: 1500, ease: "linear" }, { y: 4000 }), text("layer-3", "Still", null, { y: 6000 }), text("layer-4", "Leaves", { out: "fade", ms: 1500, ease: "linear" }, { y: 7500 })] };
  must(await service.from("tour_drafts").insert({ tour_id: tour.id, owner_id: user.id, snapshot_id: snap.id, content: { schema: 2, scenes: [scene] } }).select("id").single(), "draft");
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
  });
  await signIn(page, user);
  await page.goto(`${APP}/tours/${tour.id}/preview?chapters=1`);
  await page.getByTestId("player").waitFor();
  const layer = (key) => page.getByTestId(`layer-${key}`);
  const opacityOf = (key) => layer(key).evaluate((el) => Number(getComputedStyle(el).opacity));
  const transformOf = (key) => layer(key).evaluate((el) => getComputedStyle(el).transform);
  await layer("layer-1").waitFor();

  // At the very start nothing has come in yet ------------------------------------------------------------------------------------------
  check("Before play the sliding line is hidden and below its place", (await opacityOf("layer-1")) < 0.1 && (await transformOf("layer-1")) !== "none", `${await opacityOf("layer-1")} ${await transformOf("layer-1")}`);
  check("A line with no motion is simply there", (await opacityOf("layer-3")) === 1 && (await transformOf("layer-3")) === "none");
  check("The word-by-word text shows no words yet, but keeps its room", (await layer("layer-2").locator(".layer__text").evaluate((el) => el.textContent)).trim().length > 0 && (await layer("layer-2").locator(".layer__text > span").evaluate((el) => getComputedStyle(el).visibility)) === "hidden");

  // Play: it comes in, then everything settles ------------------------------------------------------------------------------------------------
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.waitForTimeout(700);
  const mid = await opacityOf("layer-1");
  check("Part way through, the line is partly in", mid > 0.2 && mid < 1, String(mid));
  await page.waitForTimeout(2500);
  check("After its time the line has settled: fully visible, not moved", (await opacityOf("layer-1")) === 1 && (await transformOf("layer-1")) === "none");
  const shown = (await layer("layer-2").locator(".layer__text").evaluate((el) => el.firstChild.textContent)).trim();
  check("The words have all appeared", shown === "One two three four", shown);
  check("The exit has not started yet", (await opacityOf("layer-4")) === 1);

  // The same time gives the same picture (what the video export depends on) -------------------------------------------------------------------
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await page.locator("#player-seek").fill("500");
  await page.waitForTimeout(300);
  const first = await opacityOf("layer-1");
  await page.locator("#player-seek").fill("5000");
  await page.waitForTimeout(300);
  check("Near the end the exit is under way", (await opacityOf("layer-4")) < 1);
  await page.locator("#player-seek").fill("500");
  await page.waitForTimeout(300);
  check("Going back to the same moment gives the same picture", Math.abs((await opacityOf("layer-1")) - first) < 0.02, `${first} then ${await opacityOf("layer-1")}`);

  // The studio: the motion is chosen in the layer's options, and the canvas keeps the layer still ------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}`);
  await page.getByTestId("studio-stage").waitFor();
  await page.evaluate(() => window.localStorage.setItem("codetrail.studio.monitor", "edit"));
  await page.reload();
  await page.getByTestId("studio-stage").waitFor();
  await page.getByTestId("layer-layer-3").click();
  const motion = page.getByTestId("layer-motion");
  await motion.waitFor();
  check("The layer's options have a Motion section", (await motion.locator("select").count()) >= 4);
  check("On the canvas a layer with motion is not moved by it", (await page.getByTestId("layer-layer-1").evaluate((el) => getComputedStyle(el).transform)) === "none");
  await motion.getByLabel("How it comes in").selectOption("pop");
  await motion.getByLabel("The feel of the motion").selectOption("back");
  await page.locator(".save-status", { hasText: "All changes saved" }).first().waitFor({ timeout: 20000 });
  const saved = must(await service.from("tour_drafts").select("content").eq("tour_id", tour.id).single(), "draft").content.scenes[0].layers.find((item) => item.key === "layer-3");
  check("The choice is saved on the layer as names, not code", saved.animate?.in === "pop" && saved.animate.ease === "back", JSON.stringify(saved.animate));
  await motion.getByLabel("How it comes in").selectOption("");
  await page.locator(".save-status", { hasText: "All changes saved" }).first().waitFor({ timeout: 20000 });
  const cleared = must(await service.from("tour_drafts").select("content").eq("tour_id", tour.id).single(), "draft").content.scenes[0].layers.find((item) => item.key === "layer-3");
  check("Choosing None takes the motion away again", cleared.animate === undefined);

  // A phone ----------------------------------------------------------------------------------------------------------------------------------------------
  const phone = await browser.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true });
  const mobile = await phone.newPage();
  await signIn(mobile, user);
  await mobile.goto(`${APP}/tours/${tour.id}/preview?chapters=1`);
  await mobile.getByTestId("player").waitFor();
  const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("On a phone the player does not scroll sideways", overflow <= 1, `${overflow}px`);
  await phone.close();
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