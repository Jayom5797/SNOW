import { randomBytes } from "node:crypto";
// Looks at the two progress screens in a real browser, LOCAL app only: an import that is running (dashboard) and a video plan
// that is being made (Make a video). Screenshots go to SHOTS_DIR (default: the temp folder), and the page is measured, not just
// looked at: the bar's colours, whether anything is wider than the window, and whether the guide card hides the controls.
// Run with the local stack up:  node test/progress-shots.local.js
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
const state = JSON.parse(readFileSync(new URL("../../amplify.local.json", import.meta.url), "utf8")).local;
const url = state?.endpoint;
const APP = "http://localhost:3000";
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url ?? "")) throw new Error("Refusing to run: the backend is not local.");
const chromePath = [process.env.CHROME_PATH, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe", "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((candidate) => candidate && existsSync(candidate));
if (!chromePath) throw new Error("Chrome was not found. Set CHROME_PATH to its executable.");
process.env.AWS_REGION ??= "us-east-1";
const SHOTS = process.env.SHOTS_DIR ?? join(tmpdir(), "snow-progress-shots");
mkdirSync(SHOTS, { recursive: true });
const admin = createServerAdmin({ baseUrl: `${url}/auth` });
const service = createClient(url, undefined, { awsCredentialsProvider: async () => ({ accessKeyId: "local", secretAccessKey: "local" }) });
const run = Date.now();
const results = [];
const check = (name, pass, detail = "") => {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};
const must = (result, what) => {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  return result.data;
};
const email = `shots-${run}@example.com`;
const password = `${randomBytes(12).toString("base64url")}Aa1`;
let userId = null;
const browser = await chromium.launch({ executablePath: chromePath, headless: true });
const consoleErrors = [];
try {
  const { data, error } = await admin.createUser({ email, password, name: "Shots", data: { emailVerified: true } });
  if (error) throw new Error(error.message);
  userId = (data.user ?? data).id;

  const context = await browser.newContext({ viewport: { width: 1024, height: 700 } });
  await context.addInitScript(() => window.localStorage.setItem("codetrail.onboarding", JSON.stringify({ status: "dismissed" })));
  const page = await context.newPage();
  page.on("console", (message) => { if (message.type() === "error" && !/Failed to load resource|favicon/.test(message.text())) consoleErrors.push(message.text()); });
  page.on("pageerror", (error) => consoleErrors.push(String(error)));
  await page.goto(`${APP}/signin`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard");
  // 1. A running import on the dashboard -----------------------------------------------------------------------------------------
  must(await service.from("jobs").insert({ owner_id: userId, type: "import_repo", status: "running", progress: 10, message: "Downloading the code", started_at: new Date().toISOString(), input: { url: "https://github.com/shots/ghostlight", owner: "shots", name: "ghostlight" } }).select("id").single(), "import job");
  await page.reload();
  const bar = page.locator("#import-progress");
  await bar.waitFor({ timeout: 20000 });
  await page.waitForTimeout(600);
  await page.locator(".import-panel").screenshot({ path: join(SHOTS, "import-running.png") });
  const importLook = await page.evaluate(() => {
    const el = document.querySelector("#import-progress");
    const panel = document.querySelector(".import-panel");
    const submit = document.querySelector(".import-form button[type=submit]");
    return {
      tag: el.tagName,
      role: el.getAttribute("role"),
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      barBox: el.getBoundingClientRect().width,
      panelBox: panel.getBoundingClientRect().width,
      submitDisabled: submit.disabled,
      submitColor: getComputedStyle(submit).color,
      submitBg: getComputedStyle(submit).backgroundColor,
      hasEmptyNote: /You haven't imported a repository/.test(document.body.innerText),
      barFill: getComputedStyle(el).accentColor,
    };
  });
  console.log("import look:", JSON.stringify(importLook));
  check("No sideways scroll on the dashboard", !importLook.overflowX);
  check("While the first import runs, the page does not claim nothing was imported", !importLook.hasEmptyNote && /first repository is being imported/.test(await page.locator("#import").innerText()));
  const track = await page.evaluate(() => { const el = document.querySelector("#import-progress"); const s = getComputedStyle(el); return { height: el.getBoundingClientRect().height, appearance: s.appearance, radius: s.borderRadius }; });
  check("The import bar is a thin ember bar, not the browser's default green one", track.appearance === "none" && track.height >= 6 && track.height <= 10, JSON.stringify(track));
  const mark = await page.evaluate(() => { const label = document.querySelector(".import-status label.orb-line"); const orb = label.querySelector(".orb").getBoundingClientRect(); const text = label.querySelector(":scope > span:last-child").getBoundingClientRect(); return { sameRow: Math.abs((orb.top + orb.height / 2) - (text.top + text.height / 2)) < 6, orbLeftOfText: orb.right <= text.left + 1 }; });
  check("The loading mark sits on the same line as its words", mark.sameRow && mark.orbLeftOfText, JSON.stringify(mark));
  const off = await page.evaluate(() => { const b = document.querySelector(".import-form button[type=submit]"); const s = getComputedStyle(b); return { disabled: b.disabled, opacity: s.opacity, bg: s.backgroundImage }; });
  check("The disabled Import button is flat, not a faded cream gradient", off.disabled && off.opacity === "1" && off.bg === "none", JSON.stringify(off));
  check("The import bar is a labelled progress bar", importLook.tag === "PROGRESS" || importLook.role === "progressbar");
  const repo = must(await service.from("repositories").insert({ owner_id: userId, github_owner: "shots", github_name: `demo-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: userId, commit_sha: "e".repeat(40), status: "ready", completed_at: new Date().toISOString(), file_count: 10 }).select("id").single(), "snapshot");  // 2. A video plan being made ---------------------------------------------------------------------------------------------------
  const job = must(await service.from("jobs").insert({ owner_id: userId, type: "run_agent", status: "running", message: "Reading the code", input: { agent: "tour_builder", mode: "storyboard", repository_id: repo.id } }).select("id").single(), "plan job");
  const agentRun = must(await service.from("agent_runs").insert({ owner_id: userId, job_id: job.id, agent: "tour_builder", repository_id: repo.id, snapshot_id: snap.id, goal: "A 10 second video that says what this project does and where to find it.", model: "us.amazon.nova-pro-v1:0", limits: {}, status: "running", step_count: 5 }).select("id").single(), "run");
  const tool = (n, name, input, isError = false) => ({ run_id: agentRun.id, owner_id: userId, step_no: n, kind: "tool", tool: name, input: JSON.stringify(input), output: "ok", is_error: isError });
  must(await service.from("agent_steps").insert([tool(1, "propose_storyboard", { scenes: [] }, true), tool(2, "read_file_range", { path: "src/game/app.ts", start_line: 1, end_line: 60 }), tool(3, "read_file_range", { path: "src/render/troopMeshes.ts", start_line: 1, end_line: 60 }), tool(4, "read_file_range", { path: "src/ui/main.ts", start_line: 1, end_line: 60 }, true)]), "steps");
  await page.goto(`${APP}/make/${job.id}`);
  await page.getByTestId("agent-progress").waitFor({ timeout: 20000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(SHOTS, "plan-running.png") });
  await page.getByTestId("agent-progress").evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(SHOTS, "plan-running-card.png") });
  const planLook = await page.evaluate(() => {
    const card = document.querySelector("[data-testid=agent-progress]");
    const cancel = card.querySelector("button");
    const cardBox = card.getBoundingClientRect();
    const cancelBox = cancel.getBoundingClientRect();
    const glow = card.parentElement.querySelector("[class*=working], [class*=fx], canvas:not(.orb canvas)");
    const items = [...card.querySelectorAll(".agent-progress__list li")].map((li) => ({ text: li.textContent, clipped: li.scrollWidth > li.clientWidth + 1 }));
    return { overflowX: document.documentElement.scrollWidth > window.innerWidth + 1, cardW: cardBox.width, cancelInside: cancelBox.bottom <= cardBox.bottom + 1 && cancelBox.right <= cardBox.right + 1, items, hasGlow: Boolean(glow) };
  });
  console.log("plan look:", JSON.stringify(planLook));
  check("No sideways scroll on the plan page", !planLook.overflowX);
  check("Cancel sits inside the card", planLook.cancelInside);
  check("A refused proposal is described as the checks sending it back", planLook.items.some((item) => /the checks sent it back/.test(item.text)) && !planLook.items.some((item) => /that did not work/.test(item.text)));
  check("No line of the activity list is cut off", planLook.items.every((item) => !item.clipped), JSON.stringify(planLook.items.filter((item) => item.clipped)));
  check("No script errors in the browser", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "));
  console.log(`Screenshots: ${SHOTS}`);
} catch (error) {
  console.error(error);
  check("The test ran to the end", false, String(error.message ?? error));
} finally {
  await browser.close();
  if (userId) await admin.deleteUser({ userId }).catch(() => {});
}
const failed = results.filter((result) => !result.pass);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed.`);
process.exit(failed.length ? 1 : 0);
