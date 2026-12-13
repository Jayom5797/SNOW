import { randomBytes } from "node:crypto";
// Records one sample video per feature against the LOCAL app, into the top-level `sample/` folder.
// Run with the local stack up (`aws amplifygen3 local run`):  npm run record-samples -w backend
// Optional: pass feature names to record only those, e.g. `node test/record-samples.local.js tours diagram`.
//
// Like the other local tests it makes temporary users and data (and deletes them afterwards).
// The videos show a real Chrome window being driven slowly, with a red dot for the mouse.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { chromium } from "playwright-core";
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
import { makePng } from "./png.js";

const state = JSON.parse(readFileSync(new URL("../../amplify.local.json", import.meta.url), "utf8")).local;
const url = state?.endpoint;
const mail = state?.mail_url;
const APP = "http://localhost:3000";
const isLocal = (value) => /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(value ?? "");
if (!isLocal(url) || !isLocal(mail)) throw new Error("Refusing to run: the backend or mail catcher is not local.");
const chromePath = [process.env.CHROME_PATH, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe", "/usr/bin/google-chrome"].find((candidate) => candidate && existsSync(candidate));
if (!chromePath) throw new Error("Chrome was not found. Set CHROME_PATH to its executable.");

process.env.AWS_REGION ??= "us-east-1";
const admin = createServerAdmin({ baseUrl: `${url}/auth` });
const service = createClient(url, undefined, { awsCredentialsProvider: async () => ({ accessKeyId: "local", secretAccessKey: "local" }) });
const run = Date.now();
const SAMPLE_DIR = resolve(import.meta.dirname, "../../sample");
// --one records every feature in ONE continuous video (sample/00-everything.webm) instead of one video each.
const single = process.argv.includes("--one");
const wanted = process.argv.slice(2).filter((word) => word !== "--one");
const emails = [];
const made = [];
const failures = [];
let storedDir = null;

const must = (result, what) => {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  return result.data;
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
async function makeUser(label) {
  const email = `sample-${label}-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  emails.push(email);
  const { data, error } = await admin.createUser({ email, password, name: `Sample ${label}`, data: { emailVerified: true } });
  if (error) throw new Error(`createUser ${label}: ${error.message}`);
  return { email, password, id: (data.user ?? data).id };
}
async function latestMail(to, subjectPart, sinceMs) {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    const list = await (await fetch(`${mail}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`)).json();
    const hit = (list.messages ?? []).find((m) => new Date(m.Created).getTime() >= sinceMs && m.Subject.toLowerCase().includes(subjectPart));
    if (hit) return await (await fetch(`${mail}/api/v1/message/${hit.ID}`)).json();
    await sleep(500);
  }
  return null;
}
const linkIn = (message, prefix) =>
  `${message.Text ?? ""}\n${message.HTML ?? ""}`
    .match(/https?:\/\/[^\s"'<>]+/g)
    ?.map((link) => link.replace(/&amp;/g, "&"))
    .find((link) => link.startsWith(prefix));

const CURSOR = `
  addEventListener("DOMContentLoaded", () => {
    const dot = document.createElement("div");
    dot.style.cssText = "position:fixed;z-index:2147483647;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;background:rgba(255,60,40,.75);border:2px solid #fff;pointer-events:none;left:-50px;top:-50px;transition:left .08s,top .08s";
    document.documentElement.appendChild(dot);
    addEventListener("mousemove", (e) => { dot.style.left = e.clientX + "px"; dot.style.top = e.clientY + "px"; }, true);
  });`;

async function signIn(page, user) {
  if (single) {
    await page.goto(`${APP}/dashboard`);
    await page.waitForLoadState("networkidle").catch(() => {});
    if (/\/dashboard/.test(page.url())) return;
  }
  await page.goto(`${APP}/signin`);
  await typeInto(page.getByLabel("Email"), user.email);
  await typeInto(page.getByLabel("Password", { exact: true }), user.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard");
}
// Typing that can be watched.
async function typeInto(locator, text) {
  await locator.click();
  await locator.fill("");
  await locator.pressSequentially(text, { delay: 55 });
}
const beat = (page, ms = 900) => page.waitForTimeout(ms);

// In one-video mode every feature runs in the same window, one after another.
let shared = null;
const banner = (page, text) =>
  page
    .evaluate((label) => {
      document.getElementById("sample-banner")?.remove();
      const el = document.createElement("div");
      el.id = "sample-banner";
      el.textContent = label;
      el.style.cssText = "position:fixed;z-index:2147483646;left:50%;bottom:16px;transform:translateX(-50%);max-width:90%;padding:8px 16px;border-radius:8px;background:#000c;color:#fff;font:600 18px system-ui,sans-serif;pointer-events:none";
      document.documentElement.appendChild(el);
      setTimeout(() => el.remove(), 4000);
    }, text)
    .catch(() => {});
async function openShared() {
  const tmp = resolve(SAMPLE_DIR, ".tmp-everything");
  rmSync(tmp, { recursive: true, force: true });
  const browser = await chromium.launch({ executablePath: chromePath, headless: true, slowMo: 250, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, permissions: ["microphone", "camera"], recordVideo: { dir: tmp, size: { width: 1280, height: 720 } } });
  await context.addInitScript(CURSOR);
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  shared = { tmp, browser, context, page, problems };
}
async function closeShared() {
  if (!shared) return;
  const { tmp, browser, context, page, problems } = shared;
  shared = null;
  const video = page.video();
  await context.close();
  await browser.close();
  const file = resolve(SAMPLE_DIR, "00-everything.webm");
  rmSync(file, { force: true });
  renameSync(await video.path(), file);
  rmSync(tmp, { recursive: true, force: true });
  if (problems.length) failures.push(`00-everything: ${problems.join(" | ")}`);
  console.log("  saved: sample/00-everything.webm");
}
// Records one feature in its own browser window and saves it as sample/<name>.webm.
async function feature(name, title, steps) {
  if (wanted.length && !wanted.some((word) => name.includes(word))) return;
  console.log(`Recording ${name} ...`);
  if (single) {
    if (!shared) await openShared();
    await banner(shared.page, title);
    await beat(shared.page, 2500);
    try {
      await steps(shared.page, shared.context);
      await beat(shared.page, 1500);
      made.push({ name, title, ok: true });
    } catch (error) {
      shared.problems.push(`${name}: ${String(error.message).split("\n")[0]}`);
      await shared.page.screenshot({ path: resolve(SAMPLE_DIR, `FAILED-${name}.png`) }).catch(() => {});
      made.push({ name, title, ok: false });
      console.log(`  FAILED: ${name}`);
    }
    return;
  }
  const tmp = resolve(SAMPLE_DIR, `.tmp-${name}`);
  rmSync(tmp, { recursive: true, force: true });
  const browser = await chromium.launch({ executablePath: chromePath, headless: true, slowMo: 250, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, permissions: ["microphone", "camera"], recordVideo: { dir: tmp, size: { width: 1280, height: 720 } } });
  await context.addInitScript(CURSOR);
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  if (process.env.DEBUG_NET) page.on("response", async (response) => { if (response.status() >= 400) console.log("  [http]", response.status(), response.url().slice(0, 120), (await response.text().catch(() => "")).slice(0, 200)); });
  let ok = true;
  try {
    await steps(page, context);
    await beat(page, 1500);
  } catch (error) {
    ok = false;
    problems.push(String(error.message).split("\n")[0]);
    await page.screenshot({ path: resolve(SAMPLE_DIR, `FAILED-${name}.png`) }).catch(() => {});
  }
  const video = page.video();
  await context.close();
  await browser.close();
  const file = resolve(SAMPLE_DIR, `${name}.webm`);
  rmSync(file, { force: true });
  renameSync(await video.path(), file);
  rmSync(tmp, { recursive: true, force: true });
  made.push({ name, title, ok });
  if (!ok || problems.length) failures.push(`${name}: ${problems.join(" | ")}`);
  console.log(`  ${ok ? "saved" : "SAVED WITH A FAILURE"}: sample/${name}.webm`);
}

mkdirSync(SAMPLE_DIR, { recursive: true });
try {
  // Seed one user with a repository, a finished snapshot, files, symbols and stored text.
  const user = await makeUser("a");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "sample-org", github_name: "upload-service" }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "c".repeat(40), status: "ready", file_count: 2, total_bytes: 400, completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const MAIN_PY = ["import os", "", "def upload(path):", "    data = open(path).read()", "    return clean(data)", "", "class Cleaner:", "    def run(self, rows):", "        return [r.strip() for r in rows]", "", "VALUE = 1", ""].join("\n");
  const files = must(
    await service
      .from("snapshot_files")
      .insert([
        { snapshot_id: snap.id, owner_id: user.id, path: "app/main.py", language: "python", support_level: "deep", size_bytes: MAIN_PY.length, line_count: 12 },
        { snapshot_id: snap.id, owner_id: user.id, path: "README.md", language: "markdown", support_level: "file", size_bytes: 40, line_count: 3 },
      ])
      .select("id,path"),
    "files",
  );
  const mainFile = files.find((file) => file.path === "app/main.py");
  must(
    await service.from("symbols").insert([
      { snapshot_id: snap.id, file_id: mainFile.id, owner_id: user.id, name: "upload", qualified_name: "app.main.upload", kind: "function", start_line: 3, end_line: 5 },
      { snapshot_id: snap.id, file_id: mainFile.id, owner_id: user.id, name: "Cleaner", qualified_name: "app.main.Cleaner", kind: "class", start_line: 7, end_line: 9 },
    ]),
    "symbols",
  );
  storedDir = resolve(import.meta.dirname, "../../.local-storage/snapshots", snap.id);
  for (const [path, text] of [["app/main.py", MAIN_PY], ["README.md", "# Upload service\nAccepts a file, cleans it, and reports the rows.\n"]]) {
    const full = resolve(storedDir, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, text);
  }

  // 1. Sign up, confirm by email, sign in, sign out --------------------------------------------
  await feature("01-sign-up-and-sign-in", "Create an account, confirm the email, sign in and out", async (page) => {
    const email = `sample-new-${run}@example.com`;
    emails.push(email);
    const password = `${randomBytes(12).toString("base64url")}Aa1`;
    await page.goto(`${APP}/`);
    await beat(page, 1800);
    await page.getByRole("link", { name: "Sign in" }).first().click();
    await page.getByRole("link", { name: "Create an account" }).click();
    await typeInto(page.getByLabel("Name"), "Sample Person");
    await typeInto(page.getByLabel("Email"), email);
    await typeInto(page.getByLabel("Password", { exact: true }), "short");
    const startedAt = Date.now() - 2000;
    await page.getByRole("button", { name: "Create account" }).click();
    await page.getByText("Use at least 10 characters.").last().waitFor();
    await beat(page, 1500);
    await typeInto(page.getByLabel("Password", { exact: true }), password);
    await page.getByRole("button", { name: "Create account" }).click();
    await page.getByRole("heading", { name: "Check your email" }).waitFor();
    await beat(page, 1800);
    const message = await latestMail(email, "verify", startedAt);
    if (!message) throw new Error("The verification email never arrived.");
    await page.goto(linkIn(message, url));
    await page.getByRole("heading", { name: "Email confirmed" }).waitFor();
    await beat(page, 1500);
    await page.goto(`${APP}/signin`);
    await typeInto(page.getByLabel("Email"), email);
    await typeInto(page.getByLabel("Password", { exact: true }), "wrong-password-1");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("alert").first().waitFor();
    await beat(page, 1500);
    await typeInto(page.getByLabel("Password", { exact: true }), password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL("**/dashboard");
    await beat(page, 1800);
    await page.getByRole("button", { name: /Account menu/ }).click();
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.getByRole("button", { name: /Account menu/ }).waitFor({ state: "detached" }).catch(() => {});
  });

  // 2. Account pages ----------------------------------------------------------------------------
  await feature("02-dashboard-profile-settings-help", "Dashboard, profile, settings, help and the home page docs", async (page) => {
    await signIn(page, user);
    await beat(page, 2000);
    await page.getByRole("navigation", { name: "Account" }).getByRole("link", { name: "Profile" }).click();
    await page.waitForURL("**/profile");
    await beat(page, 2000);
    await page.getByRole("navigation", { name: "Account" }).getByRole("link", { name: "Settings" }).click();
    await page.waitForURL("**/settings");
    await beat(page, 2000);
    await page.mouse.wheel(0, 500);
    await beat(page, 1500);
    await page.getByRole("navigation", { name: "Account" }).getByRole("link", { name: "Help" }).click();
    await page.waitForURL("**/help");
    await beat(page, 2000);
    await page.goto(`${APP}/#docs`);
    await beat(page, 3000);
  });

  // 3. Browse an imported repository -------------------------------------------------------------
  await feature("03-browse-imported-code", "Open an imported repository, find a file, read colored code, jump to a symbol", async (page) => {
    await signIn(page, user);
    await beat(page, 1200);
    await page.getByRole("link", { name: /upload-service/ }).first().click();
    await page.waitForURL("**/repositories/*");
    await beat(page, 2000);
    await typeInto(page.getByLabel("Filter files"), "main");
    await beat(page, 1000);
    await page.locator(".repo-files__list").getByRole("button", { name: /app\/main\.py/ }).click();
    await page.getByText("def upload(path):").first().waitFor();
    await beat(page, 2500);
    await page.getByRole("button", { name: /Cleaner/ }).first().click();
    await beat(page, 3000);
  });

  // 4. Tours: list, create, scenes ---------------------------------------------------------------
  let tourId = null;
  await feature("04-tours-and-scenes", "Create a tour, add scenes, rename, reorder, autosave, delete a scene", async (page) => {
    await signIn(page, user);
    await page.getByRole("navigation", { name: "Account" }).getByRole("link", { name: "Tours" }).click();
    await page.waitForURL("**/tours");
    await beat(page, 1800);
    await typeInto(page.getByLabel("Title", { exact: true }), "How an upload becomes a report");
    await page.getByRole("button", { name: "Create tour" }).click();
    await page.waitForURL("**/tours/*");
    tourId = page.url().split("/").pop();
    await page.getByRole("heading", { name: "Scenes", exact: true }).waitFor();
    await beat(page, 1800);
    const add = page.getByRole("button", { name: "Add a scene" });
    await add.click();
    await page.keyboard.type("The upload arrives", { delay: 60 });
    await add.click();
    await page.keyboard.type("Rows are cleaned", { delay: 60 });
    await add.click();
    await page.keyboard.type("The report", { delay: 60 });
    await page.locator(".save-status", { hasText: "All changes saved" }).waitFor();
    await beat(page, 1800);
    await page.getByRole("button", { name: "Move The report up" }).click();
    await beat(page, 1500);
    await page.getByRole("button", { name: "Delete Rows are cleaned" }).click();
    await beat(page, 1200);
    await page.getByRole("button", { name: "Delete scene" }).click();
    await page.locator(".save-status", { hasText: "All changes saved" }).waitFor();
    await beat(page, 1800);
    await page.reload();
    await page.getByRole("heading", { name: "Scenes", exact: true }).waitFor();
    await beat(page, 2500);
  });

  // 5. Diagram editor and code references --------------------------------------------------------
  await feature("05-diagram-and-code-references", "Create a diagram for a scene, draw it, and point its nodes at real code", async (page) => {
    if (!tourId) throw new Error("The tours feature must be recorded first (it creates the tour).");
    await signIn(page, user);
    await page.goto(`${APP}/tours/${tourId}`);
    await page.getByRole("link", { name: /Choose the diagram of The upload arrives/ }).click();
    await page.getByText("This scene has no diagram yet.").waitFor();
    await beat(page, 1800);
    await typeInto(page.getByLabel("Draw a new diagram for this scene"), "Upload flow");
    await page.getByRole("button", { name: "Create diagram" }).click();
    await page.getByTestId("current-diagram").waitFor();
    await beat(page, 1800);
    await page.getByRole("link", { name: "Edit diagram" }).click();
    await page.getByRole("button", { name: "Add a node" }).waitFor();
    await beat(page, 1500);
    await page.getByRole("button", { name: "Add a node" }).click();
    await typeInto(page.getByLabel("Node name"), "Upload API");
    await page.getByRole("button", { name: "Add a node" }).click();
    await typeInto(page.getByLabel("Node name"), "Cleaner");
    await beat(page, 800);
    await page.getByLabel("Connect to").selectOption({ label: "Upload API" });
    await typeInto(page.getByLabel("Label (optional)"), "returns rows");
    await page.getByRole("button", { name: "Connect", exact: true }).click();
    await beat(page, 1800);
    const box = await page.locator(".react-flow__node").first().boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 140, box.y + box.height / 2 + 90, { steps: 20 });
    await page.mouse.up();
    await beat(page, 1500);
    await page.getByRole("list", { name: "Nodes in this diagram" }).getByRole("button", { name: /Upload API/ }).click();
    await page.getByRole("button", { name: "Add a code reference" }).click();
    await typeInto(page.getByLabel("Find a file"), "main");
    await page.locator(".picker__files").getByRole("button", { name: "app/main.py" }).click();
    await beat(page, 1500);
    await page.getByRole("button", { name: /app\.main\.upload/ }).click();
    await beat(page, 2500);
    await page.getByRole("button", { name: "Add this reference" }).click();
    await page.locator(".save-status", { hasText: "All changes saved" }).waitFor();
    await beat(page, 1800);
    await page.getByRole("button", { name: "Add a code reference" }).click();
    await page.locator(".picker__files").getByRole("button", { name: "app/main.py" }).click();
    await typeInto(page.getByLabel("First line"), "1");
    await typeInto(page.getByLabel("Last line"), "99");
    await beat(page, 2500);
  });

  // 6. Reuse a diagram in another scene, copy it, manage the library ---------------------------------
  await feature("06-diagram-library", "Reuse one diagram in several scenes, copy it for one scene, manage the library", async (page) => {
    if (!tourId) throw new Error("The tours feature must be recorded first (it creates the tour).");
    await signIn(page, user);
    await page.goto(`${APP}/tours/${tourId}`);
    await beat(page, 1800);
    await page.getByRole("link", { name: /Choose the diagram of The report/ }).click();
    await page.getByLabel("Use a diagram from your library").waitFor();
    await beat(page, 1500);
    await page.getByLabel("Use a diagram from your library").selectOption({ index: 1 });
    await page.getByRole("button", { name: "Use this diagram" }).click();
    await page.getByText(/Used in 2 scenes/).waitFor();
    await beat(page, 2500);
    await page.getByRole("button", { name: "Make a copy for this scene" }).click();
    await page.waitForFunction(() => document.querySelector("[data-testid=current-diagram]")?.innerText.includes("(The report)"));
    await beat(page, 2500);
    await page.goto(`${APP}/diagrams`);
    await page.waitForURL("**/diagrams");
    await beat(page, 2500);
    await page.getByRole("button", { name: /^Delete Upload flow$/ }).click();
    await beat(page, 3000);
  });

  // 6. Import a real public repository ------------------------------------------------------------
  await feature("07-record-a-scene", "Confirm a scene's diagram, record audio, then record with the camera and choose where the face appears", async (page) => {
    if (!tourId) throw new Error("The tours feature must be recorded first (it creates the tour).");
    await signIn(page, user);
    await page.goto(`${APP}/tours/${tourId}`);
    await beat(page, 1500);
    await page.getByRole("link", { name: /Choose the diagram of The upload arrives/ }).click();
    await page.getByRole("button", { name: /^Confirm the diagram/ }).waitFor();
    await beat(page, 1500);
    await page.getByRole("button", { name: /^Confirm the diagram/ }).click();
    await page.getByTestId("confirmed").waitFor();
    await beat(page, 1500);
    await page.getByRole("button", { name: "Turn on microphone", exact: true }).click();
    await page.getByRole("button", { name: "Start recording" }).waitFor();
    await beat(page, 1200);
    await page.getByRole("button", { name: "Start recording" }).click();
    await beat(page, 4000);
    await page.getByRole("button", { name: "Stop recording" }).click();
    await page.getByRole("button", { name: "Save this recording" }).waitFor();
    await beat(page, 1500);
    await page.getByRole("button", { name: "Save this recording" }).click();
    await page.getByTestId("existing-recording").waitFor();
    await beat(page, 2000);
    await page.getByLabel("Audio and camera").check();
    await page.getByLabel("Shape", { exact: true }).selectOption("rounded");
    await page.getByLabel("Position", { exact: true }).selectOption("top-right");
    await beat(page, 1200);
    await page.getByRole("button", { name: "Turn on microphone and camera" }).click();
    await page.getByRole("button", { name: "Start recording" }).waitFor();
    await beat(page, 2000);
    await page.getByRole("button", { name: "Start recording" }).click();
    await beat(page, 4000);
    await page.getByRole("button", { name: "Stop recording" }).click();
    await page.getByRole("button", { name: "Save this recording" }).waitFor();
    await beat(page, 1500);
    await page.getByRole("button", { name: "Save this recording" }).click();
    await page.getByText(/with your camera/).waitFor();
    await beat(page, 1500);
    await page.getByLabel("Position", { exact: true }).selectOption("bottom-left");
    await beat(page, 1500);
    await page.getByLabel("Shape", { exact: true }).selectOption("rectangle");
    await beat(page, 2500);
    // The transcript is written on its own after saving, and can be corrected line by line.
    await page.locator("[data-testid=transcript] textarea").first().waitFor({ timeout: 30000 });
    await page.getByTestId("transcript").scrollIntoViewIfNeeded();
    await beat(page, 2000);
    await typeInto(page.locator("[data-testid=transcript] textarea").first(), "The upload service accepts a CSV file.");
    await page.locator(".transcript__time").first().click();
    await beat(page, 2500);
  });

  await feature("08-highlights-and-player", "Point the narration at the diagram with highlights, then watch the tour in the player", async (page) => {
    if (!tourId) throw new Error("The tours feature must be recorded first (it creates the tour).");
    await signIn(page, user);
    await page.goto(`${APP}/tours/${tourId}`);
    await beat(page, 1200);
    await page.getByRole("link", { name: /Choose the diagram of The upload arrives/ }).click();
    await page.getByRole("heading", { name: "Highlights", exact: true }).waitFor();
    await page.getByRole("heading", { name: "Highlights", exact: true }).scrollIntoViewIfNeeded();
    await beat(page, 1500);
    await typeInto(page.getByLabel("At (minutes:seconds)"), "0");
    await page.getByLabel("Upload API", { exact: true }).check();
    await beat(page, 800);
    await page.getByRole("button", { name: "Add highlight" }).click();
    await beat(page, 1200);
    await typeInto(page.getByLabel("At (minutes:seconds)"), "2");
    await page.getByLabel("Cleaner", { exact: true }).check();
    await beat(page, 800);
    await page.getByRole("button", { name: "Add highlight" }).click();
    await beat(page, 2000);
    await page.goto(`${APP}/tours/${tourId}/preview?chapters=1`);
    await page.getByTestId("player").waitFor();
    await beat(page, 2000);
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await beat(page, 6500);
    await page.getByRole("button", { name: "Captions on" }).click();
    await beat(page, 1500);
    await page.locator(".player__scenes button").first().click();
    await beat(page, 2500);
  });

  await feature("09-code-inspector", "Open the real code behind a diagram node while the narration plays", async (page) => {
    if (!tourId) throw new Error("The tours feature must be recorded first (it creates the tour).");
    await signIn(page, user);
    await page.goto(`${APP}/tours/${tourId}/preview?chapters=1`);
    await page.getByTestId("player").waitFor();
    await beat(page, 2000);
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await beat(page, 1500);
    await page.locator(".player__code button").first().click();
    await page.getByTestId("inspector").waitFor();
    await page.getByText("def upload(path):").first().waitFor();
    await beat(page, 3000);
    await page.getByRole("button", { name: "Float" }).click();
    await beat(page, 1500);
    const bar = await page.locator(".inspector__bar").boundingBox();
    await page.mouse.move(bar.x + 40, bar.y + 12);
    await page.mouse.down();
    await page.mouse.move(bar.x - 220, bar.y - 120, { steps: 25 });
    await page.mouse.up();
    await beat(page, 2000);
    await page.getByRole("button", { name: "Maximize" }).click();
    await beat(page, 2500);
    await page.getByRole("button", { name: "Float" }).click();
    await beat(page, 1500);
    await page.keyboard.press("Escape");
    await beat(page, 1500);
    await page.locator(".diagram-preview .react-flow__node", { hasText: "Upload API" }).click();
    await beat(page, 2500);
  });

  await feature("10-pointer-and-pen", "Point at the diagram with the mouse, click, and draw while recording, then watch it replayed", async (page) => {
    if (!tourId) throw new Error("The tours feature must be recorded first (it creates the tour).");
    await signIn(page, user);
    await page.goto(`${APP}/tours/${tourId}`);
    await beat(page, 1200);
    await page.getByRole("link", { name: /Choose the diagram of The report/ }).click();
    // This scene may not have a diagram yet: pick one from the library.
    const choose = page.getByLabel("Use a diagram from your library");
    if (await choose.isVisible().catch(() => false)) {
      await choose.selectOption({ index: 1 });
      await page.getByRole("button", { name: "Use this diagram" }).click();
    }
    await page.getByRole("button", { name: /^Confirm the diagram/ }).waitFor();
    await page.getByRole("button", { name: /^Confirm the diagram/ }).click();
    await page.getByTestId("confirmed").waitFor();
    await page.getByRole("button", { name: "Turn on microphone", exact: true }).click();
    await page.getByRole("button", { name: "Start recording" }).waitFor();
    await page.getByTestId("capture").scrollIntoViewIfNeeded();
    await beat(page, 2000);
    await page.getByRole("button", { name: "Start recording" }).click();
    const box = await page.getByTestId("capture").boundingBox();
    const at = (fx, fy) => [box.x + box.width * fx, box.y + box.height * fy];
    await page.mouse.move(...at(0.15, 0.3), { steps: 10 });
    await page.mouse.move(...at(0.35, 0.5), { steps: 30 });
    await beat(page, 600);
    await page.mouse.down();
    await page.mouse.up();
    await page.mouse.move(...at(0.7, 0.5), { steps: 40 });
    await beat(page, 600);
    await page.mouse.down();
    await page.mouse.up();
    await page.getByLabel("Pen", { exact: true }).check();
    const penBox = await page.getByTestId("capture").boundingBox();
    const penAt = (fx, fy) => [penBox.x + penBox.width * fx, penBox.y + penBox.height * fy];
    await page.mouse.move(...penAt(0.2, 0.75));
    await page.mouse.down();
    await page.mouse.move(...penAt(0.8, 0.75), { steps: 40 });
    await page.mouse.up();
    await beat(page, 1500);
    await page.getByRole("button", { name: "Stop recording" }).click();
    await page.getByRole("button", { name: "Save this recording" }).waitFor();
    await beat(page, 1500);
    await page.getByRole("button", { name: "Save this recording" }).click();
    await page.getByTestId("existing-recording").waitFor({ timeout: 30000 });
    await beat(page, 1500);
    await page.getByRole("button", { name: "Play Recording" }).click();
    await beat(page, 6500);
  });

  await feature("11-publish-and-share", "Check a tour, publish a version, open the share link, and stop sharing", async (page) => {
    if (!tourId) throw new Error("The tours feature must be recorded first (it creates the tour).");
    await signIn(page, user);
    await page.goto(`${APP}/tours/${tourId}?panel=publish`);
    await page.getByTestId("publish").waitFor();
    await page.getByTestId("publish").scrollIntoViewIfNeeded();
    await beat(page, 3000);
    await page.getByRole("button", { name: /^Publish version/ }).click();
    await page.getByTestId("publish-live").waitFor();
    await beat(page, 2500);
    const link = await page.getByLabel("Share link").inputValue();
    await page.goto(link);
    await page.getByTestId("player").waitFor();
    await beat(page, 2000);
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await beat(page, 3000);
    await page.locator(".player__scenes button").first().click();
    await page.locator(".player__code button").first().click();
    await beat(page, 3500);
    await page.keyboard.press("Escape");
    await page.goto(`${APP}/tours/${tourId}?panel=publish`);
    await page.getByTestId("publish-live").waitFor();
    await page.getByTestId("publish").scrollIntoViewIfNeeded();
    await page.getByRole("button", { name: "Stop sharing" }).click();
    await beat(page, 1500);
    await page.getByRole("button", { name: "Make it private" }).click();
    await beat(page, 2000);
    await page.goto(link);
    await page.getByText("This tour isn't available").waitFor();
    await beat(page, 2500);
  });

  await feature("12-import-a-repository", "Import a public GitHub repository from the dashboard", async (page) => {
    await signIn(page, user);
    await typeInto(page.getByLabel("GitHub repository address"), "https://github.com/Utsav-Singh-35/Alemeno-Assignment");
    await page.getByRole("button", { name: "Import repository" }).click();
    const cancel = page.getByRole("button", { name: "Cancel import" });
    await cancel.waitFor({ timeout: 15000 });
    await cancel.waitFor({ state: "hidden", timeout: 240000 });
    await page.getByText(/Imported .*files/).first().waitFor({ timeout: 10000 });
    await beat(page, 2000);
    await page.getByRole("link", { name: /^Open / }).first().click();
    await page.waitForURL("**/repositories/*");
    await beat(page, 3000);
    await beat(page, 2500);
  });
  await feature("13-timeline-and-undo", "Trim, split and reorder scenes on the timeline, and undo", async (page) => {
    if (!tourId) throw new Error("The tours feature must be recorded first (it creates the tour).");
    await signIn(page, user);
    await page.goto(`${APP}/tours/${tourId}`);
    const timeline = page.getByTestId("timeline");
    await timeline.waitFor();
    await timeline.scrollIntoViewIfNeeded();
    await beat(page, 1800);
    const clip = page.locator("[data-testid^=clip-][data-empty=false]").first();
    if ((await clip.count()) === 0) throw new Error("The pointer feature must be recorded first (it records a scene).");
    await clip.click();
    await page.getByTestId("raw-time").waitFor();
    await beat(page, 1200);
    const key = (await clip.getAttribute("data-testid")).replace("clip-", "");
    const handle = await page.getByTestId(`handle-end-${key}`).boundingBox();
    await page.mouse.move(handle.x + 5, handle.y + handle.height / 2, { steps: 8 });
    await page.mouse.down();
    await page.mouse.move(handle.x - 60, handle.y + handle.height / 2, { steps: 25 });
    await page.mouse.up();
    await beat(page, 1800);
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await beat(page, 1500);
    await page.evaluate(() => {
      const media = document.querySelector(".timeline__monitor audio, .timeline__monitor video");
      media.currentTime = 1.5;
    });
    await beat(page, 1200);
    await page.getByRole("button", { name: "Split at playhead" }).click();
    await beat(page, 2200);
    await clip.focus();
    await page.keyboard.press("Alt+ArrowRight");
    await beat(page, 2200);
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await beat(page, 1200);
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await beat(page, 2500);
  });
  await feature("14-tour-builder-review", "Review what the AI Tour Builder proposed: see its steps, add one diagram, reject another", async (page) => {
    // The run is written the way the worker writes it. This video does not call a model.
    const job = must(await service.from("jobs").insert({ owner_id: user.id, type: "run_agent", status: "succeeded", input: { agent: "tour_builder" }, finished_at: new Date().toISOString() }).select("id").single(), "agent job");
    const agentRun = must(await service.from("agent_runs").insert({ owner_id: user.id, job_id: job.id, agent: "tour_builder", repository_id: repo.id, snapshot_id: snap.id, goal: "Explain how an upload is cleaned", model: "us.amazon.nova-pro-v1:0", limits: {}, status: "succeeded", stop_reason: "finished", step_count: 4, input_tokens: 21000, output_tokens: 1500, cost_estimate: 0.021, summary: "I proposed one diagram of the upload and the cleaner.", finished_at: new Date().toISOString() }).select("id").single(), "agent run");
    must(await service.from("agent_steps").insert([{ run_id: agentRun.id, owner_id: user.id, step_no: 1, kind: "tool", tool: "list_files", input: "{}", output: "app/main.py (python, 12 lines)", is_error: false }, { run_id: agentRun.id, owner_id: user.id, step_no: 2, kind: "tool", tool: "read_file_range", input: '{"path":"app/main.py","start_line":1,"end_line":12}', output: "app/main.py lines 1 to 12 of 12", is_error: false }]), "agent steps");
    const ref = (start, end) => ({ path: "app/main.py", start_line: start, end_line: end });
    const idea = (name, nodes) => ({ name, nodes, edges: nodes.slice(1).map((node, i) => ({ from: nodes[i].id, to: node.id, label: i === 0 ? "rows" : "result" })) });
    must(await service.from("agent_suggestions").insert([
      { run_id: agentRun.id, owner_id: user.id, target: "diagram", title: "Upload and clean", proposal: idea("Upload and clean", [{ id: "upload", label: "Upload", references: [ref(3, 5)] }, { id: "cleaner", label: "Cleaner", references: [ref(7, 9)] }, { id: "report", label: "Report", references: [ref(11, 11)] }]) },
      { run_id: agentRun.id, owner_id: user.id, target: "diagram", title: "Only the cleaner", proposal: idea("Only the cleaner", [{ id: "cleaner", label: "Cleaner", references: [ref(7, 9)] }, { id: "report", label: "Report", references: [ref(11, 11)] }]) },
    ]), "agent suggestions");
    await signIn(page, user);
    await page.goto(`${APP}/repositories/${repo.id}`);
    await page.getByTestId("agent-panel").scrollIntoViewIfNeeded();
    await typeInto(page.getByLabel("What should the tour explain?"), "Explain how an upload is cleaned");
    await beat(page, 2000);
    await page.getByRole("link", { name: /Explain how an upload becomes|Explain how an upload is cleaned/ }).first().click();
    await page.getByTestId("suggestion").first().waitFor();
    await beat(page, 2500);
    await page.getByText(/steps\. Every file it read/).click();
    await beat(page, 3000);
    await page.getByTestId("suggestion").first().scrollIntoViewIfNeeded();
    await page.getByTestId("suggestion").first().getByRole("button", { name: "Add to my diagrams" }).click();
    await page.getByTestId("suggestion").first().getByTestId("decision").waitFor();
    await beat(page, 2500);
    await page.getByTestId("suggestion").nth(1).getByRole("button", { name: "Reject" }).click();
    await page.getByTestId("suggestion").nth(1).getByTestId("decision").waitFor();
    await beat(page, 2500);
    await page.getByRole("link", { name: "Open the diagram to edit it" }).click();
    await page.getByText("Upload", { exact: true }).first().waitFor();
    await beat(page, 3000);
  });
  // 15. Pictures, text cards and templates -------------------------------------------------------------------
  let cardTourId = null;
  await feature("15-pictures-text-and-templates", "Make a title card and an end card: templates, your own text, a picture, and a length for each scene", async (page) => {
    const tour = must(await service.from("tours").insert({ owner_id: user.id, repository_id: repo.id, title: "Launch video" }).select("id").single(), "card tour");
    cardTourId = tour.id;
    const card = (key, title, seconds) => ({ key, title, notes: "", recording: null, diagram_id: null, highlights: [], duration_ms: seconds * 1000 });
    must(await service.from("tour_drafts").insert({ tour_id: tour.id, owner_id: user.id, snapshot_id: snap.id, content: { schema: 2, scenes: [card("scene-1", "Opening", 4), card("scene-2", "Closing", 4)] } }), "card draft");
    await signIn(page, user);
    await page.goto(`${APP}/tours/${tour.id}`);
    await page.getByTestId("studio-stage").waitFor();
    await beat(page, 2000);
    await page.getByLabel("Add a template").selectOption("title");
    await beat(page, 1800);
    await typeInto(page.getByRole("textbox", { name: "Text", exact: true }), "Upload service");
    await beat(page, 1500);
    await page.locator("[data-testid=studio-stage] .layer").nth(1).click();
    await typeInto(page.getByRole("textbox", { name: "Text", exact: true }), "Accepts a file, cleans it, reports the rows");
    await beat(page, 1800);
    await page.getByLabel("Add image").first().isVisible().catch(() => {});
    await page.getByLabel("Choose pictures to add").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: makePng(48, 48, [226, 106, 55]) });
    await page.locator("[data-testid=studio-stage] .layer[data-kind=image] img").waitFor({ timeout: 15000 });
    await beat(page, 1800);
    const picture = page.locator("[data-testid=studio-stage] .layer[data-kind=image]").first();
    const box = await picture.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 6 });
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 220, box.y + box.height / 2 - 120, { steps: 25 });
    await page.mouse.up();
    await beat(page, 1800);
    await page.getByLabel("Show from, in seconds").fill("1");
    await page.getByLabel("Show from, in seconds").press("Enter");
    await beat(page, 1800);
    await page.locator(".studio-left .scene-row").nth(1).locator(".scene-row__number").click();
    await beat(page, 1500);
    await page.getByLabel("Add a template").selectOption("end");
    await beat(page, 2200);
    await page.getByLabel("Scene length in seconds").fill("6");
    await page.getByLabel("Scene length in seconds").press("Enter");
    await beat(page, 2500);
  });
  await feature("16-cards-play-by-themselves", "A tour of cards plays from scene to scene on its own, with the picture appearing at its time", async (page) => {
    if (!cardTourId) throw new Error("The pictures feature must be recorded first (it creates the tour).");
    await signIn(page, user);
    await page.goto(`${APP}/tours/${cardTourId}/preview?chapters=1`);
    await page.getByTestId("player").waitFor();
    await beat(page, 1500);
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.getByText("Scene 2 of 2: Closing").waitFor({ timeout: 12000 });
    await beat(page, 4500);
  });

  // 17. The AI storyboard ---------------------------------------------------------------------------------------
  let storyTourId = null;
  let exportLink = null;
  await feature("17-ai-storyboard", "Ask for a video storyboard, read the plan scene by scene, and turn it into a tour", async (page) => {
    // The plan is written the way the worker writes it. This video does not call a model.
    const ref = (start, end) => ({ path: "app/main.py", start_line: start, end_line: end });
    const plan = {
      kind: "storyboard",
      title: "How an upload becomes a result",
      scenes: [
        { layout: "title", seconds: 3, lines: ["Upload service", "Send a file, get cleaned rows back"] },
        { layout: "statement", seconds: 5, lines: ["Cleaning is its own step", "The upload hands the rows to a cleaner", "Each step can be read and tested alone"] },
        { layout: "diagram", seconds: 7, lines: ["Every box points at real lines"], diagram: { name: "Upload and clean", nodes: [{ id: "upload", label: "Upload", references: [ref(3, 5)] }, { id: "cleaner", label: "Cleaner", references: [ref(7, 9)] }], edges: [{ from: "upload", to: "cleaner", label: "rows" }] } },
        { layout: "end", seconds: 4, lines: ["Upload service", "Send a file, get cleaned rows back"] },
      ],
    };
    const job = must(await service.from("jobs").insert({ owner_id: user.id, type: "run_agent", status: "succeeded", input: { agent: "tour_builder", mode: "storyboard" }, finished_at: new Date().toISOString() }).select("id").single(), "story job");
    const agentRun = must(await service.from("agent_runs").insert({ owner_id: user.id, job_id: job.id, agent: "tour_builder", repository_id: repo.id, snapshot_id: snap.id, goal: "A 20 second demo of the upload service for new developers", model: "us.amazon.nova-pro-v1:0", limits: {}, status: "succeeded", stop_reason: "finished", step_count: 5, input_tokens: 24000, output_tokens: 2000, cost_estimate: 0.026, summary: "I proposed a four scene storyboard.", finished_at: new Date().toISOString() }).select("id").single(), "story run");
    must(await service.from("agent_suggestions").insert({ run_id: agentRun.id, owner_id: user.id, target: "scene", title: plan.title, proposal: plan }), "story suggestion");
    await signIn(page, user);
    await page.goto(`${APP}/repositories/${repo.id}`);
    await page.getByTestId("storyboard-form").scrollIntoViewIfNeeded();
    await typeInto(page.getByLabel("What should the video say?"), "A 20 second demo of the upload service for new developers.");
    await beat(page, 2500);
    await page.getByRole("link", { name: /A 20 second demo of the upload service/ }).first().click();
    await page.getByTestId("suggestion").first().waitFor();
    await beat(page, 3500);
    await page.getByTestId("suggestion").first().scrollIntoViewIfNeeded();
    await beat(page, 2500);
    await page.getByTestId("suggestion").first().getByRole("button", { name: "Make this a tour" }).click();
    await page.getByTestId("suggestion").first().getByTestId("decision").waitFor({ timeout: 20000 });
    await beat(page, 1800);
    await page.getByRole("link", { name: "Open the tour" }).click();
    await page.getByTestId("studio-stage").waitFor();
    storyTourId = page.url().split("/tours/")[1].split(/[/?]/)[0];
    await beat(page, 2500);
    await page.goto(`${APP}/tours/${storyTourId}/preview?chapters=1`);
    await page.getByTestId("player").waitFor();
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.getByText("Scene 4 of 4: Upload service").waitFor({ timeout: 25000 });
    await beat(page, 3500);
  });
  await feature("18-publish-and-export-video", "Publish the tour, then turn it into an MP4 on your own computer", async (page) => {
    if (!storyTourId) throw new Error("The storyboard feature must be recorded first (it creates the tour).");
    await signIn(page, user);
    await page.goto(`${APP}/tours/${storyTourId}?panel=publish`);
    await page.getByRole("button", { name: "Publish version 1" }).click();
    await page.getByTestId("publish-live").waitFor();
    exportLink = await page.getByLabel("Share link").inputValue();
    await beat(page, 3000);
    await page.goto(exportLink);
    await page.getByTestId("player").waitFor();
    await beat(page, 3000);
  });
  if (exportLink && (!wanted.length || wanted.some((word) => "18-publish-and-export-video".includes(word)))) {
    console.log("Exporting the published tour to MP4 ...");
    const mp4 = resolve(SAMPLE_DIR, "18-exported-tour.mp4");
    const result = spawnSync(process.execPath, ["scripts/export-tour.mjs", exportLink, "--out", mp4, "--fps", "24"], { cwd: resolve(import.meta.dirname, ".."), encoding: "utf8", timeout: 600000 });
    if (result.status === 0) {
      made.push({ name: "18-exported-tour", title: "The published tour exported to a real MP4 by `npm run export-tour`", ok: true, extension: "mp4" });
      console.log("  saved: sample/18-exported-tour.mp4");
    } else failures.push(`export: ${(result.stderr || result.stdout || "").trim().split("\n").pop()}`);
  }  // 19. Recording on the stage ----------------------------------------------------------------------------------
  await feature("19-record-on-the-stage", "Record a scene on the stage: live preview in the middle, your voice on the timeline, save or throw away, then watch it in the preview", async (page) => {
    const tour = must(await service.from("tours").insert({ owner_id: user.id, repository_id: repo.id, title: "Record here" }).select("id").single(), "stage tour");
    const diagramRow = must(await service.from("diagrams").insert({ owner_id: user.id, repository_id: repo.id, snapshot_id: snap.id, name: "Upload and clean", content: { nodes: [{ key: "node-1", label: "Upload", x: 0, y: 0, references: [] }, { key: "node-2", label: "Cleaner", x: 260, y: 0, references: [] }], edges: [{ key: "edge-1", from: "node-1", to: "node-2", label: "rows" }] } }).select("id").single(), "stage diagram");
    must(await service.from("tour_drafts").insert({ tour_id: tour.id, owner_id: user.id, snapshot_id: snap.id, content: { schema: 2, scenes: [{ key: "scene-1", title: "The upload arrives", notes: "", recording: null, diagram_id: diagramRow.id, highlights: [] }] } }), "stage draft");
    await signIn(page, user);
    await page.goto(`${APP}/tours/${tour.id}`);
    await page.getByTestId("studio-stage").waitFor();
    await beat(page, 2000);
    await page.getByRole("button", { name: "Record this scene" }).click();
    const recorder = page.getByTestId("stage-recorder");
    await recorder.waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll("[data-testid=stage-recorder] button")].some((b) => b.textContent === "Start recording" && !b.disabled), null, { timeout: 20000 });
    await beat(page, 1500);
    await recorder.getByLabel("Camera", { exact: true }).check();
    await recorder.locator("video").waitFor();
    await recorder.locator("details.rec-look > summary").click();
    await recorder.getByLabel("Camera look preset").selectOption("brighter");
    await beat(page, 2000);
    await page.mouse.click(5, 5);
    await page.waitForFunction(() => [...document.querySelectorAll("[data-testid=stage-recorder] button")].some((b) => b.textContent === "Start recording" && !b.disabled), null, { timeout: 20000 });
    await recorder.getByRole("button", { name: "Start recording" }).click();
    await page.mouse.move(520, 330, { steps: 20 });
    await beat(page, 3000);
    await recorder.getByRole("button", { name: "Stop recording" }).click();
    await recorder.getByRole("button", { name: "Save this recording" }).waitFor({ timeout: 20000 });
    await beat(page, 2500);
    await recorder.getByRole("button", { name: "Save this recording" }).click();
    await recorder.waitFor({ state: "detached", timeout: 30000 });
    await page.getByTestId("monitor").waitFor();
    await beat(page, 3500);
  });} catch (error) {
  failures.push(`setup: ${String(error.message).split("\n")[0]}`);
} finally {
  await closeShared().catch((error) => failures.push(`closing the video: ${error.message}`));
  if (storedDir) rmSync(storedDir, { recursive: true, force: true });
  let removed = 0;
  for (const address of emails) {
    const found = await admin.listUsers({ search: { field: "email", value: address } });
    for (const found_user of found.data?.users ?? []) {
      if (found_user.email === address) {
        await admin.deleteUser({ userId: found_user.id });
        removed += 1;
      }
    }
  }
  const lines = ["# Sample videos", "", "Recorded against the local app by `npm run record-samples -w backend`. Real Chrome driven slowly; the red dot is the mouse.", "", ...made.map((item) => `- \`${item.name}.${item.extension ?? "webm"}\`: ${item.title}${item.ok ? "" : " (the recording stopped at a failure, see FAILED-*.png)"}`), ""];
  if (!single) writeFileSync(resolve(SAMPLE_DIR, "README.md"), lines.join("\n"));
  console.log(`\nRecorded ${made.length} features. Deleted ${removed} test users.`);
  if (failures.length) console.log(`Problems:\n- ${failures.join("\n- ")}`);
  process.exitCode = failures.length ? 1 : 0;
}
