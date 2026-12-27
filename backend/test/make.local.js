// Browser test of "Make a video", LOCAL app only. No AI model is called: a finished storyboard run is put into the
// database the way the worker leaves it. The page is then used like a creator would: write the brief, read the plan,
// make it a tour, be sent to record a scene, come back and see progress, and find the share links.
// Run with the local stack up:  node test/make.local.js
import { existsSync, readFileSync } from "node:fs";
import { randomUUID, randomBytes } from "node:crypto";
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
  const email = `make-${label}-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Make ${label}`, data: { emailVerified: true } });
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
const storyboard = {
  kind: "storyboard",
  title: "How an upload becomes a report",
  scenes: [
    { layout: "title", seconds: 3, lines: ["Report maker", "Upload a file, get a report"], narration: "This is Report maker. Upload a file and get a report." },
    { layout: "statement", seconds: 5, lines: ["Cleaning runs in the background", "The API answers at once", "The report appears when it is ready"], narration: "The upload returns at once, and the cleaning happens in the background." },
    {
      layout: "diagram",
      seconds: 8,
      lines: ["The upload hands rows to the cleaner"],
      narration: "The upload endpoint hands the rows to the cleaner.",
      diagram: {
        name: "Upload to report",
        nodes: [
          { id: "upload", label: "Upload endpoint", references: [ref("app/main.py", 3, 5, "app.main.upload")] },
          { id: "cleaner", label: "Cleaner", references: [ref("app/main.py", 7, 9)] },
        ],
        edges: [{ from: "upload", to: "cleaner", label: "rows" }],
      },
    },
    { layout: "end", seconds: 4, lines: ["Report maker", "Upload a file, get a report"], narration: "That is Report maker." },
  ],
};

// The summary reads "Loading the scenes..." until the draft arrives, so wait for the sentence that is expected.
const summaryIs = async (page, text) => page.getByTestId("make-voice-summary").filter({ hasText: text }).waitFor({ timeout: 15000 }).then(() => true, () => false);

