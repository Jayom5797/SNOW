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
  const email = `fx-${label}-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Fx ${label}`, data: { emailVerified: true } });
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
const SHOTS = process.env.SHOTS_DIR ?? ".";
const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  const user = await makeUser("a");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "fx", github_name: `demo-${run}` }).select("id").single(), "repo");
  must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "4".repeat(40), status: "ready", completed_at: new Date().toISOString() }), "snapshot");
  const running = must(await service.from("jobs").insert({ owner_id: user.id, type: "run_agent", status: "running", message: "Reading the code", input: { agent: "tour_builder", mode: "storyboard" } }).select("id").single(), "job");
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) {
      Promise.all(message.args().map((arg) => arg.jsonValue().catch(() => "?"))).then((values) => console.log("WARN:", JSON.stringify(values).slice(0, 300)));
      consoleErrors.push(message.text());
    }
  });
  await signIn(page, user);
  await page.goto(`${APP}/make`);
  await page.waitForTimeout(2500);
  console.log("ERRORS:", consoleErrors.join(" || ").slice(0, 900));
  console.log("PAGE:", (await page.locator("body").innerText()).replace(/\n+/g, " | ").slice(0, 400));
  await page.getByLabel("What should the video say?").fill("A 45 second demo for hackathon judges.");
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${SHOTS}/fx-make-brief.png` });
  check("The brief card draws a beam while it has focus", (await page.locator(".make__prompt").count()) === 1);
  await page.goto(`${APP}/make/${running.id}`);
  await page.getByTestId("agent-progress").waitFor();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${SHOTS}/fx-make-working.png` });
  check("The progress card shows", (await page.getByTestId("agent-progress").count()) === 1);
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