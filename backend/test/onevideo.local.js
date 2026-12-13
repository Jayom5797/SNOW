import { randomBytes } from "node:crypto";
// Browser test of the the preview playing every scene as one video, with all narration fetched at once and the next scene ready before it is needed, LOCAL app only.
// Run with the local stack up:  node test/onevideo.local.js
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
  const email = `one-${label}-${run}@example.com`;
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

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
const STORAGE = new URL("../../.local-storage/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const work = mkdtempSync(join(tmpdir(), "codetrail-onevideo-"));
const clip = join(work, "clip.webm");
const made = spawnSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "sine=f=440:d=2", "-c:a", "libopus", clip]);
if (made.status !== 0) throw new Error("ffmpeg could not make the test sound.");
const browser = await chromium.launch({ executablePath: chromePath, headless: true, args: ["--autoplay-policy=no-user-gesture-required"] });
try {
  const user = await makeUser("a");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "one", github_name: `demo-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "9".repeat(40), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const tour = must(await service.from("tours").insert({ owner_id: user.id, repository_id: repo.id, title: "One video" }).select("id").single(), "tour");
  const keys = ["one", "two", "three"];
  const scenes = [];
  for (const key of keys) {
    const id = randomUUID();
    mkdirSync(join(STORAGE, "recordings", user.id), { recursive: true });
    writeFileSync(join(STORAGE, "recordings", user.id, id), readFileSync(clip));
    must(await service.from("recordings").insert({ id, owner_id: user.id, tour_id: tour.id, scene_key: key, kind: "audio", mime: "audio/webm", status: "ready", size_bytes: readFileSync(clip).length, duration_ms: 2000 }).select("id").single(), "recording");
    scenes.push({ key, title: key, notes: "", recording: { id, kind: "audio", duration_ms: 2000 }, diagram_id: null, highlights: [], layers: [{ key: `l-${key}`, kind: "text", text: `Scene ${key}`, size: "large", style: "plain", x: 3000, y: 4000, w: 4000 }] });
  }
  must(await service.from("tour_drafts").insert({ tour_id: tour.id, owner_id: user.id, snapshot_id: snap.id, content: { schema: 2, scenes } }).select("id").single(), "draft");

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const lookups = [];
  page.on("request", (request) => {
    if (/\/api\/recordings\/[^/]+\/url/.test(request.url())) lookups.push(request.url());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
  });
  await signIn(page, user);
  await page.evaluate(() => window.localStorage.setItem("codetrail.onboarding", JSON.stringify({ status: "dismissed", index: 0, offered: true })));

  await page.goto(`${APP}/tours/${tour.id}/preview`);
  await page.getByTestId("player").waitFor({ timeout: 10000 });
  await page.waitForTimeout(2500);
  check("Every scene's narration is looked up as soon as the preview opens, before anything plays", lookups.length >= 3, `${lookups.length} lookups`);
  check("The next scenes' sound is already being fetched in the background", (await page.getByTestId("preload").locator("audio").count()) === 2);
  check("There is one progress bar for the whole video and no scene list", (await page.locator("#player-seek").count()) === 1 && (await page.locator(".player__scenes").count()) === 0);

  // Play it and watch for any stall or any "loading" text -----------------------------------------------------------------------------------
  await page.evaluate(() => {
    window.__seen = { loading: false, samples: [] };
    const seek = document.querySelector("#player-seek");
    setInterval(() => {
      if (/Loading the narration/.test(document.body.innerText)) window.__seen.loading = true;
      window.__seen.samples.push({ at: performance.now(), value: Number(seek.value) });
    }, 100);
  });
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.waitForTimeout(7800);
  const seen = await page.evaluate(() => window.__seen);
  check("It never says it is loading a scene's narration while playing", seen.loading === false);
  const values = seen.samples.map((sample) => sample.value);
  check("The bar reached the end of the whole video, past both scene changes", Math.max(...values) >= 5400, `${Math.max(...values)} of 6000`);
  let longest = 0;
  let still = 0;
  for (let i = 1; i < seen.samples.length; i += 1) {
    const moving = values[i] !== values[i - 1];
    if (moving) still = 0;
    else if (values[i] > 100 && values[i] < 5800) {
      still += seen.samples[i].at - seen.samples[i - 1].at;
      longest = Math.max(longest, still);
    } else still = 0;
  }
  check("Between scenes the video does not stop and wait", longest < 700, `longest stall ${Math.round(longest)} ms`);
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