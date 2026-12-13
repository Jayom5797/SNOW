import { randomBytes } from "node:crypto";
// Browser test of the studio chat, LOCAL app only. No model is called: finished chat answers are put into the database the way the worker
// leaves them, then the panel is used like a creator would (read the answer, put it on a scene, add it as a scene, ask a new question).
// Run with the local stack up:  node test/chat.local.js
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
  const email = `chat-${label}-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Chat ${label}`, data: { emailVerified: true } });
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
  const stranger = await makeUser("b");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "chat", github_name: `demo-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "2".repeat(40), status: "ready", file_count: 1, completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  must(await service.from("snapshot_files").insert([{ snapshot_id: snap.id, owner_id: user.id, path: "app/main.py", language: "python", support_level: "deep", size_bytes: 100, line_count: 12 }]), "files");
  const tour = must(await service.from("tours").insert({ owner_id: user.id, repository_id: repo.id, title: "Chat tour" }).select("id").single(), "tour");
  const sceneOf = (key, title, notes) => ({ key, title, notes, recording: null, diagram_id: null, highlights: [] });
  const draft = must(await service.from("tour_drafts").insert({ tour_id: tour.id, owner_id: user.id, snapshot_id: snap.id, content: { schema: 2, scenes: [sceneOf("scene-1", "Upload", ""), sceneOf("scene-2", "Mine", "My own words.")] } }).select("id").single(), "draft");
  const draftContent = async () => must(await service.from("tour_drafts").select("content").eq("id", draft.id).single(), "draft").content;
  const ref = (path, start, end) => ({ path, start_line: start, end_line: end });
  async function seedAnswer(question, script) {
    const job = must(await service.from("jobs").insert({ owner_id: user.id, type: "run_agent", status: "succeeded", input: { agent: "tour_builder", mode: "chat", goal: question }, finished_at: new Date().toISOString() }).select("id").single(), "job");
    const agentRun = must(await service.from("agent_runs").insert({ owner_id: user.id, job_id: job.id, agent: "tour_builder", repository_id: repo.id, snapshot_id: snap.id, goal: question, model: "us.anthropic.claude-haiku-4-5-20251001-v1:0", limits: {}, status: "succeeded", stop_reason: "finished", step_count: 4, input_tokens: 5000, output_tokens: 700, cost_estimate: 0.005, summary: "Here is how an upload reaches the cleaner.", finished_at: new Date().toISOString() }).select("id").single(), "run");
    const proposal = { name: "Upload to cleaner", ...(script ? { script } : {}), nodes: [{ id: "upload", label: "Upload endpoint", references: [ref("app/main.py", 3, 5)] }, { id: "cleaner", label: "Cleaner", references: [ref("app/main.py", 7, 9)] }], edges: [{ from: "upload", to: "cleaner", label: "rows" }] };
    const suggestion = must(await service.from("agent_suggestions").insert({ run_id: agentRun.id, owner_id: user.id, target: "diagram", title: proposal.name, proposal }).select("id").single(), "suggestion");
    return { job, suggestion };
  }
  const SCRIPT = "The upload endpoint hands the rows to the cleaner, and the report is written when it is done.";
  const one = await seedAnswer("How does an upload get cleaned?", SCRIPT);
  const two = await seedAnswer("And the second upload?", SCRIPT);
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await context.addInitScript(({ tourId, first, second }) => {
    if (!window.localStorage.getItem(`codetrail.chat.${tourId}`)) {
      window.localStorage.setItem(`codetrail.chat.${tourId}`, JSON.stringify([{ id: "u1", role: "user", text: "How does an upload get cleaned?" }, { id: "b1", role: "bot", jobId: first }, { id: "u2", role: "user", text: "And the second upload?" }, { id: "b2", role: "bot", jobId: second }]));
    }
  }, { tourId: tour.id, first: one.job.id, second: two.job.id });
  const page = await context.newPage();
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
  });
  await signIn(page, user);
  await page.goto(`${APP}/tours/${tour.id}?scene=scene-1`);
  await page.getByTestId("studio-stage").waitFor();
  await page.getByRole("tab", { name: "Chat" }).click();
  const chat = page.getByTestId("chat");
  await chat.waitFor();

  // Reading the answers --------------------------------------------------------------------------------------------------------------------------
  check("The conversation is remembered on this device and shown", (await chat.getByTestId("chat-me").count()) === 2 && (await chat.getByTestId("chat-bot").count()) === 2);
  const first = chat.getByTestId("chat-answer").first();
  await first.waitFor({ timeout: 20000 });
  check("An answer shows the diagram with its boxes", (await first.locator(".react-flow__node").count()) === 2 && (await first.getAttribute("data-testid")) === "chat-answer");
  check("It shows the script to say over it", (await first.getByTestId("chat-script").innerText()).includes("hands the rows to the cleaner"));
  check("It says the boxes point at real lines", /each pointing at real lines/.test(await first.innerText()));
  await first.locator(".react-flow__node").first().waitFor({ state: "visible", timeout: 10000 });
  if (process.env.DEBUG_CHAT) console.log("SIZES", JSON.stringify(await page.evaluate(() => { const box = (sel) => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), getComputedStyle(el).position, getComputedStyle(el).visibility, getComputedStyle(el).opacity]; }; const node = document.querySelector(".chat__diagram .react-flow__node"); return { box: box(".chat__diagram"), preview: box(".chat__diagram .diagram-preview"), flow: box(".chat__diagram .react-flow"), viewport: document.querySelector(".chat__diagram .react-flow__viewport")?.style.transform, node: node ? [node.getBoundingClientRect().x, node.getBoundingClientRect().y, node.style.visibility, node.className] : null }; })));
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/chat-panel.png` });
  check("Nothing is changed in the tour until a button is pressed", (await draftContent()).scenes[0].diagram_id === null);

  // Putting it on the scene ---------------------------------------------------------------------------------------------------------------------------
  await first.getByRole("button", { name: "Use on this scene" }).click();
  await first.getByTestId("chat-done").waitFor({ timeout: 20000 });
  await page.locator(".save-status", { hasText: "All changes saved" }).first().waitFor({ timeout: 20000 });
  const after = await draftContent();
  check("The scene now shows the diagram and has the script as its notes", Boolean(after.scenes[0].diagram_id) && after.scenes[0].notes === SCRIPT && after.scenes[0].confirmed_revision == null);
  const row = must(await service.from("diagrams").select("name,snapshot_id,repository_id,content").eq("id", after.scenes[0].diagram_id).single(), "diagram");
  check("The diagram is in the library, pinned to the import the helper read", row.name === "Upload to cleaner" && row.snapshot_id === snap.id && row.repository_id === repo.id && row.content.nodes.length === 2);
  check("The answer is marked as accepted", must(await service.from("agent_suggestions").select("status").eq("id", one.suggestion.id).single(), "suggestion").status === "accepted");
  check("The answer says it was done, and does not offer the buttons again", (await first.getByRole("button", { name: "Use on this scene" }).count()) === 0);

  // A scene that already has notes keeps them ---------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}?scene=scene-2`);
  await page.getByTestId("studio-stage").waitFor();
  await page.getByRole("tab", { name: "Chat" }).click();
  const second = page.getByTestId("chat").getByTestId("chat-answer").nth(1);
  await second.waitFor({ timeout: 20000 });
  await second.getByRole("button", { name: "Use on this scene" }).click();
  await second.getByTestId("chat-done").waitFor({ timeout: 20000 });
  await page.locator(".save-status", { hasText: "All changes saved" }).first().waitFor({ timeout: 20000 });
  const kept = await draftContent();
  check("Notes the creator wrote are kept, and the answer says so", kept.scenes[1].notes === "My own words." && Boolean(kept.scenes[1].diagram_id) && /already had notes/.test(await second.getByTestId("chat-done").innerText()));

  // Asking a new question -------------------------------------------------------------------------------------------------------------------------------
  const input = page.getByLabel("Your question about the code");
  const ask = page.getByTestId("chat").getByRole("button", { name: "Ask" });
  check("An empty question cannot be sent", await ask.isDisabled());
  await input.fill("Where are the rows cleaned?");
  check("The counter and the button follow what is typed", /27 of 500/.test(await page.getByTestId("chat").innerText()) && !(await ask.isDisabled()));
  await ask.click();
  await page.getByTestId("chat").getByTestId("chat-me").nth(2).waitFor({ timeout: 20000 });
  const started = must(await service.from("jobs").select("input").eq("owner_id", user.id).order("created_at", { ascending: false }).limit(1), "latest job")[0];
  check("It sends a chat run with the question as the goal", started.input.mode === "chat" && started.input.goal === "Where are the rows cleaned?" && started.input.repository_id === repo.id);
  await page.getByText(/I couldn't answer that/).waitFor({ timeout: 40000 });
  check("When the helper can't run (no model here) the answer says so instead of hanging", true);
  check("The box is free again afterwards", await input.isEnabled());

  // Add as a new scene, and a stranger sees nothing ---------------------------------------------------------------------------------------------------
  await page.evaluate(({ tourId }) => window.localStorage.removeItem(`codetrail.chat.${tourId}`), { tourId: tour.id });
  await context.addInitScript(({ tourId, jobId }) => window.localStorage.setItem(`codetrail.chat.${tourId}`, JSON.stringify([{ id: "u9", role: "user", text: "q" }, { id: "b9", role: "bot", jobId }])), { tourId: tour.id, jobId: (await seedAnswer("A third question", SCRIPT)).job.id });
  await page.goto(`${APP}/tours/${tour.id}?scene=scene-1`);
  await page.getByTestId("studio-stage").waitFor();
  await page.getByRole("tab", { name: "Chat" }).click();
  const third = page.getByTestId("chat").getByTestId("chat-answer").first();
  await third.waitFor({ timeout: 20000 });
  await third.getByRole("button", { name: "Add as a new scene" }).click();
  await third.getByTestId("chat-done").waitFor({ timeout: 20000 });
  await page.locator(".save-status", { hasText: "All changes saved" }).first().waitFor({ timeout: 20000 });
  const added = await draftContent();
  check("Add as a new scene appends a scene with the diagram and the script", added.scenes.length === 3 && added.scenes[2].notes === SCRIPT && Boolean(added.scenes[2].diagram_id) && added.scenes[2].title === "Upload to cleaner");
  const other = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const otherPage = await other.newPage();
  await signIn(otherPage, stranger);
  await otherPage.goto(`${APP}/agent-runs/${one.job.id}`);
  await otherPage.waitForTimeout(2500);
  check("Another account can't read the answer", (await otherPage.getByTestId("suggestion").count()) === 0);
  await other.close();

  // A phone ------------------------------------------------------------------------------------------------------------------------------------------------
  const phone = await browser.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true });
  const mobile = await phone.newPage();
  await signIn(mobile, user);
  await mobile.goto(`${APP}/tours/${tour.id}`);
  await mobile.getByTestId("studio-stage").waitFor();
  check("On a phone the studio does not scroll sideways", (await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 1);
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