import { randomBytes } from "node:crypto";
// Browser test of the video storyboard, LOCAL app only. No AI model is called: a finished storyboard run is
// put into the database the way the worker would leave it, then the page is used like a creator would:
// read the plan, accept it into a tour (diagrams, scenes, lengths), reject another, and start a new one.
// Run with the local stack up:  node test/storyboard-ui.local.js
import { existsSync, readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";

const state = JSON.parse(readFileSync(new URL("../../amplify.local.json", import.meta.url), "utf8")).local;
const url = state?.endpoint;
const APP = "http://localhost:3000";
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
  const email = `storyboard-${label}-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Story ${label}`, data: { emailVerified: true } });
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

const ref = (path, start, end, symbol) => ({ path, start_line: start, end_line: end, ...(symbol ? { symbol } : {}) });
const diagram = {
  name: "Upload to report",
  nodes: [
    { id: "upload", label: "Upload endpoint", references: [ref("app/main.py", 3, 5, "app.main.upload")] },
    { id: "cleaner", label: "Cleaner", references: [ref("app/main.py", 7, 9)] },
  ],
  edges: [{ from: "upload", to: "cleaner", label: "rows" }],
};
const storyboard = {
  kind: "storyboard",
  title: "How an upload becomes a report",
  scenes: [
    { layout: "title", seconds: 3, lines: ["Report maker", "Upload a file, get a report"] },
    { layout: "statement", seconds: 5, lines: ["Cleaning runs in the background", "The API answers at once", "The report appears when it is ready"], narration: "The upload returns at once, and the cleaning happens in the background." },
    { layout: "diagram", seconds: 8, lines: ["The upload hands rows to the cleaner"], diagram },
    { layout: "end", seconds: 4, lines: ["Report maker", "Upload a file, get a report"] },
  ],
};
const broken = { kind: "storyboard", title: "Broken plan", scenes: [{ layout: "title", seconds: 3, lines: ["Only one scene"] }] };

