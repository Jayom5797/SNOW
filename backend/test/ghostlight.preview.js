// Makes a real video on a DEPLOYED preview site, the way a person would, and saves the MP4 and screenshots of each step.
//   node test/ghostlight.preview.js <site-url> <backend-url> [output-folder]
// Example:
//   node test/ghostlight.preview.js https://preview-z73y--snow.amplify.app https://utsav-3vam--snow.backend.amplify.app ../sample/remotion/ghostlight
//
// It creates one temporary verified user with your AWS login (AWS_PROFILE, default snow), drives your installed Chrome through the real
// pages: imports https://github.com/Utsav-Singh-35/ghostlight-isles, asks the helper for a video ("Make the whole video for me", an AI
// voice reads every scene), turns on the motion and finishing effects in the studio, publishes, exports an MP4 through the exporter
// Lambda, and saves it. Then it deletes the user (and with it the tour). This costs a few cents: one helper run and the AI voices.
// Environment: REPO (default the Ghostlight Isles address), SECONDS (length asked for, default 60), BRIEF (the brief text),
// KEEP=1 keeps the user (the address and password are printed, so you can look at the tour yourself).
import { existsSync, mkdirSync, statSync, writeFileSync, appendFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { chromium } from "playwright-core";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
import { fromIni } from "@aws-sdk/credential-providers";

const [site, backendUrl, outArg] = process.argv.slice(2);
if (!site?.startsWith("https://") || !backendUrl?.startsWith("https://")) throw new Error("Usage: node test/ghostlight.preview.js <https site url> <https backend url> [output folder]");
if (new URL(site).hostname === "snow.amplify.app" && process.env.ALLOW_PRODUCTION !== "1") throw new Error("Refusing to run against production. Set ALLOW_PRODUCTION=1 to do it there.");
process.env.AWS_REGION ??= "us-east-1";
const out = resolve(outArg ?? "../sample/remotion/ghostlight");
mkdirSync(join(out, "shots"), { recursive: true });
const logFile = join(out, "run.log");
writeFileSync(logFile, `Run started ${new Date().toISOString()}\nSite ${site}\nBackend ${backendUrl}\n`);
const say = (line) => {
  console.log(line);
  appendFileSync(logFile, `${line}\n`);
};
const chromePath = [process.env.CHROME_PATH, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe", "/usr/bin/google-chrome"].find((candidate) => candidate && existsSync(candidate));
if (!chromePath) throw new Error("Chrome was not found. Set CHROME_PATH to its executable.");

const repo = process.env.REPO ?? "https://github.com/Utsav-Singh-35/ghostlight-isles";
const repoName = repo.replace(/^https:\/\/github\.com\//, "");
const seconds = Number(process.env.SECONDS ?? 60);
// The brief is at most 800 characters (the page refuses more).
const brief =
  process.env.BRIEF ??
  "A cinematic trailer for Ghostlight Isles, a 3D pirate game in a browser tab. Open with the title and the line 'The dead sail at night. Keep your lanterns lit.' " +
    "The problem: raids that can be faked because the player's browser reports the result, and games that need an install and an account. " +
    "The solution: the server replays every battle from the player's inputs before it pays any loot, you play in seconds as a guest, and every spooky effect does a job: fog hides ghosts, the lantern reveals them, the Blood Moon warns you. " +
    "Use the real screenshots of sailing and the Blood Moon, and one code scene from the server's raid code. End with the name.";
if (brief.length > 800) throw new Error(`The brief is ${brief.length} characters; the page accepts at most 800.`);const admin = createServerAdmin({ baseUrl: `${backendUrl}/auth`, awsCredentialsProvider: fromIni({ profile: process.env.AWS_PROFILE ?? "snow" }) });
const email = `ghostlight-${Date.now()}@example.com`;
const password = `Gl-${randomBytes(12).toString("base64url")}`;
const started = Date.now();
const seconds_since = () => `${((Date.now() - started) / 1000).toFixed(0).padStart(4)} s`;
const results = [];
function check(name, pass, detail = "") {
  results.push({ name, pass });
  say(`${seconds_since()}  ${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}
let userId;
let page;
const shot = async (name) => {
  if (page) await page.screenshot({ path: join(out, "shots", `${name}.png`) }).catch(() => {});
};

const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  const created = await admin.createUser({ email, password, name: "Ghostlight Preview", data: { emailVerified: true } });
  if (created.error) throw new Error(`createUser: ${created.error.message}`);
  userId = (created.data.user ?? created.data).id;
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true });
  page = await context.newPage();
  const consoleErrors = [];
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
  });

  // 1. Sign in and import the repository.
  await page.goto(`${site}/signin`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard");
  await page.getByLabel("GitHub repository address").fill(repo);
  await page.getByRole("button", { name: "Import repository" }).click();
  await shot("01-importing");
  const imported = page.getByText(new RegExp(`Imported ${repoName.replace("/", "\\/")}: \\d+ files`));
  await imported.waitFor({ timeout: 900000 });
  const summary = await imported.innerText();
  check("The repository is imported", true, summary);
  await shot("02-imported");

  // 2. Ask for the video: the brief, the length, the whole video made for me, and start.
  await page.goto(`${site}/make`);
  const form = page.getByTestId("make-form");
  // A first-time visitor gets the guided tour card; close it so it is not in the way.
  const leave = page.getByRole("button", { name: "Leave the guide" }).or(page.getByRole("link", { name: "Leave the guide" }));
  if (await leave.first().isVisible().catch(() => false)) await leave.first().click();
  await form.getByLabel("What should the video say?").fill(brief);
  await form.getByLabel("How long should it be?").selectOption(String(seconds));
  const auto = page.getByTestId("make-auto").getByRole("checkbox");
  if (!(await auto.isChecked())) await auto.check();
  await shot("03-brief");
  await form.getByRole("button", { name: /^(Make my video|Start the plan)$/ }).click();
  await page.getByTestId("start-dialog").waitFor();
  await shot("04-start-dialog");
  await page.getByTestId("make-confirm").click();
  await page.waitForURL("**/make/*");
  const planStarted = Date.now();
  await page.getByTestId("agent-progress").waitFor({ timeout: 60000 });
  await shot("05-helper-working");
  check("The helper starts reading the repository", true);

  // 3. The helper plans, the plan becomes a tour, and an AI voice reads each scene. Wait for "Your video is ready".
  await page.waitForFunction(() => document.querySelector("[data-testid=make-ready], [data-testid=ready-dialog]") || /could not finish|stopped before/.test(document.body.innerText), null, { timeout: 1500000, polling: 3000 });
  const planSeconds = ((Date.now() - planStarted) / 1000).toFixed(0);
  const ready = (await page.getByTestId("make-ready").count()) + (await page.getByTestId("ready-dialog").count()) > 0;
  await shot("06-after-plan");
  check("The plan, the tour and the voices are made", ready, `${planSeconds} s`);
  if (!ready) throw new Error(`The helper did not finish: ${(await page.locator("main").innerText()).slice(0, 400)}`);
  if (await page.getByTestId("ready-dialog").count()) await page.keyboard.press("Escape");
  await page.getByTestId("make-ready").getByRole("link", { name: /Edit/i }).first().click();
  await page.waitForURL("**/tours/**");
  const tourUrl = page.url();
  say(`Tour: ${tourUrl}`);
  await page.getByTestId("studio-export").waitFor({ timeout: 60000 });
  await shot("07-studio");
  const scenes = await page.locator('[data-testid="scene-card"], .studio-scenes li').count();
  say(`Scenes in the studio: ${scenes}`);

  // 4. Motion and finish, chosen in the studio: a moving background, finishing effects, a transition.
  const fxPanel = page.getByTestId("effects-panel");
  await fxPanel.waitFor({ timeout: 30000 });
  await fxPanel.locator("#fx-backdrop").selectOption(process.env.BACKDROP ?? (await fxPanel.locator('#fx-backdrop option[value="sea"]').count() ? "sea" : "aurora"));
  if (await fxPanel.locator("#fx-accent").count()) await fxPanel.locator("#fx-accent").selectOption(process.env.ACCENT ?? "lantern");
  for (const label of ["Darker corners", "Glow on what is being discussed", "Light sweep between scenes", "Slow push-in on every scene"]) await fxPanel.getByLabel(label).check();
  await page.getByTestId("transition-panel").locator("#transition-type").selectOption(process.env.TRANSITION ?? "iris");
  await shot("08-effects-chosen");
  check("The motion and finish effects are chosen in the studio", (await fxPanel.locator("#fx-backdrop").inputValue()) !== "");

  // 5. Publish.
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByRole("button", { name: "Publish version 1" }).waitFor({ timeout: 60000 });
  await shot("09-publish-panel");
  const warnings = await page.getByTestId("publish-checks").innerText().catch(() => "");
  if (warnings) say(`Publish checks: ${warnings.replace(/\s+/g, " ").slice(0, 400)}`);
  await page.getByRole("button", { name: "Publish version 1" }).click();
  await page.getByTestId("publish-live").waitFor({ timeout: 60000 });
  const link = await page.locator("#share-link").inputValue().catch(() => "");
  check("The tour is published", /\/t\/[0-9a-f]{12}/.test(link), link);

  // 6. Export an MP4 through the exporter Lambda and save it.
  await page.getByTestId("studio-export").click();
  await page.getByTestId("export-start").waitFor({ timeout: 30000 });
  await shot("10-export-window");
  const exportStarted = Date.now();
  await page.getByTestId("export-start").click();
  await page.waitForFunction(() => document.querySelector("[data-testid=export-done], [data-testid=export-failed]"), null, { timeout: 1200000, polling: 3000 });
  const exportSeconds = ((Date.now() - exportStarted) / 1000).toFixed(0);
  const failed = (await page.getByTestId("export-failed").count()) ? await page.getByTestId("export-failed").innerText() : "";
  await shot("11-export-result");
  check("The exporter makes the video", (await page.getByTestId("export-done").count()) === 1, failed || `${exportSeconds} s`);
  if ((await page.getByTestId("export-done").count()) === 1) {
    const [download] = await Promise.all([page.waitForEvent("download", { timeout: 120000 }), page.getByTestId("export-download").click()]);
    const file = join(out, "ghostlight-isles-from-preview.mp4");
    await download.saveAs(file);
    const probe = JSON.parse(spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name,codec_type,width,height,r_frame_rate:format=duration", "-of", "json", file], { encoding: "utf8" }).stdout || "{}");
    const video = (probe.streams ?? []).find((stream) => stream.codec_type === "video");
    const audio = (probe.streams ?? []).find((stream) => stream.codec_type === "audio");
    check("The downloaded file is a video with sound", video?.codec_name === "h264" && audio?.codec_name === "aac", `${video?.codec_name} ${video?.width}x${video?.height} ${video?.r_frame_rate}, ${audio?.codec_name}, ${Number(probe.format?.duration ?? 0).toFixed(1)} s, ${(statSync(file).size / 1e6).toFixed(1)} MB`);
    for (const t of [1, 6, 12, 20, 30, 40, 50]) spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-ss", String(t), "-i", file, "-frames:v", "1", join(out, "shots", `frame-${String(t).padStart(2, "0")}s.png`)]);
  }
  check("The browser console showed no errors", consoleErrors.length === 0, consoleErrors.slice(0, 2).join(" | "));
} catch (error) {
  check("The run completed without an unexpected error", false, String(error?.message ?? error).slice(0, 500));
  await shot("99-error");
} finally {
  await browser.close();
  if (process.env.KEEP === "1") say(`Kept the user: ${email} / ${password}`);
  else if (userId) {
    const removed = await admin.deleteUser({ userId }).catch((error) => ({ error }));
    say(removed?.error ? `Could not delete the temporary user ${userId}: ${removed.error.message}` : "Deleted the temporary user (and with it the tour).");
  }
  const failed = results.filter((r) => !r.pass).length;
  say(`${results.length - failed} passed, ${failed} failed.`);
  process.exitCode = failed ? 1 : 0;
}
