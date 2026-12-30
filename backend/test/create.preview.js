// Makes a real video scene by scene on a DEPLOYED preview site, the way a person would, and saves what happens at each step.
//   node test/create.preview.js <site-url> <backend-url> [output-folder]
// Example:
//   node test/create.preview.js https://preview-z73y--snow.amplify.app https://utsav-3vam--snow.backend.amplify.app ../sample/remotion/neurosight-create
//
// It creates one temporary verified user with your AWS login (AWS_PROFILE, default snow), signs in, imports a repository, writes the brief
// on /create, reads the outline the helper proposes (and saves it), confirms it as it is, watches every scene being built, opens the
// editor and photographs each scene on the Remotion stage. Then it deletes the user (and the tour with it) unless KEEP=1.
// This costs real AI usage: one outline run and one run for each scene.
// Environment: REPO (default NeuroSight), SECONDS (length asked for, default 60), BRIEF (the brief text), KEEP=1 keeps the user, DESIGN=1 also designs the figure scenes (real model calls), VOICES=1 also makes the AI voices (real Polly calls).
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { chromium } from "playwright-core";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
import { fromIni } from "@aws-sdk/credential-providers";
import { publishFilm } from "./lib/publish-film.js";

const [site, backendUrl, outArg] = process.argv.slice(2);
if (!site?.startsWith("https://") || !backendUrl?.startsWith("https://")) throw new Error("Usage: node test/create.preview.js <https site url> <https backend url> [output folder]");
if (new URL(site).hostname === "snow.amplify.app" && process.env.ALLOW_PRODUCTION !== "1") throw new Error("Refusing to run against production. Set ALLOW_PRODUCTION=1 to do it there.");
process.env.AWS_REGION ??= "us-east-1";
const out = resolve(outArg ?? "../sample/remotion/neurosight-create");
mkdirSync(join(out, "shots"), { recursive: true });
const logFile = join(out, "run.log");
writeFileSync(logFile, `Run started ${new Date().toISOString()}\nSite ${site}\nBackend ${backendUrl}\n`);
const say = (line) => {
  console.log(line);
  appendFileSync(logFile, `${line}\n`);
};
const chromePath = [process.env.CHROME_PATH, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe", "/usr/bin/google-chrome"].find((candidate) => candidate && existsSync(candidate));
if (!chromePath) throw new Error("Chrome was not found. Set CHROME_PATH to its executable.");

const repo = process.env.REPO ?? "https://github.com/Utsav-Singh-35/neuroSight";
const repoName = repo.replace(/^https:\/\/github\.com\//, "");
const seconds = Number(process.env.SECONDS ?? 60);
const brief =
  process.env.BRIEF ??
  "Create a cinematic explainer for NeuroSight, an AI-powered medical imaging platform. Show Brain MRI and Chest X-ray analysis through an animated architecture diagram featuring EfficientNet, ResNet50, DenseNet121 and a Logistic Regression meta-learner. " +
    "Demonstrate AI predictions, confidence scores, Grad-CAM heatmaps and the dashboard. Use futuristic medical visuals, animated diagrams, smooth transitions and professional narration. Explain how NeuroSight makes medical image analysis more interpretable. " +
    'End with: "NeuroSight \u2014 Turning medical images into meaningful insights."';
if (brief.length > 800) throw new Error(`The brief is ${brief.length} characters; the page accepts at most 800.`);

const admin = createServerAdmin({ baseUrl: `${backendUrl}/auth`, awsCredentialsProvider: fromIni({ profile: process.env.AWS_PROFILE ?? "snow" }) });
const email = `create-${Date.now()}@example.com`;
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
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  const created = await admin.createUser({ email, password, name: "Create Preview", data: { emailVerified: true } });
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

  // 1. Sign in and import the repository.
  await page.goto(`${site}/signin`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard");
  await leaveGuide();
  await page.getByLabel("GitHub repository address").fill(repo);
  await page.getByRole("button", { name: "Import repository" }).click();
  const imported = page.getByText(new RegExp(`Imported ${repoName.replace("/", "\\/")}: \\d+ files`));
  await imported.waitFor({ timeout: 900000 });
  check("The repository is imported", true, await imported.innerText());

  // 2. The brief on /create.
  await page.goto(`${site}/create`);
  await leaveGuide();
  const form = page.getByTestId("create-form");
  await form.waitFor({ timeout: 60000 });
  await form.getByLabel("What should the video say?").fill(brief);
  await form.getByLabel("How long should it be?").selectOption(String(seconds));
  await shot("01-brief");
  await page.getByTestId("create-start").click();
  await page.waitForURL("**/create/*", { timeout: 60000 });
  const outlineStarted = Date.now();
  check("The outline run starts", true, page.url());
  await page.getByTestId("agent-progress").waitFor({ timeout: 60000 }).catch(() => {});
  await shot("02-outline-working");

  // 3. The outline: wait for it, read it, save it.
  await page.waitForFunction(() => document.querySelector("[data-testid=outline-editor], [data-testid=create-again]"), null, { timeout: 900000, polling: 3000 });
  const outlineSeconds = ((Date.now() - outlineStarted) / 1000).toFixed(0);
  const gotOutline = (await page.getByTestId("outline-editor").count()) === 1;
  await shot("03-outline", { fullPage: true });
  check("The helper proposes an outline", gotOutline, `${outlineSeconds} s`);
  if (!gotOutline) throw new Error(`No outline: ${(await page.getByTestId("create-status").innerText().catch(() => "")).slice(0, 300)}`);
  const outline = await page.evaluate(() => ({
    title: document.querySelector('[data-testid=outline-editor] input[type=text]')?.value,
    scenes: [...document.querySelectorAll('[data-testid^="outline-scene-"]')].map((row) => ({
      layout: row.querySelector("select")?.value,
      seconds: Number(row.querySelector("input[type=number]")?.value),
      purpose: row.querySelector("textarea")?.value,
      picture: row.querySelector('[data-testid^="outline-picture-"]')?.textContent ?? null,
    })),
  }));
  writeFileSync(join(out, "outline.json"), JSON.stringify(outline, null, 2));
  say(`Outline "${outline.title}": ${outline.scenes.map((scene) => `${scene.layout} ${scene.seconds}s`).join(" | ")}`);
  for (const [i, scene] of outline.scenes.entries()) say(`   ${i + 1}. ${scene.layout}: ${scene.purpose}${scene.picture ? ` [${scene.picture}]` : ""}`);
  const kinds = new Set(outline.scenes.map((scene) => scene.layout));
  check("The outline is varied, not a row of text", kinds.size >= 4, [...kinds].join(", "));
  check("It opens with a title and ends with an end card", outline.scenes[0].layout === "title" && outline.scenes.at(-1).layout === "end");
  // The repository may not state figures for a case, and then the honest outline has pictures and diagrams instead of a result card.
check("It plans a diagram and a picture, result or figures scene", kinds.has("diagram") && (kinds.has("result") || kinds.has("stats") || kinds.has("steps") || kinds.has("picture")));
  check("The outline can be confirmed as it is", await page.getByTestId("outline-confirm").isEnabled());

  // 4. Confirm, and watch the scenes being built.
  await page.getByTestId("outline-confirm").click();
  await page.getByTestId("build-board").waitFor({ timeout: 90000 });
  const buildStarted = Date.now();
  check("Confirming makes the tour and opens the build board", true, page.url());
  await shot("04-build-started");
  const total = outline.scenes.length;
  const seenAt = {};
  let last = "";
  const deadline = Date.now() + 1500000;
  for (;;) {
    const states = await page.evaluate((n) => Array.from({ length: n }, (_, i) => document.querySelector(`[data-testid="build-state-${i}"]`)?.textContent ?? "?"), total);
    states.forEach((state, i) => {
      if (!seenAt[`${i}:${state}`]) {
        seenAt[`${i}:${state}`] = ((Date.now() - buildStarted) / 1000).toFixed(0);
        say(`   scene ${i + 1}: ${state} (${seenAt[`${i}:${state}`]} s after confirming)`);
      }
    });
    const line = states.join(",");
    if (line !== last) {
      last = line;
      await shot(`05-build-${String(Object.keys(seenAt).length).padStart(2, "0")}`);
    }
    if (states.every((state) => state === "Ready" || state === "Could not be built")) break;
    if (Date.now() > deadline) throw new Error(`The build did not finish in time: ${line}`);
    await sleep(4000);
  }
  const finalStates = await page.evaluate((n) => Array.from({ length: n }, (_, i) => document.querySelector(`[data-testid="build-state-${i}"]`)?.textContent ?? "?"), total);
  const ready = finalStates.filter((state) => state === "Ready").length;
  const buildSeconds = ((Date.now() - buildStarted) / 1000).toFixed(0);
  await shot("06-build-finished", { fullPage: true });
  check("Every scene is built", ready === total, `${ready} of ${total} in ${buildSeconds} s`);
  for (const [i, state] of finalStates.entries()) {
    if (state !== "Ready") say(`   scene ${i + 1} (${outline.scenes[i].layout}): ${(await page.getByTestId(`build-scene-${i}`).innerText()).replace(/\s+/g, " ").slice(0, 300)}`);
  }
  writeFileSync(join(out, "build.json"), JSON.stringify({ outline, states: finalStates, seenAt, buildSeconds, outlineSeconds }, null, 2));

  // 4b. With DESIGN=1: the figure scenes are designed by a model (real Kimi calls, about 20 cents a scene, covered by credits).
  let designedCount = 0;
  if (process.env.DESIGN === "1") {
    const panel = page.getByTestId("design-panel");
    const shown = await panel.isVisible().catch(() => false);
    const hasFigureScenes = outline.scenes.some((scene) => ["result", "steps", "stats"].includes(scene.layout));
    // With no result, steps or stats scene there is nothing to design, and the board says nothing.
    check(hasFigureScenes ? "The board offers to design the figure scenes" : "The board offers no design when there is no figure scene", shown === hasFigureScenes);
    if (shown) {
      const label = await page.getByTestId("design-start").innerText();
      say(`   design button: ${label}`);
      await shot("06b-design-offer", { fullPage: true });
      await page.getByTestId("design-start").click();
      const designStarted = Date.now();
      // Only a scene that was built can be designed: one that could not be built is reported by the build check, not waited for here.
      const wanted = outline.scenes.map((scene, i) => (["result", "steps", "stats"].includes(scene.layout) && finalStates[i] === "Ready" ? i : -1)).filter((i) => i >= 0);
      const texts = {};
      for (;;) {
        const now = await page.evaluate((list) => list.map((i) => document.querySelector(`[data-testid="design-state-${i}"]`)?.textContent ?? (document.querySelector(`[data-testid="design-failed-${i}"]`) ? "failed" : "")), wanted);
        now.forEach((text, k) => {
          if (text !== texts[wanted[k]]) {
            texts[wanted[k]] = text;
            say(`   design, scene ${wanted[k] + 1}: ${text || "-"} (${((Date.now() - designStarted) / 1000).toFixed(0)} s)`);
          }
        });
        if (now.every((text) => text === "Designed" || text === "failed")) break;
        if (Date.now() - designStarted > 15 * 60 * 1000) break;
        await sleep(4000);
      }
      designedCount = Object.values(texts).filter((text) => text === "Designed").length;
      await shot("06c-designed", { fullPage: true });
      check("The figure scenes are designed", designedCount === wanted.length, `${designedCount} of ${wanted.length} in ${((Date.now() - designStarted) / 1000).toFixed(0)} s`);
      for (const [i, text] of Object.entries(texts)) if (text === "failed") say(`   scene ${Number(i) + 1}: ${(await page.getByTestId(`design-failed-${i}`).innerText().catch(() => "")).slice(0, 300)}`);
    }
  }
  // 4c. With VOICES=1: an AI voice for every scene that has a script (real Polly calls, a fraction of a cent each).
  let voicesMade = 0;
  if (process.env.VOICES === "1") {
    const panel = page.getByTestId("voice-panel");
    const shown = await panel.isVisible().catch(() => false);
    check("The board offers to make the voices", shown);
    if (shown) {
      say(`   voice button: ${await page.getByTestId("voice-start").innerText()}`);
      await shot("06d-voice-offer", { fullPage: true });
      await page.getByTestId("voice-start").click();
      const voiceStarted = Date.now();
      for (;;) {
        const states = await page.evaluate((n) => Array.from({ length: n }, (_, i) => document.querySelector(`[data-testid="voice-state-${i}"]`)?.textContent ?? (document.querySelector(`[data-testid="voice-failed-${i}"]`) ? "failed" : "")), total);
        const working = states.filter((text) => text === "Making the voice").length;
        const done = states.filter((text) => text === "Voice added").length;
        const failed = states.filter((text) => text === "failed").length;
        if (working === 0 && (done > 0 || failed > 0) && !(await page.getByTestId("voice-start").isDisabled().catch(() => false))) {
          voicesMade = done;
          break;
        }
        if (Date.now() - voiceStarted > 8 * 60 * 1000) break;
        await sleep(3000);
      }
      await shot("06e-voices-done", { fullPage: true });
      const stillNeeding = await page.getByTestId("voice-panel").isVisible().catch(() => false);
      check("Every scene with a script has a voice", voicesMade > 0 && !stillNeeding, `${voicesMade} voices in ${((Date.now() - voiceStarted) / 1000).toFixed(0)} s`);
    }
  }
  // 5. The editor: every scene on the Remotion stage, none of them still a placeholder.
  await page.getByTestId("build-editor").click();
  await page.waitForURL("**/tours/**", { timeout: 60000 });
  const tourUrl = page.url();
  say(`Tour: ${tourUrl}`);
  await page.getByTestId("studio-stage").waitFor({ timeout: 90000 });
  await leaveGuide();
  const rows = page.locator(".studio-left .scene-row");
  await rows.first().waitFor({ timeout: 30000 });
  const rowCount = await rows.count();
  check("The editor lists every scene", rowCount === total, `${rowCount} of ${total}`);
  let placeholders = 0;
  let onStage = 0;
  for (let i = 0; i < rowCount; i += 1) {
    await rows.nth(i).locator(".scene-row__number").click();
    await page.getByTestId("remotion-stage").waitFor({ timeout: 45000 }).catch(() => {});
    await sleep(1800);
    // A picture is hidden until its size is known: wait for the pictures of this scene to load before looking at it.
    await page.waitForFunction(() => Array.from(document.querySelectorAll('[data-testid="remotion-stage"] img')).every((img) => img.complete && img.naturalWidth > 0), null, { timeout: 15000 }).catch(() => {});
    await sleep(600);
    const text = await page.locator('[data-testid="remotion-stage"] .rstage__player').innerText().catch(() => "");
    // A designed scene runs in a sandboxed frame: its words are not in the page text, so the frame itself shows it is drawn.
    const framed = await page.locator('[data-testid="sandboxed-scene"] iframe[title="The designed scene"]').count().catch(() => 0);
    if (text || framed) onStage += 1;
    if (framed) say(`   scene ${i + 1} is a designed scene (sandboxed frame)`);
    if (/Building this scene/.test(text)) placeholders += 1;
    await shot(`scene-${String(i + 1).padStart(2, "0")}`);
    say(`   editor, scene ${i + 1}: ${text.replace(/\s+/g, " ").slice(0, 150)}`);
  }
  check("Every scene is drawn by Remotion on the editor stage", onStage === rowCount, `${onStage} of ${rowCount}`);
  // A scene that could not be built is still a placeholder, and that is the truth; one that is Ready must not be.
  check("Every scene that was built is in the editor, and none that was built is still a placeholder", placeholders === finalStates.filter((state) => state !== "Ready").length, `${placeholders} placeholders, ${finalStates.filter((state) => state !== "Ready").length} not built`);
  if (process.env.DESIGN === "1" && designedCount > 0) {
    const frames = await page.locator('[data-testid="sandboxed-scene"] iframe[title="The designed scene"]').count().catch(() => 0);
    say(`   designed scenes visited: sandbox frames seen on the last scene: ${frames}`);
  }
  // 6. With PUBLISH=1: publish the video, wait for its MP4, and keep the file and the share link (the test account cannot be signed into, so this is how the film is seen).
  if (process.env.PUBLISH === "1") {
    const tourId = tourUrl.split("/tours/").pop().split(/[?#/]/)[0];
    const published = await publishFilm({ page, site, tourId, out, say, check, name: "github-film" });
    say(`SHARE LINK: ${published.link}`);
  }
  check("No script errors in the browser", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | ").slice(0, 300));
} catch (error) {
  say(`ERROR ${String(error?.stack ?? error).slice(0, 900)}`);
  check("The run completed without an unexpected error", false, String(error?.message ?? error).slice(0, 200));
  await shot("99-error", { fullPage: true });
} finally {
  await browser.close();
  if (userId && process.env.KEEP !== "1") {
    await admin.deleteUser({ userId }).catch(() => {});
    say("Deleted the temporary user (and with it the tour).");
  } else if (userId) {
    say(`KEPT the user: ${email} / ${password}`);
  }
}
const failed = results.filter((item) => !item.pass);
say(`\n${results.length - failed.length} passed, ${failed.length} failed.`);
process.exit(failed.length ? 1 : 0);