const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  const user = await makeUser("a");
  const stranger = await makeUser("b");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "story", github_name: `demo-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "9".repeat(40), status: "ready", file_count: 1, completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  must(await service.from("snapshot_files").insert([{ snapshot_id: snap.id, owner_id: user.id, path: "app/main.py", language: "python", support_level: "deep", size_bytes: 100, line_count: 12 }]), "files");
  const job = must(await service.from("jobs").insert({ owner_id: user.id, type: "run_agent", status: "succeeded", input: { agent: "tour_builder", mode: "storyboard" }, finished_at: new Date().toISOString() }).select("id").single(), "job");
  const agentRun = must(await service.from("agent_runs").insert({ owner_id: user.id, job_id: job.id, agent: "tour_builder", repository_id: repo.id, snapshot_id: snap.id, goal: "A 20 second demo for judges", model: "us.amazon.nova-pro-v1:0", limits: {}, status: "succeeded", stop_reason: "finished", step_count: 4, input_tokens: 9000, output_tokens: 1500, cost_estimate: 0.012, summary: "I proposed a four scene storyboard.", finished_at: new Date().toISOString() }).select("id").single(), "run");
  const good = must(await service.from("agent_suggestions").insert({ run_id: agentRun.id, owner_id: user.id, target: "scene", title: storyboard.title, proposal: storyboard }).select("id").single(), "suggestion");
  const bad = must(await service.from("agent_suggestions").insert({ run_id: agentRun.id, owner_id: user.id, target: "scene", title: broken.title, proposal: broken }).select("id").single(), "broken suggestion");

  const context = await browser.newContext({ viewport: { width: 1280, height: 1200 } });
  await context.addInitScript(() => window.localStorage.setItem("snow.studio.monitor", "edit"));
  const page = await context.newPage();
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
  });
  await signIn(page, user);

  // The panel ------------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/repositories/${repo.id}`);
  const form = page.getByTestId("storyboard-form");
  await form.waitFor();
  check("The repository page offers a video storyboard form", /Video storyboard/.test(await page.getByTestId("agent-panel").innerText()));
  check("It says only facts from the description and the code are used", /only uses facts from your description and the code/.test(await page.getByTestId("agent-panel").innerText()));
  check("Asking is not possible with an empty brief", await form.getByRole("button", { name: "Ask for a storyboard" }).isDisabled());
  await form.getByLabel("What should the video say?").fill("A short demo");
  check("The brief counter counts to 800", /12 of 800/.test(await form.innerText()));
  await form.getByRole("button", { name: "Ask for a storyboard" }).click();
  await page.waitForURL("**/agent-runs/*");
  await page.getByText(/This run failed\./).waitFor({ timeout: 20000 });
  const started = must(await service.from("jobs").select("input").eq("owner_id", user.id).order("created_at", { ascending: false }).limit(1), "latest job")[0];
  check("Starting it sends the storyboard mode, with the brief as the goal", started.input.mode === "storyboard" && started.input.goal === "A short demo");

  // Reading the plan -----------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/agent-runs/${job.id}`);
  const first = page.getByTestId("suggestion").first();
  await first.waitFor();
  if (process.env.SHOTS_DIR) await first.screenshot({ path: `${process.env.SHOTS_DIR}/storyboard.png` });
  check("The run page shows the storyboard as scenes", (await first.getByTestId("storyboard-scene").count()) === 4);
  check("It says how many scenes and seconds, and that nothing is added until accepted", /4 scenes, 20 seconds/.test(await first.innerText()) && /Nothing is added to your account until you accept it/.test(await first.innerText()));
  check("A scene shows what the presenter is to say", /says\s+the upload returns at once/i.test(await first.innerText()));
  check("Each scene says its kind, its length and its words", /1\. Title/.test(await first.innerText()) && /8 s/.test(await first.innerText()) && /The API answers at once/.test(await first.innerText()));
  check("A diagram scene draws its diagram and lists the code lines it cites", (await first.locator('[data-layout="diagram"] .react-flow__node').count()) === 2 && /app\/main\.py 3-5/.test(await first.innerText()));
  check("A scene's words are drawn on a small stage, as the player will draw them", (await first.locator('[data-layout="title"] .layer').count()) >= 2 && /Report maker/.test(await first.locator('[data-layout="title"]').innerText()));
  check("A plan that fails the checks can't be accepted", await page.getByTestId("suggestion").nth(1).getByRole("button", { name: "Make this a tour" }).isDisabled());

  // Accepting it ------------------------------------------------------------------------------------------------------------
  await first.getByRole("button", { name: "Make this a tour" }).click();
  await first.getByTestId("decision").waitFor({ timeout: 20000 });
  check("The page says it was made into a tour, with a link", /Made into a tour\./.test(await first.getByTestId("decision").innerText()) && (await first.getByRole("link", { name: "Open the tour" }).count()) === 1);
  const tours = must(await service.from("tours").select("id,title,visibility,repository_id").eq("owner_id", user.id), "tours");
  check("One private tour was created with the storyboard's title", tours.length === 1 && tours[0].title === storyboard.title && tours[0].visibility === "private" && tours[0].repository_id === repo.id);
  const tourDraft = must(await service.from("tour_drafts").select("content,snapshot_id").eq("tour_id", tours[0].id).single(), "draft");
  const scenes = tourDraft.content.scenes;
  check("The tour has four scenes, each with its own length", scenes.length === 4 && scenes.map((scene) => scene.duration_ms).join() === "3000,5000,8000,4000");
  const diagrams = must(await service.from("diagrams").select("id,name,snapshot_id,content").eq("repository_id", repo.id), "diagrams");
  check("One diagram was added, pinned to the import the helper read", diagrams.length === 1 && diagrams[0].snapshot_id === snap.id && diagrams[0].name === "Upload to report" && diagrams[0].content.nodes.length === 2);
  check("The diagram scene points at it and the others at nothing", scenes[2].diagram_id === diagrams[0].id && [0, 1, 3].every((i) => scenes[i].diagram_id === null));
  check("The words became text layers, centered for the title", scenes[0].layers.filter((layer) => layer.kind === "text").length === 2 && scenes[0].layers.filter((layer) => layer.kind === "text").every((layer) => layer.align === "center") && scenes[0].layers.every((layer) => layer.kind === "text" || layer.kind === "shape") && scenes[1].layers.filter((layer) => layer.kind === "text").length >= 3);
  const marked = must(await service.from("agent_suggestions").select("status").eq("id", good.id).single(), "suggestion");
  check("The narration became the scene's script", scenes[1].notes === "The upload returns at once, and the cleaning happens in the background." && scenes[0].notes === "");
  check("The suggestion is marked accepted", marked.status === "accepted");

  // The result works as a tour -----------------------------------------------------------------------------------------
  await first.getByRole("link", { name: "Open the tour" }).click();
  await page.getByTestId("studio-stage").waitFor();
  check("The tour opens in the studio with its first card on the stage", (await page.locator("[data-testid=studio-stage] .layer").count()) >= 2 && /Report maker/.test(await page.getByTestId("studio-stage").innerText()));
  await page.goto(`${APP}/tours/${tours[0].id}/preview?chapters=1`);
  await page.getByTestId("player").waitFor();
  check("The preview starts on the title scene and says nothing about a missing diagram", (await page.getByTestId("scene-announce").innerText()) === "Scene 1 of 4: Report maker" && (await page.getByText("This diagram has no nodes yet.").count()) === 0);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByText("Scene 2 of 4: Cleaning runs in the background").waitFor({ timeout: 8000 });
  check("The tour plays on by itself from card to card", true);

  // Rejecting ----------------------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/agent-runs/${job.id}`);
  const second = page.getByTestId("suggestion").nth(1);
  await second.getByRole("button", { name: "Reject" }).click();
  await second.getByTestId("decision").waitFor();
  check("A rejected plan creates nothing", /Rejected\./.test(await second.getByTestId("decision").innerText()) && must(await service.from("tours").select("id").eq("owner_id", user.id), "tours").length === 1);
  check("The rejected plan is marked rejected in the database", must(await service.from("agent_suggestions").select("status").eq("id", bad.id).single(), "bad").status === "rejected");

  // Someone else ----------------------------------------------------------------------------------------------------------------
  const other = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await signIn(other, stranger);
  await other.goto(`${APP}/agent-runs/${job.id}`);
  await other.getByText(/That run wasn't found/).waitFor({ timeout: 15000 });
  check("Another account can't open the run or its storyboard", (await other.getByTestId("suggestion").count()) === 0);

  // Phone -------------------------------------------------------------------------------------------------------------------------
  const phone = await browser.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true });
  const mobile = await phone.newPage();
  await signIn(mobile, user);
  await mobile.goto(`${APP}/agent-runs/${job.id}`);
  await mobile.getByTestId("suggestion").first().waitFor();
  const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("On a phone the storyboard does not scroll sideways", overflow <= 1, `${overflow}px`);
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
