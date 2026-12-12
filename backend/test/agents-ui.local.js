import { randomBytes } from "node:crypto";
// Browser test of the Tour Builder screens, LOCAL app only: the panel on a repository page, the run
// page (progress, cost, steps), and reviewing suggestions (accept, reject, cancel).
// Run with the local stack up (`aws amplifygen3 local run`):  node test/agents-ui.local.js
//
// No model is called. The runs the page shows are written straight into the database the way the
// worker writes them. Starting a run from the panel goes through the real API and the local worker,
// which says (correctly) that the Tour Builder runs in the deployed app. It deletes everything it made.
import { existsSync, readFileSync } from "node:fs";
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
  const email = `agentsui-${label}-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Agents UI ${label}`, data: { emailVerified: true } });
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
const proposal = {
  name: "Upload to report",
  nodes: [
    { id: "upload", label: "Upload endpoint", references: [ref("app/main.py", 3, 5, "app.main.upload")] },
    { id: "cleaner", label: "Cleaner", references: [ref("app/main.py", 7, 9)] },
    { id: "report", label: "Report", references: [ref("app/main.py", 11, 11)] },
  ],
  edges: [{ from: "upload", to: "cleaner", label: "rows" }, { from: "cleaner", to: "report" }],
};
const broken = { name: "Broken", nodes: [{ id: "a", label: "A", references: [ref("app/main.py", 9, 2)] }], edges: [] };