const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  const user = await makeUser("a");
  const stranger = await makeUser("b");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "make", github_name: `demo-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "8".repeat(40), status: "ready", file_count: 1, completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  must(await service.from("snapshot_files").insert([{ snapshot_id: snap.id, owner_id: user.id, path: "app/main.py", language: "python", support_level: "deep", size_bytes: 100, line_count: 12 }]), "files");

  // A finished run, as the worker leaves it. `suggest` false leaves a run with no plan (it finished with nothing).
  async function seedRun({ status = "succeeded", goal, withPlan = true, decision = null }) {
    const job = must(await service.from("jobs").insert({ owner_id: user.id, type: "run_agent", status, input: { agent: "tour_builder", mode: "storyboard" }, ...(status === "succeeded" ? { finished_at: new Date().toISOString() } : {}), ...(status === "failed" ? { error: "The model was not reachable." } : {}) }).select("id").single(), "job");
    const agentRun = must(await service.from("agent_runs").insert({ owner_id: user.id, job_id: job.id, agent: "tour_builder", repository_id: repo.id, snapshot_id: snap.id, goal, model: "us.amazon.nova-pro-v1:0", limits: {}, status: status === "failed" ? "failed" : "succeeded", stop_reason: "finished", step_count: 4, input_tokens: 9000, output_tokens: 1500, cost_estimate: 0.012, summary: "Done.", finished_at: new Date().toISOString() }).select("id").single(), "run");
    let suggestion = null;
    if (withPlan) {
      suggestion = must(await service.from("agent_suggestions").insert({ run_id: agentRun.id, owner_id: user.id, target: "scene", title: storyboard.title, proposal: storyboard, ...(decision ? { status: decision } : {}) }).select("id").single(), "suggestion");
    }
    return { job, agentRun, suggestion };
  }
  const main = await seedRun({ goal: "A 20 second demo for judges" });
  const failed = await seedRun({ status: "failed", goal: "A failing run", withPlan: false });
  const rejected = await seedRun({ goal: "A rejected run", decision: "rejected" });

  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  // The tests below follow the careful path (review the plan, voice by hand); the one-go flow is tested near the end.
  await context.addInitScript(() => { if (!window.localStorage.getItem("snow.make.auto")) window.localStorage.setItem("snow.make.auto", "off"); });
  const page = await context.newPage();
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
  });

  // Signed out ---------------------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/make`);
  await page.waitForURL("**/signin**", { timeout: 15000 }).catch(() => {});
  check("Signed out, the page sends you to sign in", /\/signin/.test(page.url()), page.url());
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(user.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/make");
  const form = page.getByTestId("make-form");
  await form.waitFor();
  check("After signing in, you land back on the page you asked for", /\/make$/.test(page.url()));
  await page.goto(`${APP}/dashboard`);
  await page.getByRole("link", { name: "Make a video" }).first().click();
  await form.waitFor();
  check("The account menu has a Make a video link that opens the page", /\/make$/.test(page.url()));
  check("The steps are listed, with the brief as the current one", (await page.locator(".make-steps li").count()) === 4 && (await page.locator('.make-steps li[data-state="current"]').innerText()).includes("Brief"));
  check("It names the repository that is ready to read", (await form.getByLabel("What is the video about?").innerText()).includes(`make/demo-${run}`));
  check("It says what the helper uses and that you review before anything is made", /only uses facts from your description and the code/.test(await form.innerText()) && /review the plan/.test(await form.innerText()));
  check("Starting is not possible with an empty brief", await form.getByRole("button", { name: "Start the plan" }).isDisabled());
  const startedBefore = must(await service.from("jobs").select("id").eq("owner_id", user.id).eq("type", "run_agent"), "jobs").length;
  const jobsBefore = must(await service.from("jobs").select("id").eq("owner_id", user.id).eq("type", "run_agent"), "jobs").length;
  await form.getByLabel("What should the video say?").fill("A short demo");
  check("The brief counter counts to 800", /12 of 800/.test(await form.innerText()));
  await form.getByRole("button", { name: "Start the plan" }).click();
  const startDialog = page.getByTestId("start-dialog");
  await startDialog.waitFor();
  check("Pressing the button opens a popup that says what is about to happen, and nothing has started yet", /Ready to make this video/.test(await startDialog.innerText()) && (await startDialog.innerText()).includes(`make/demo-${run}`) && /A short demo/.test(await startDialog.innerText()) && must(await service.from("jobs").select("id").eq("owner_id", user.id).eq("type", "run_agent"), "jobs before").length === startedBefore);
  await page.keyboard.press("Escape");
  check("Escape closes the popup and the form is as it was", (await page.getByTestId("start-dialog").count()) === 0 && (await form.getByLabel("What should the video say?").inputValue()) === "A short demo");
  await form.getByRole("button", { name: "Start the plan" }).click();
  await page.getByTestId("make-confirm").click();
  await page.waitForURL("**/make/*");
  await page.getByTestId("make-status").waitFor();
  const started = must(await service.from("jobs").select("input").eq("owner_id", user.id).order("created_at", { ascending: false }).limit(1), "latest job")[0];
  check("Starting sends a storyboard run with the brief as the goal", started.input.mode === "storyboard" && started.input.goal === "A short demo" && started.input.repository_id === repo.id);
  check("The next page shows the plan step as the one being worked on", ["current", "problem"].includes(await page.locator(".make-steps li", { hasText: "Plan" }).getAttribute("data-state")));

  // A run in progress shows a moving orb, what the helper is doing and a Cancel button -------------------------------------------------
  const running = must(await service.from("jobs").insert({ owner_id: user.id, type: "run_agent", status: "running", message: "Reading the code", input: { agent: "tour_builder", mode: "storyboard" } }).select("id").single(), "running job");
  await page.goto(`${APP}/make/${running.id}`);
  await page.getByTestId("agent-progress").waitFor();
  check("A running plan shows the orb, a heading, and how long it has been going", (await page.locator("[data-testid=agent-progress] canvas").count()) === 1 && /Getting started|Reading|Looking/.test(await page.locator(".agent-progress__heading").innerText()) && /\d:\d\d so far/.test(await page.getByTestId("agent-progress-meta").innerText()));
  check("The status sentence is still there for screen readers", /reading the code and planning the scenes/.test(await page.getByTestId("make-status").innerText()) && (await page.getByTestId("make-status").boundingBox().then((box) => !box || box.width <= 2)));
  check("A running plan can be cancelled from the progress card", (await page.getByTestId("agent-progress").getByRole("button", { name: "Cancel" }).count()) === 1);
  await page.getByTestId("agent-progress").getByRole("button", { name: "Cancel" }).click();
  await page.getByTestId("cancel-dialog").waitFor();
  check("Cancelling asks first", /Stop the helper/.test(await page.getByTestId("cancel-dialog").innerText()));
  await page.getByRole("button", { name: "Keep waiting" }).click();
  check("Keep waiting closes the popup and the run is still going", (await page.getByTestId("cancel-dialog").count()) === 0 && must(await service.from("jobs").select("status").eq("id", running.id).single(), "job").status === "running");
  await page.getByTestId("agent-progress").getByRole("button", { name: "Cancel" }).click();
  await page.getByTestId("cancel-confirm").click();
  await page.getByText("You cancelled this run.").first().waitFor({ timeout: 15000 });
  check("Cancelling stops the run and the orb goes away", (await page.getByTestId("agent-progress").count()) === 0 && must(await service.from("jobs").select("status").eq("id", running.id).single(), "job").status === "cancelled");

  // Runs that did not end in a plan ----------------------------------------------------------------------------------------------
  await page.goto(`${APP}/make/${failed.job.id}`);
  await page.getByTestId("make-status").waitFor();
  check("A failed run says so and offers to start again", /could not finish/.test(await page.getByTestId("make-status").innerText()) && (await page.getByRole("link", { name: "Start again" }).count()) === 1);
  check("The plan step is marked as needing attention", (await page.locator('.make-steps li[data-state="problem"]').count()) === 1);
  await page.getByRole("link", { name: "Start again" }).click();
  await form.waitFor();
  check("Start again returns to the brief with the repository chosen", /repository=/.test(page.url()) && (await form.getByLabel("What is the video about?").inputValue()) === repo.id);
  await page.goto(`${APP}/make/${rejected.job.id}`);
  await page.getByTestId("make-status").waitFor();
  check("A rejected plan says so and offers to start again", /You rejected that plan/.test(await page.getByTestId("make-status").innerText()) && (await page.getByRole("link", { name: "Start again" }).count()) === 1);
  await page.goto(`${APP}/make/${randomUUID()}`);
  await page.getByText(/That video wasn't found/).waitFor({ timeout: 15000 });
  check("A video that does not exist says so, with a link to start one", (await page.getByRole("link", { name: "Start a new one" }).count()) === 1);

  // Reading the plan, then making it a tour ---------------------------------------------------------------------------------------
  await page.goto(`${APP}/make/${main.job.id}`);
  const suggestion = page.getByTestId("suggestion");
  await suggestion.waitFor();
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/make-plan.png`, fullPage: true });
  check("The plan is shown as scenes, with the brief above it", (await suggestion.getByTestId("storyboard-scene").count()) === 4 && /Your brief: A 20 second demo for judges/.test(await page.getByTestId("make-brief").innerText()));
  check("The status says the plan is ready", /The plan is ready/.test(await page.getByTestId("make-status").innerText()));
  check("Each scene shows the words to say", /The upload endpoint hands the rows to the cleaner/.test(await suggestion.innerText()));
  check("There is no voice step before the plan is accepted", (await page.getByTestId("make-voice").count()) === 0 && (await page.getByTestId("make-share").count()) === 0);
  check("Before the plan is accepted the voice and share steps are not links, and Next says why", (await page.getByTestId("step-link-voice").count()) === 0 && (await page.getByTestId("step-link-share").count()) === 0 && /opens once the plan has become a tour/.test(await page.getByTestId("make-next-locked").innerText()));
  check("The trail names the page, and the brief step leads back to the brief", /Make a video/.test(await page.getByTestId("trail").innerText()) && (await page.getByTestId("step-link-brief").getAttribute("href")).startsWith("/make?repository="));
  await page.goto(`${APP}/make/${main.job.id}?step=share`);
  await page.getByTestId("make-plan").waitFor();
  check("An address for a step that cannot be opened yet shows the plan instead", (await page.getByTestId("make-share").count()) === 0 && (await page.getByTestId("make-plan").count()) === 1);
  await page.getByTestId("suggestion").waitFor();
  await page.getByRole("button", { name: "Reject" }).click();
  await page.getByTestId("reject-dialog").waitFor();
  await page.getByRole("button", { name: "Keep the plan" }).click();
  check("Rejecting asks first, and keeping the plan leaves it as it was", (await page.getByTestId("reject-dialog").count()) === 0 && must(await service.from("agent_suggestions").select("status").eq("run_id", main.agentRun.id).single(), "suggestion").status === "pending");
  await page.goto(`${APP}/make/${main.job.id}`);
  await suggestion.getByRole("button", { name: "Make this a tour" }).click();
  await page.getByTestId("make-voice").waitFor({ timeout: 20000 });
  const tours = must(await service.from("tours").select("id,title").eq("owner_id", user.id), "tours");
  check("Accepting made one tour and opened the voice step", tours.length === 1 && tours[0].title === storyboard.title && (await page.getByTestId("make-share").count()) === 0);
  const tourId = tours[0].id;
  check("The voice step lists the four scenes with their words", (await page.locator(".make-scenes li").count()) === 4 && /The upload returns at once/.test(await page.locator(".make-scenes").innerText()));
  check("It says no scene has your voice yet", (await summaryIs(page, "No scene has your voice yet.")));
  check("An unrecorded scene shows its card length", /Not recorded, 5 s card/.test(await page.locator(".make-scenes li").nth(1).innerText()));
  check("The current step is the voice", (await page.locator('.make-steps li[data-state="current"]').innerText()).includes("Voice"));
  check("Accepted plan is remembered in this browser", (await page.evaluate((id) => window.localStorage.getItem(`snow.make.tour.${id}`), main.job.id)) === tourId);

  check("With the tour made, every step is a link and the voice step is the one shown", (await page.getByTestId("step-link-plan").count()) === 1 && (await page.getByTestId("step-link-share").count()) === 1 && (await page.getByTestId("step-link-voice").getAttribute("aria-current")) === "step");
  await page.getByTestId("step-link-share").click();
  await page.getByTestId("make-share").waitFor();
  check("A step link opens that step, and Back goes to the one before", page.url().includes("step=share") && (await page.getByTestId("make-back").innerText()) === "Back: The voice");
  await page.getByTestId("make-back").click();
  await page.getByTestId("make-voice").waitFor();
  check("Back from the share step comes to the voice step", page.url().includes("step=voice"));
  await page.getByTestId("step-link-plan").click();
  await page.getByTestId("make-plan").waitFor();
  check("The plan can be looked at again after it was accepted, and says it became a tour", /became a tour/.test(await page.getByTestId("make-status").innerText()));
  await page.getByTestId("make-next").click();
  await page.getByTestId("make-voice").waitFor();
  // Recording a scene --------------------------------------------------------------------------------------------------------------
  const draft = must(await service.from("tour_drafts").select("content").eq("tour_id", tourId).single(), "draft");
  const scenes = draft.content.scenes;
  await page.getByRole("link", { name: "Record scene 1" }).first().click();
  await page.getByTestId("stage-recorder").waitFor({ timeout: 20000 });
  check("Record scene 1 opens the studio with the recorder on that scene", /\/tours\//.test(page.url()) && (await page.getByTestId("stage-recorder").getAttribute("aria-label")).startsWith("Recording "));
  check("The address no longer asks to record, so a reload does not open it again", !/record=/.test(page.url()), page.url());
  check("The recorder shows the script for the scene", (await page.locator("#rec-script").inputValue()).includes("This is Report maker"));
  await page.goto(`${APP}/make/${main.job.id}`);
  await page.getByTestId("make-voice").waitFor();
  await page.getByRole("link", { name: /^Record scene 3/ }).first().click();
  await page.getByTestId("stage-recorder").waitFor({ timeout: 20000 });
  check("The link on scene 3 opens the recorder on scene 3", (await page.locator("#rec-script").inputValue()).includes("The upload endpoint hands the rows to the cleaner"));

  // Progress and sharing -----------------------------------------------------------------------------------------------------------
  const withVoice = (count) => ({ ...draft.content, scenes: scenes.map((scene, index) => (index < count ? { ...scene, recording: { id: randomUUID(), kind: "audio", mime: "audio/webm", duration_ms: 4000 + index * 1000 } } : scene)) });
  must(await service.from("tour_drafts").update({ content: withVoice(2) }).eq("tour_id", tourId), "two recorded");
  await page.goto(`${APP}/make/${main.job.id}`);
  await page.getByTestId("make-voice").waitFor();
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/make-voice.png`, fullPage: true });
  check("Two recorded scenes read as two of four", (await summaryIs(page, "2 of 4 scenes have your voice.")));
  check("A recorded scene offers to record again and shows its length", (await page.locator(".make-scenes li").first().innerText()).includes("Recorded, 4 s") && (await page.locator(".make-scenes li").first().getByRole("link").innerText()) === "Record again");
  check("The main button goes to the first scene without a voice", (await page.getByRole("link", { name: "Record scene 3" }).count()) >= 1);
  must(await service.from("tour_drafts").update({ content: withVoice(4) }).eq("tour_id", tourId), "all recorded");
  await page.goto(`${APP}/make/${main.job.id}?step=voice`);
  await page.getByTestId("make-voice").waitFor();
  check("With every scene recorded the summary says so", (await summaryIs(page, "All 4 scenes have your voice.")));
  check("Nothing is left to record", (await page.getByRole("link", { name: /^Record scene \d/ }).count()) === 0);
  await page.getByTestId("make-next").click();
  await page.getByTestId("make-share").waitFor();
  check("Next goes to the share step, which is the current one now", (await page.locator('.make-steps li[data-state="current"]').innerText()).includes("Share") && page.url().includes("step=share"));
  const share = page.getByTestId("make-share");
  check("Preview, edit and publish links go to the tour", (await share.getByRole("link", { name: "Preview the tour" }).getAttribute("href")).startsWith(`/tours/${tourId}/preview?from=`) && (await share.getByRole("link", { name: "Edit it in the studio" }).getAttribute("href")).startsWith(`/tours/${tourId}?from=`) && (await share.getByRole("link", { name: "Publish a link" }).getAttribute("href")).startsWith(`/tours/${tourId}?panel=publish&from=`));
  check("It explains how to get a video file", /export-tour/.test(await share.innerText()));
  check("Export as MP4 opens the export window in the studio", (await share.getByTestId("make-export").getAttribute("href")).startsWith(`/tours/${tourId}?export=1&from=`) && /Export as MP4/.test(await share.getByTestId("make-export").innerText()));
  await share.getByRole("link", { name: "Publish a link" }).click();
  await page.getByRole("tab", { name: /Publish/ }).waitFor({ timeout: 20000 });
  check("Publish a link opens the studio on the publish panel", (await page.getByRole("tab", { name: /Publish/ }).getAttribute("aria-selected")) === "true");

  // A browser that forgot ------------------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/make/${main.job.id}`);
  await page.evaluate((id) => window.localStorage.removeItem(`snow.make.tour.${id}`), main.job.id);
  await page.goto(`${APP}/make/${main.job.id}?step=voice`);
  await page.getByTestId("make-voice").waitFor({ timeout: 20000 });
  check("With nothing remembered, the tour is found again from its title", (await summaryIs(page, "All 4 scenes have your voice.")));

  // An AI voice reads the scenes instead of the creator -----------------------------------------------------------------------------------
  const aiRun = await seedRun({ goal: "A demo read by an AI voice" });
  await page.goto(`${APP}/make/${aiRun.job.id}`);
  await page.getByRole("button", { name: "Make this a tour" }).click();
  await page.getByTestId("make-voice").waitFor({ timeout: 30000 });
  const choice = page.getByTestId("voice-choice");
  check("The voice step asks who reads the video, and starts on the creator's own voice", (await choice.getByRole("radio", { name: /My own voice/ }).isChecked()) && (await page.getByTestId("voice-choice-ai").count()) === 0);
  await choice.getByRole("radio", { name: /An AI voice/ }).check();
  await page.getByTestId("voice-choice-ai").waitFor();
  check("Choosing the AI voice offers the voices and says the video is labelled", (await choice.locator("select option").count()) === 7 && /made by AI/.test(await choice.innerText()));
  await choice.locator("select").selectOption("Ruth");
  await choice.getByRole("button", { name: "Make the voice for 4 scenes" }).click();
  await page.getByText(/Done\. Play the preview to hear it\./).waitFor({ timeout: 120000 });
  const aiTours = must(await service.from("tours").select("id").eq("owner_id", user.id).order("created_at", { ascending: false }).limit(1), "newest tour");
  const aiDraft = must(await service.from("tour_drafts").select("content").eq("tour_id", aiTours[0].id).single(), "ai draft").content;
  check("Every scene has a made voice labelled with the chosen name", aiDraft.scenes.length === 4 && aiDraft.scenes.every((scene) => scene.recording?.kind === "audio" && scene.voice?.name === "Ruth"));
  check("Each scene is read from its own script", aiDraft.scenes.every((scene) => scene.notes.length > 5));
  check("The list says which scenes are read by an AI voice", (await page.locator(".make-scenes__state", { hasText: "AI voice (Ruth)" }).count()) === 4);
  check("With every scene voiced the button says so", await choice.getByRole("button", { name: "Every scene has a voice" }).isDisabled());
  await page.goto(`${APP}/make/${aiRun.job.id}?step=voice`);
  await page.getByTestId("make-voice").waitFor();
  check("The choice is remembered", await page.getByTestId("voice-choice").getByRole("radio", { name: /An AI voice/ }).isChecked());
  await page.getByTestId("voice-choice").getByRole("radio", { name: /My own voice/ }).check();
  // Make the whole video for me: the plan becomes a tour and an AI voice reads it, with no step in between ---------------------------------------
  await page.evaluate(() => window.localStorage.setItem("snow.make.auto", "on"));
  await page.goto(`${APP}/make`);
  await page.getByTestId("make-form").waitFor();
  check("The brief page offers to make the whole video, on by default, and says it is labelled AI", (await page.getByTestId("make-auto").getByRole("checkbox").isChecked()) && /made by AI/.test(await page.getByTestId("make-auto").innerText()) && (await page.getByRole("button", { name: "Make my video" }).count()) === 1);
  await page.getByTestId("make-auto").getByRole("checkbox").uncheck();
  check("Turning it off goes back to the plan first, and is remembered", (await page.getByRole("button", { name: "Start the plan" }).count()) === 1);
  await page.reload();
  await page.getByTestId("make-form").waitFor();
  check("The choice survives a reload", (await page.getByRole("button", { name: "Start the plan" }).count()) === 1);
  const oneGo = await seedRun({ goal: "A demo made in one go" });
  await page.goto(`${APP}/make/${oneGo.job.id}?auto=1`);
  await page.getByTestId("make-ready").waitFor({ timeout: 150000 });
  await page.getByTestId("ready-dialog").waitFor({ timeout: 15000 });
  check("A popup says the video is ready and offers the next things to do", (await page.getByTestId("ready-dialog").getByRole("link", { name: "Watch it" }).count()) === 1 && (await page.getByTestId("ready-dialog").getByRole("link", { name: "Edit it" }).count()) === 1 && (await page.getByTestId("ready-dialog").getByRole("link", { name: "Publish a link" }).count()) === 1 && (await page.getByRole("button", { name: "Stay here" }).count()) === 1);
  await page.keyboard.press("Escape");
  check("Escape closes it", (await page.getByTestId("ready-dialog").count()) === 0);
  const goTours = must(await service.from("tours").select("id").eq("owner_id", user.id).order("created_at", { ascending: false }).limit(1), "newest tour");
  const goDraft = must(await service.from("tour_drafts").select("content").eq("tour_id", goTours[0].id).single(), "go draft").content;
  check("The plan was accepted without a click, and every scene has an AI voice", goDraft.scenes.length === 4 && goDraft.scenes.every((scene) => scene.voice?.source === "ai" && scene.recording?.kind === "audio"));
  check("The page says the video is ready and offers to watch it, edit it or publish it", /Your video is ready/.test(await page.getByTestId("make-ready").innerText()) && (await page.getByTestId("make-ready").getByRole("link", { name: "Watch it" }).count()) === 1 && (await page.getByTestId("make-ready").getByRole("link", { name: "Edit it" }).count()) === 1);
  check("The plan is marked accepted", must(await service.from("agent_suggestions").select("status").eq("run_id", oneGo.agentRun.id).single(), "suggestion").status === "accepted");
  const toursBefore = must(await service.from("tours").select("id").eq("owner_id", user.id), "tours").length;
  await page.reload();
  await page.getByTestId("make-ready").waitFor({ timeout: 30000 });
  await page.waitForTimeout(600);
  check("The ready popup does not come back every time in the same visit", (await page.getByTestId("ready-dialog").count()) === 0);
  check("Coming back does not make a second tour or new voices", must(await service.from("tours").select("id").eq("owner_id", user.id), "tours").length === toursBefore);
  await page.getByTestId("make-ready").getByRole("link", { name: "Watch it" }).click();
  await page.getByTestId("video-preview").waitFor({ timeout: 60000 });
  check("Watching it plays the video as one piece, labelled as AI", (await page.getByTestId("voice-label").count()) === 1 && /made by AI/.test(await page.getByTestId("voice-label").innerText()));
  await page.getByTestId("open-interactive").click();
  await page.getByTestId("player").waitFor({ timeout: 30000 });
  check("The interactive player offers to edit a part", (await page.getByTestId("player-edit").count()) === 1);
  // A helper that gave up says why ---------------------------------------------------------------------------------------------------------
  const gaveUp = await seedRun({ goal: "A brief the helper could not satisfy", withPlan: false });
  must(await service.from("agent_runs").update({ status: "stopped", stop_reason: "stuck", error: "The agent kept sending answers that failed the checks, so the run was stopped early." }).eq("id", gaveUp.agentRun.id), "stop the run");
  await page.goto(`${APP}/make/${gaveUp.job.id}`);
  await page.getByTestId("make-status").waitFor();
  const gaveUpText = await page.getByTestId("make-status").innerText();
  check("A run the helper gave up on says why, and does not claim it finished", /stopped before it had a plan/.test(gaveUpText) && /failed the checks/.test(gaveUpText) && !/finished without a plan/.test(gaveUpText), gaveUpText);
  // Rejecting, after asking ---------------------------------------------------------------------------------------------------------------
  const toReject = await seedRun({ goal: "A plan to reject" });
  await page.goto(`${APP}/make/${toReject.job.id}`);
  await page.getByTestId("suggestion").waitFor();
  await page.getByRole("button", { name: "Reject" }).click();
  await page.getByTestId("reject-confirm").click();
  await page.getByText("You rejected that plan.").first().waitFor({ timeout: 15000 });
  check("Confirming the rejection rejects the plan", must(await service.from("agent_suggestions").select("status").eq("run_id", toReject.agentRun.id).single(), "suggestion").status === "rejected");
  // Someone else ----------------------------------------------------------------------------------------------------------------------
  const other = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await signIn(other, stranger);
  await other.goto(`${APP}/make/${main.job.id}`);
  await other.getByText(/That video wasn't found/).waitFor({ timeout: 15000 });
  check("Another account can't open the video", (await other.getByTestId("make-voice").count()) === 0);
  await other.goto(`${APP}/make`);
  await other.getByText(/A video is made from a repository you have imported/).waitFor({ timeout: 15000 });
  check("An account with no imports is told to import one first", (await other.getByRole("link", { name: "Import a repository on the dashboard" }).count()) === 1);

  // Phone ---------------------------------------------------------------------------------------------------------------------------------
  const phone = await browser.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true });
  const mobile = await phone.newPage();
  await signIn(mobile, user);
  await mobile.goto(`${APP}/make/${main.job.id}?step=voice`);
  await mobile.getByTestId("make-voice").waitFor({ timeout: 20000 });
  const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("On a phone the voice step does not scroll sideways", overflow <= 1, `${overflow}px`);
  const small = await mobile.evaluate(() => [...document.querySelectorAll(".make-scenes a, .make__links a")].filter((el) => el.getBoundingClientRect().height < 44).length);
  check("On a phone every record and share button is at least 44 px tall", small === 0, `${small} too small`);
  await mobile.goto(`${APP}/make`);
  await mobile.getByTestId("make-form").waitFor();
  const formOverflow = await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("On a phone the brief form does not scroll sideways", formOverflow <= 1, `${formOverflow}px`);
  await phone.close();
  check("No script errors in the browser", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "));
} catch (error) {
  console.error(error);
  if (consoleErrors.length) console.error("Browser errors:", consoleErrors.slice(0, 3));
  check("The test ran to the end", false, String(error.message ?? error).slice(0, 200));
} finally {
  await browser.close();
  for (const user of users) await admin.deleteUser({ userId: user.id }).catch(() => {});
}
const failed = results.filter((item) => !item.pass);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
