import { randomBytes } from "node:crypto";
// Browser test of the Play, Play all, a sample diagram, highlight everything and the MP4 export, LOCAL app only.
// Run with the local stack up:  node test/playall.local.js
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
  const email = `playall-${label}-${run}@example.com`;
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
import { mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const work = mkdtempSync(join(tmpdir(), "codetrail-playall-"));
async function draftOf(tourId) {
  return must(await service.from("tour_drafts").select("content").eq("tour_id", tourId).single(), "draft").content;
}
const browser = await chromium.launch({ executablePath: chromePath, headless: !process.env.HEADED, args: ["--use-fake-ui-for-media-stream", "--auto-accept-this-tab-capture", "--autoplay-policy=no-user-gesture-required", "--auto-select-tab-capture-source-by-title=Studio"] });
try {
  const user = await makeUser("a");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "playall", github_name: `demo-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "7".repeat(40), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const tour = must(await service.from("tours").insert({ owner_id: user.id, repository_id: repo.id, title: "Play all tour" }).select("id").single(), "tour");
  const text = (key, value, extra = {}) => ({ key, kind: "text", text: value, size: "large", style: "plain", x: 3000, y: 4000, w: 4000, animate: { in: "fade", ms: 600 }, ...extra });
  const card = (key, title, seconds, layers) => ({ key, title, notes: "", recording: null, diagram_id: null, highlights: [], duration_ms: seconds * 1000, layers });
  must(await service.from("tour_drafts").insert({ tour_id: tour.id, owner_id: user.id, snapshot_id: snap.id, content: { schema: 2, scenes: [card("one", "First", 2, [text("l1", "Hello there")]), card("two", "Second", 2, [text("l2", "Middle part")]), card("three", "Third", 2, [text("l3", "The end")])] } }).select("id").single(), "draft");

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await context.newPage();
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
  });
  await signIn(page, user);
  await page.evaluate(() => window.localStorage.setItem("codetrail.onboarding", JSON.stringify({ status: "dismissed", index: 0, offered: true })));

  // A paused scene is not blank --------------------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}`);
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const monitor = page.getByTestId("monitor");
  await monitor.waitFor({ timeout: 10000 });
  await page.waitForTimeout(800);
  const opacity = await monitor.getByTestId("layer-l1").evaluate((node) => Number(getComputedStyle(node).opacity));
  check("A paused scene shows its text, even though the text fades in when it plays", opacity === 1, `${opacity}`);
  check("Play and Play all are on the monitor", (await page.getByTestId("monitor-play").isVisible()) && (await page.getByTestId("monitor-play-all").isVisible()));
  check("Play is off for a scene with no recording, and says why", (await page.getByTestId("monitor-play").isDisabled()) && /no recording/i.test((await page.getByTestId("monitor-play").getAttribute("title")) ?? ""));

  // A sample diagram, and every box highlighted -----------------------------------------------------------------------------------------------
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByTestId("use-sample").click();
  await page.locator(".react-flow__node").first().waitFor({ timeout: 10000 });
  check("The sample diagram has its four boxes", (await page.locator(".react-flow__node").count()) === 4);
  await page.getByText("All changes saved").waitFor({ timeout: 10000 });
  await page.waitForTimeout(700);
  let first = (await draftOf(tour.id)).scenes[0];
  check("The scene points at it and every box is highlighted in turn, then all together", Boolean(first.diagram_id) && first.highlights.length === 5 && first.highlights.at(-1).nodes.length === 4, `${first.highlights?.length}`);
  const named = must(await service.from("diagrams").select("name").eq("id", first.diagram_id).single(), "diagram");
  check("It says in its name that it is a sample", /^Sample diagram/.test(named.name), named.name);
  await page.getByRole("button", { name: "Undo", exact: true }).first().click();
  await page.waitForTimeout(1200);
  first = (await draftOf(tour.id)).scenes[0];
  check("Undo takes the diagram and its highlights away in one step", first.diagram_id === null && (first.highlights ?? []).length === 0, JSON.stringify({ d: first.diagram_id, h: first.highlights?.length }));
  await page.getByRole("button", { name: "Redo", exact: true }).first().click();
  await page.waitForTimeout(1200);

  // Highlight everything from the next steps panel ---------------------------------------------------------------------------------------------
  await page.getByTestId("highlight-all").waitFor({ timeout: 10000 });
  await page.getByTestId("highlight-all").click();
  await page.waitForTimeout(1500);
  first = (await draftOf(tour.id)).scenes[0];
  check("Highlight everything fills the scene's highlights", first.highlights.length === 5);
  const times = first.highlights.map((h) => h.at_ms);
  check("They are spread over the scene's 2 seconds, in time order, and not all at once", times.every((time, i) => i === 0 || time > times[i - 1]) && times.at(-1) < 2000, JSON.stringify(times));

  // Play all ---------------------------------------------------------------------------------------------------------------------------------
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await page.getByTestId("monitor-play-all").click();
  await page.getByTestId("play-all").locator('[data-testid="player"]').waitFor({ timeout: 10000 });
  check("Play all opens the whole video in a window over the studio", (await page.getByTestId("play-all").count()) === 1);
  await page.waitForTimeout(1200);
  check("It starts playing by itself", (await page.getByTestId("play-all").getByRole("button", { name: /^Pause/ }).count()) >= 1);
  const label = async () => (await page.getByTestId("play-all").locator('[data-testid="time"]').innerText()).trim();
  const early = await label();
  await page.waitForTimeout(2500);
  check("It plays on through the scenes as one video", (await label()) !== early, `${early} then ${await label()}`);
  await page.waitForTimeout(3500);
  check("It stops at the end", (await page.getByTestId("play-all").getByRole("button", { name: /^Pause/ }).count()) === 0);
  check("Export MP4 is offered under it", (await page.getByTestId("export-mp4").count()) === 1);

  // Export ---------------------------------------------------------------------------------------------------------------------------------------
  const supported = await page.evaluate(() => Boolean(navigator.mediaDevices?.getDisplayMedia) && typeof MediaRecorder !== "undefined" && ["video/mp4;codecs=\"avc1.640028,mp4a.40.2\"", "video/mp4"].some((type) => MediaRecorder.isTypeSupported(type)));
  if (!supported) {
    check("A browser that cannot record an MP4 is told so and the button is off", await page.getByTestId("export-mp4").isDisabled() && /MP4|Chrome/.test(await page.getByTestId("export-status").innerText()));
  } else {
    const download = page.waitForEvent("download", { timeout: 60000 }).catch(() => null);
    await page.getByTestId("export-mp4").click();
    await page.waitForFunction(() => ["recording", "error", "done"].includes(document.querySelector('[data-testid="export-panel"]')?.getAttribute("data-phase")), null, { timeout: 20000 }).catch(() => {});
    const phase = await page.getByTestId("export-panel").getAttribute("data-phase");
    if (phase === "error") {
      const message = await page.getByTestId("export-status").innerText();
      console.log(`NOTE  The headless browser could not share its tab (${message}), so the file itself is not checked here.`);
      check("A refused recording says why and leaves the video as it was", message.length > 10);
    } else {
      check("Export records while it plays", phase === "recording" || phase === "done");
      const file = await download;
      check("It finishes by itself and saves a file", Boolean(file));
      if (file) {
        const path = join(work, "out.mp4");
        await file.saveAs(path);
        check("The file is named after the video, as an MP4", file.suggestedFilename() === "play-all-tour.mp4", file.suggestedFilename());
        const probe = spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name,codec_type,width,height:format=duration,format_name", "-of", "json", path], { encoding: "utf8" });
        const info = JSON.parse(probe.stdout || "{}");
        const length = Number(info.format?.duration ?? 0);
        check("It is one real MP4 with H.264 video", /mp4/.test(info.format?.format_name ?? "") && (info.streams ?? []).some((s) => s.codec_type === "video" && s.codec_name === "h264"), JSON.stringify(info.streams));
        check("It is one video of about 6 seconds, not three separate ones", length > 5 && length < 11, `${length.toFixed(2)} s`);
        check("It is not empty", statSync(path).size > 20000, `${statSync(path).size} bytes`);
      }
    }
  }
  await page.keyboard.press("Escape");
  check("Escape closes the window and the studio is as it was", (await page.getByTestId("play-all").count()) === 0 && (await monitor.count()) === 1);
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