const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  const user = await makeUser("a");
  const stranger = await makeUser("b");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "agentsui", github_name: `demo-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "e".repeat(40), status: "ready", file_count: 1, completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  must(await service.from("snapshot_files").insert([{ snapshot_id: snap.id, owner_id: user.id, path: "app/main.py", language: "python", support_level: "deep", size_bytes: 100, line_count: 12 }]), "files");

  // A finished run with two suggestions and a few steps.
  const doneJob = must(await service.from("jobs").insert({ owner_id: user.id, type: "run_agent", status: "succeeded", input: { agent: "tour_builder" }, finished_at: new Date().toISOString() }).select("id").single(), "done job");
  const doneRun = must(await service.from("agent_runs").insert({ owner_id: user.id, job_id: doneJob.id, agent: "tour_builder", repository_id: repo.id, snapshot_id: snap.id, goal: "Explain how an upload becomes a report", model: "us.amazon.nova-pro-v1:0", limits: {}, status: "succeeded", stop_reason: "finished", step_count: 5, input_tokens: 25000, output_tokens: 1800, cost_estimate: 0.026, summary: "<thinking>x</thinking> I proposed one diagram.", finished_at: new Date().toISOString() }).select("id").single(), "done run");
  must(await service.from("agent_steps").insert([{ run_id: doneRun.id, owner_id: user.id, step_no: 1, kind: "model", output: "asked for list_files", is_error: false }, { run_id: doneRun.id, owner_id: user.id, step_no: 1, kind: "tool", tool: "list_files", input: "{}", output: "app/main.py (python, 12 lines)", is_error: false }, { run_id: doneRun.id, owner_id: user.id, step_no: 2, kind: "tool", tool: "read_file_range", input: '{"path":"nope.py"}', output: "The tool failed: no such file", is_error: true }]), "steps");
  const first = must(await service.from("agent_suggestions").insert({ run_id: doneRun.id, owner_id: user.id, target: "diagram", title: "Upload to report", proposal }).select("id").single(), "suggestion 1");
  const second = must(await service.from("agent_suggestions").insert({ run_id: doneRun.id, owner_id: user.id, target: "diagram", title: "Second idea", proposal: { ...proposal, name: "Second idea" } }).select("id").single(), "suggestion 2");
  const third = must(await service.from("agent_suggestions").insert({ run_id: doneRun.id, owner_id: user.id, target: "diagram", title: "Broken idea", proposal: broken }).select("id").single(), "suggestion 3");

  const context = await browser.newContext({ viewport: { width: 1280, height: 1100 } });
  const page = await context.newPage();
  const watch = (target) => {
    target.on("pageerror", (error) => consoleErrors.push(error.message));
    target.on("console", (message) => {
      if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
    });
  };
  watch(page);
  await signIn(page, user);

  // The panel on the repository page ------------------------------------------------------------------------------
  await page.goto(`${APP}/repositories/${repo.id}`);
  const panel = page.getByTestId("agent-panel");
  await panel.waitFor();
  check("The repository page has a Tour Builder panel that says it can only read and propose", /can only read and propose/.test(await panel.innerText()));
  check("Asking is not possible with an empty goal", await panel.getByRole("button", { name: "Ask the Tour Builder" }).isDisabled());
  await panel.locator(".agent-recent a").first().waitFor({ timeout: 15000 }).catch(() => {});
  check("Recent runs are listed with a link to each", (await panel.locator(".agent-recent a").count()) === 1);
  await panel.getByLabel("What should the tour explain?").fill("Explain the upload");
  check("The goal counter counts", /18 of 500/.test(await panel.innerText()));
  await panel.getByRole("button", { name: "Ask the Tour Builder" }).click();
  await page.waitForURL("**/agent-runs/*");
  await page.getByText(/This run failed\./).waitFor({ timeout: 20000 });
  check("Starting a run goes through the API and the local worker explains it runs in the deployed app", /deployed app/.test(await page.getByTestId("run-status").innerText()));

  // A finished run -----------------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/agent-runs/${doneJob.id}`);
  await page.getByTestId("goal").waitFor();
  check("The run page shows the goal", /Explain how an upload becomes a report/.test(await page.getByTestId("goal").innerText()));
  check("It says why the run ended", /finished/i.test(await page.getByTestId("run-status").innerText()));
  const cost = await page.getByTestId("run-cost").innerText();
  check("It shows steps, tokens and an estimated cost", /5 steps, 26,800 tokens, about \$0\.03/.test(cost) && /estimate/.test(cost), cost);
  check("It lists three suggestions, each saying nothing is added until accepted", (await page.getByTestId("suggestion").count()) === 3 && /Nothing is added to your diagrams until you accept it/.test(await page.getByTestId("suggestion").first().innerText()));
  check("A suggestion shows a picture of the proposed diagram", (await page.getByTestId("suggestion").first().locator(".react-flow__node").count()) === 3);
  check("It shows the code lines each node cites", /app\/main\.py, lines 3 to 5/.test(await page.getByTestId("suggestion").first().innerText()));
  check("A suggestion that cannot become a diagram can't be added", await page.getByTestId("suggestion").nth(2).getByRole("button", { name: "Add to my diagrams" }).isDisabled());
  await page.getByText(/steps\. Every file it read/).click();
  const stepText = await page.getByTestId("steps").innerText();
  check("The steps show what the agent read, and mark the one that failed", /list_files/.test(stepText) && /no such file/.test(stepText) && (await page.locator('.agent-steps li[data-error="true"]').count()) === 1);
  check("Its own summary is shown without the thinking tags", /I proposed one diagram/.test(await page.locator("body").innerText()) && !/<thinking>/.test(await page.locator("body").innerText()));

  // Accepting and rejecting -----------------------------------------------------------------------------------------------------
  await page.getByTestId("suggestion").first().getByRole("button", { name: "Add to my diagrams" }).click();
  await page.getByTestId("suggestion").first().getByTestId("decision").waitFor();
  const diagrams = must(await service.from("diagrams").select("id,name,snapshot_id,repository_id,content").eq("repository_id", repo.id), "diagrams");
  check("Accepting adds one diagram, pinned to the import the agent read", diagrams.length === 1 && diagrams[0].snapshot_id === snap.id && diagrams[0].name === "Upload to report");
  check("The diagram has keys, positions and the cited lines", diagrams[0].content.nodes.length === 3 && diagrams[0].content.nodes.every((n) => n.key && Number.isFinite(n.x) && n.references.length === 1) && diagrams[0].content.edges.length === 2);
  check("The suggestion is marked accepted", must(await service.from("agent_suggestions").select("status").eq("id", first.id).single(), "status").status === "accepted");
  check("The page says it was added and links to the editor", /Added to your diagrams/.test(await page.getByTestId("suggestion").first().innerText()) && (await page.getByTestId("suggestion").first().getByRole("link", { name: "Open the diagram to edit it" }).count()) === 1);
  await page.getByTestId("suggestion").nth(1).getByRole("button", { name: "Reject" }).click();
  await page.getByTestId("suggestion").nth(1).getByTestId("decision").waitFor();
  check("Rejecting changes the status only and adds no diagram", must(await service.from("agent_suggestions").select("status").eq("id", second.id).single(), "status").status === "rejected" && must(await service.from("diagrams").select("id").eq("repository_id", repo.id), "diagrams").length === 1);
  await page.reload();
  await page.getByTestId("suggestion").first().getByTestId("decision").waitFor();
  check("After a reload the decisions are still shown and cannot be made again", (await page.getByTestId("decision").count()) === 2 && (await page.getByRole("button", { name: "Add to my diagrams" }).count()) === 1);
  await page.getByTestId("suggestion").first().getByRole("link", { name: "See your diagrams" }).click().catch(() => {});
  await page.goto(`${APP}/diagrams/${diagrams[0].id}`);
  await page.getByText("Upload endpoint").first().waitFor({ timeout: 15000 });
  check("The added diagram opens in the diagram editor", true);
  void third;

  // A run that is still going (made now: only one run may be active at a time).
  const liveJob = must(await service.from("jobs").insert({ owner_id: user.id, type: "run_agent", status: "running", progress: 40, message: "Reading the code", input: { agent: "tour_builder" }, started_at: new Date().toISOString() }).select("id").single(), "live job");
  must(await service.from("agent_runs").insert({ owner_id: user.id, job_id: liveJob.id, agent: "tour_builder", repository_id: repo.id, snapshot_id: snap.id, goal: "Explain the cleaner", model: "us.amazon.nova-pro-v1:0", limits: {}, status: "running", step_count: 3 }), "live run");

  // A run that is still going, and cancelling it -------------------------------------------------------------------------------------
  await page.goto(`${APP}/agent-runs/${liveJob.id}`);
  await page.getByTestId("run-status").waitFor();
  check("A running run shows its progress and a cancel button", /Working: Reading the code\. 3 steps so far/.test(await page.getByTestId("run-status").innerText()) && (await page.getByRole("button", { name: "Cancel this run" }).count()) === 1);
  await page.getByRole("button", { name: "Cancel this run" }).click();
  await page.getByText("You cancelled this run.").waitFor({ timeout: 10000 });
  check("Cancelling sets the job to cancelled and the page says so", must(await service.from("jobs").select("status").eq("id", liveJob.id).single(), "job").status === "cancelled" && (await page.getByRole("button", { name: "Cancel this run" }).count()) === 0);

  // Somebody else's run --------------------------------------------------------------------------------------------------------------
  const other = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const otherPage = await other.newPage();
  watch(otherPage);
  await signIn(otherPage, stranger);
  await otherPage.goto(`${APP}/agent-runs/${doneJob.id}`);
  await otherPage.getByText("That run wasn't found.").waitFor();
  check("Another user cannot see the run", true);
  await otherPage.goto(`${APP}/agent-runs/not-a-run`);
  await otherPage.getByText("That run wasn't found.").waitFor();
  check("A made-up address answers the same way", true);
  await other.close();

  // A phone ---------------------------------------------------------------------------------------------------------------------------------
  const phone = await browser.newContext({ viewport: { width: 360, height: 740 } });
  const mobile = await phone.newPage();
  watch(mobile);
  await signIn(mobile, user);
  await mobile.goto(`${APP}/agent-runs/${doneJob.id}`);
  await mobile.getByTestId("suggestion").first().waitFor();
  check("No sideways scrolling of the run page on a 360px phone", (await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0);
  const small = await mobile.evaluate(() => [...document.querySelectorAll(".agent-run button, .agent-run a.auth-button")].filter((el) => el.offsetParent !== null && !el.closest(".react-flow")).map((el) => ({ name: el.textContent.trim().slice(0, 24), h: Math.round(el.getBoundingClientRect().height) })).filter((item) => item.h < 44));
  check("Buttons are at least 44px tall on a phone", small.length === 0, small.map((s) => `${s.name}:${s.h}`).join(", "));
  await mobile.goto(`${APP}/repositories/${repo.id}`);
  await mobile.getByTestId("agent-panel").waitFor();
  check("The repository page has no sideways scrolling on a phone either", (await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0);
  await phone.close();
  check("The browser console showed no errors", consoleErrors.length === 0, consoleErrors.slice(0, 2).join(" | "));
} catch (error) {
  check("Agent screens test completed", false, String(error.message).split("\n").slice(0, 3).join(" ").slice(0, 300));
} finally {
  await browser.close();
  let removed = 0;
  for (const user of users) {
    const done = await admin.deleteUser({ userId: user.id });
    if (!done.error) removed += 1;
  }
  const failed = results.filter((result) => !result.pass).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed. Deleted ${removed} test users.`);
  process.exitCode = failed ? 1 : 0;
}
