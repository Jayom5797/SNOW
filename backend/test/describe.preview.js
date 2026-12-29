// Makes a real film from a written idea on a DEPLOYED preview site, the way a person would, with no repository, and saves what happens.
//   node test/describe.preview.js <site-url> <backend-url> [output-folder]
//
// It creates one temporary verified user with your AWS login (AWS_PROFILE, default snow), signs in, writes an idea on /describe, waits for the
// director's plan, confirms it, watches the scenes being written as cinema code (three at a time), opens the editor and photographs the first
// scenes. Then it deletes the user unless KEEP=1. It costs real AI usage: one plan and one run for each scene.
// Environment: PROMPT (the idea), SECONDS (length asked for; default: the director chooses), SCENES (how many scenes to wait for, default all),
// KEEP=1 keeps the user.
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { chromium } from "playwright-core";
import { createRequire } from "node:module";
const { PNG } = createRequire(resolve("..", "exporter", "package.json"))("pngjs");
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
import { fromIni } from "@aws-sdk/credential-providers";
const [site, backendUrl, outArg] = process.argv.slice(2);
if (!site?.startsWith("https://") || !backendUrl?.startsWith("https://")) throw new Error("Usage: node test/describe.preview.js <https site url> <https backend url> [output folder]");
if (new URL(site).hostname === "snow.amplify.app" && process.env.ALLOW_PRODUCTION !== "1") throw new Error("Refusing to run against production. Set ALLOW_PRODUCTION=1 to do it there.");
process.env.AWS_REGION ??= "us-east-1";
const out = resolve(outArg ?? "../resources/describe-run");
mkdirSync(join(out, "shots"), { recursive: true });
const logFile = join(out, "run.log");
writeFileSync(logFile, `Run started ${new Date().toISOString()}\nSite ${site}\nBackend ${backendUrl}\n`);
const say = (line) => {
  console.log(line);
  appendFileSync(logFile, `${line}\n`);
};
const chromePath = [process.env.CHROME_PATH, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe", "/usr/bin/google-chrome"].find((candidate) => candidate && existsSync(candidate));
if (!chromePath) throw new Error("Chrome was not found. Set CHROME_PATH to its executable.");
const prompt = process.env.PROMPT ?? "Plateful is a food delivery app. 92% of orders arrive on time and the average trip is 31 minutes. Show how an order travels from the customer's tap to their door, why most of them arrive on time, and end with one thing to remember.";
const seconds = process.env.SECONDS ? Number(process.env.SECONDS) : null;
const admin = createServerAdmin({ baseUrl: `${backendUrl}/auth`, awsCredentialsProvider: fromIni({ profile: process.env.AWS_PROFILE ?? "snow" }) });
const email = `describe-${Date.now()}@example.com`;
const password = `${randomBytes(12).toString("base64url")}Aa1`;
const started = Date.now();
const since = () => `${((Date.now() - started) / 1000).toFixed(0).padStart(5)} s`;
const results = [];
function check(name, pass, detail = "") {
  results.push({ name, pass });
  say(`${since()}  ${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}
let userId;
let page;
const shot = async (name, options = {}) => {
  if (page) await page.screenshot({ path: join(out, "shots", `${name}.png`), ...options }).catch(() => {});
};
const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  const created = await admin.createUser({ email, password, name: "Describe Preview", data: { emailVerified: true } });
  if (created.error) throw new Error(`createUser: ${created.error.message}`);
  userId = (created.data.user ?? created.data).id;
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  page = await context.newPage();
  const consoleErrors = [];
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
  });
  const leaveGuide = async () => {
    const leave = page.getByRole("button", { name: "Leave the guide" }).or(page.getByRole("link", { name: "Leave the guide" }));
    if (await leave.first().isVisible().catch(() => false)) await leave.first().click();
  };
  // 1. Sign in. A new account has no repository at all.
  await page.goto(`${site}/signin`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard");
  await leaveGuide();
  check("A new account with no repository reaches the dashboard", true);
  // 2. The idea.
  await page.goto(`${site}/describe`);
  await leaveGuide();
  const form = page.getByTestId("describe-form");
  await form.waitFor({ timeout: 60000 });
  await form.getByLabel("What is the film about?").fill(prompt);
  if (seconds) await form.getByLabel("How long should it be?").selectOption({ value: String(seconds) });
  await shot("01-idea");
  await page.getByTestId("describe-start").click();
  await page.waitForURL(/\/describe\/[0-9a-f-]{36}$/, { timeout: 60000 });
  check("The idea starts a director run (the workspace was made for the new account)", true, page.url().split("/").pop());
  // 3. No plan to confirm: the film starts being made by itself and plays on the same page.
  await page.getByTestId("describe-film").waitFor({ timeout: 300000 });
  const look = (await page.getByTestId("film-look").innerText().catch(() => "")).replace(/\s+/g, " ");
  const planText = await page.locator(".film-plan").innerText().catch(() => "");
  await page.locator(".film-plan summary").click().catch(() => {});
  const planned = await page.getByTestId("film-scene").count();
  check("The director's plan is made into a film on the same page, with no confirming step", planned >= 2, `${planned} scenes. ${look}`);
  const narrations = await page.locator(".film-plan li").allInnerTexts();
  check("Every scene has something to say", narrations.length === planned && narrations.every((item) => item.trim().length >= 8));
  const figures = [...new Set(narrations.join(" ").match(/\d+(?:\.\d+)?/g) ?? [])];
  const allowed = new Set(prompt.match(/\d+(?:\.\d+)?/g) ?? []);
  const invented = figures.filter((number) => !allowed.has(number) && !(/^\d{1,2}$/.test(number) && Number(number) <= 10));
  check("No figure appears that the idea did not contain", invented.length === 0, invented.join(", "));
  await shot("02-making", { fullPage: true });
  // 4. The scenes are written three at a time and join the film as they finish.
  const want = Number(process.env.SCENES ?? planned);
  const board = page.getByTestId("film-scene");
  let lastLine = "";
  const deadline = Date.now() + 30 * 60 * 1000;
  let ready = 0;
  let failed = 0;
  let sawPlayer = false;
  while (Date.now() < deadline) {
    const statuses = await board.evaluateAll((items) => items.map((item) => item.getAttribute("data-status")));
    ready = statuses.filter((status) => status === "ready").length;
    failed = statuses.filter((status) => status === "failed").length;
    const line = statuses.map((status) => ({ ready: "#", writing: "~", failed: "x", waiting: "." }[status] ?? "?")).join("");
    if (line !== lastLine) {
      say(`${since()}  scenes ${line}`);
      lastLine = line;
    }
    if (!sawPlayer && ready > 0 && (await page.getByTestId("video-preview").count()) > 0) {
      sawPlayer = true;
      say(`${since()}  the film plays on the page while the other scenes are written`);
    }
    if (statuses.length && statuses.every((status) => status === "ready" || status === "failed")) break;
    await new Promise((done) => setTimeout(done, 5000));
  }
  check("The film plays on the page before every scene is done", sawPlayer);
  await page.waitForTimeout(8000);
  await shot("03-film", { fullPage: true });
  check(`The scenes are written as moving shots (${ready} of ${planned})`, ready >= Math.min(want, planned) - failed && ready > 0 && failed === 0, failed ? `${failed} failed` : "");
  const frames = await page.locator("[data-testid=video-preview] iframe").count();
  check("The film on the page runs the scenes' own code (not a blank stage)", frames > 0, `${frames} frames`);
  // The film must really draw something when it plays: press play, wait, and look at the pixels of the player.
  const preview = page.getByTestId("video-preview");
  const play = preview.locator('button[aria-label*="play" i]').first();
  await play.click({ timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(5000);
  const buffer = await preview.screenshot().catch(() => null);
  if (buffer) {
    writeFileSync(join(out, "shots", "03b-playing.png"), buffer);
    const picture = PNG.sync.read(buffer);
    let lit = 0;
    for (let i = 0; i < picture.data.length; i += 4) if (picture.data[i] + picture.data[i + 1] + picture.data[i + 2] > 150) lit += 1;
    const share = lit / (picture.data.length / 4);
    check("The film draws something while it plays (not a black stage)", share > 0.01, `${(share * 100).toFixed(1)} percent of the picture is lit`);
  } else check("The film draws something while it plays (not a black stage)", false, "no picture of the player");
  // 5. The editor shows the first scene drawn by the film's own code.
  const tourHref = await page.getByTestId("film-open").getAttribute("href").catch(() => null);
  check("The Edit button opens the editor", Boolean(tourHref));
  if (tourHref) {
    await page.goto(`${site}${tourHref}`);
    await page.getByRole("button", { name: "Scene", exact: true }).click({ timeout: 60000 }).catch(() => {});
    await page.locator("iframe").first().waitFor({ timeout: 90000 }).catch(() => {});
    await page.waitForTimeout(8000);
    await shot("04-editor");
    const sandbox = await page.locator("iframe").count();
    check("The editor draws a designed scene (the sandbox is on the page)", sandbox > 0, `${sandbox} frames`);
  }
  // 6. AI voices for the scenes, then publishing the film and getting its MP4 (VOICES=1, which costs a little for Polly and for the render).
  if (process.env.VOICES === "1" && tourHref) {
    const tourId = tourHref.split("/").pop();
    const wasOnFilmPage = page.url().includes("/describe/");
    if (!wasOnFilmPage) await page.goBack().catch(() => {});
    await page.getByRole("radio", { name: /An AI voice/ }).check({ timeout: 60000 });
    const makeVoices = page.getByRole("button", { name: /Make the voice for/ });
    await makeVoices.click({ timeout: 30000 });
    const voiced = await page.getByText(/Done\. Play the preview to hear it|Every scene has a voice/).first().waitFor({ timeout: 8 * 60 * 1000 }).then(() => true).catch(() => false);
    check("Every scene gets an AI voice (Amazon Polly)", voiced);
    await shot("05-voices", { fullPage: true });
    // Publish from the editor and wait for the video file the share link plays.
    await page.goto(`${site}/tours/${tourId}?panel=publish`);
    const publish = page.getByRole("button", { name: /^Publish version/ });
    await publish.click({ timeout: 90000 });
    const link = page.locator('a[href*="/t/"]').first();
    await link.waitFor({ timeout: 90000 });
    const slug = (await link.getAttribute("href")).split("/t/").pop().split(/[?#]/)[0];
    check("The film is published and has a share link", /^[0-9a-f]{12}$/.test(slug), slug);
    let videoUrl = null;
    const until = Date.now() + 12 * 60 * 1000;
    while (Date.now() < until && !videoUrl) {
      const answer = await page.request.get(`${site}/api/public/tours/${slug}/video`).catch(() => null);
      if (answer?.ok()) videoUrl = (await answer.json().catch(() => null))?.url ?? null;
      if (!videoUrl) await new Promise((done) => setTimeout(done, 10000));
    }
    check("The share link has a video file (the exporter drew the film)", Boolean(videoUrl), videoUrl ? "ready" : "no file after 12 minutes");
    if (videoUrl) {
      const head = await page.request.fetch(videoUrl, { method: "GET", headers: { Range: "bytes=0-1023" } });
      const total = Number((head.headers()["content-range"] ?? "").split("/").pop()) || Number(head.headers()["content-length"] ?? 0);
      check("The video is a real MP4 of a sensible size", (head.headers()["content-type"] ?? "").includes("video/mp4") && total > 100 * 1024, `${(head.headers()["content-type"] ?? "?")}, ${Math.round(total / 1024)} KB`);
      await page.goto(`${site}/t/${slug}`);
      await page.waitForTimeout(6000);
      await shot("06-share-page");
      check("The share page plays the video", (await page.locator("video").count()) > 0);
    }
  }
  check("The pages raised no browser errors", consoleErrors.length === 0, consoleErrors.slice(0, 2).join(" | ").slice(0, 300));
} catch (error) {
  check(`The run completed without an exception`, false, String(error.message).slice(0, 300));
  await shot("error");
} finally {
  await browser.close();
  if (process.env.KEEP === "1") say(`Kept user ${email} (${userId}).`);
  else if (userId) {
    const removed = await admin.deleteUser(userId).catch((error) => ({ error }));
    say(removed?.error ? `Could not delete the test user ${userId}: ${removed.error.message}` : "The test user was deleted.");
  }
}
const failedChecks = results.filter((result) => !result.pass);
say(`\n${results.length - failedChecks.length} of ${results.length} checks passed.`);
process.exit(failedChecks.length ? 1 : 0);
