import { randomBytes } from "node:crypto";
// Browser test of the dashboard (the home), LOCAL app only. One person goes from nothing to a published tour and the
// page follows: the next step, the checklist, the tour to continue, and the tour cards change at each point.
// Run with the local stack up:  node test/home.local.js
import { existsSync, readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";

const state = JSON.parse(readFileSync(new URL("../../amplify.local.json", import.meta.url), "utf8")).local;
const url = state?.endpoint;
const APP = "http://localhost:3000";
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

function check(name, pass, detail = "") {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}
const must = (result, what) => {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  return result.data;
};
async function makeUser(label) {
  const email = `home-${label}-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Home ${label}`, data: { emailVerified: true } });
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
const sha = (n) => String(n).padStart(40, "0");
const scene = (key, title, recording = null) => ({ key, title, notes: "", recording, diagram_id: null, highlights: [] });

const browser = await chromium.launch({ executablePath: chromePath, headless: true, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
try {
  const user = await makeUser("a");
  const stranger = await makeUser("b");
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  await context.addInitScript(() => window.localStorage.setItem("codetrail.studio.monitor", "edit"));
  const page = await context.newPage();
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
  });
  await signIn(page, user);
  const next = page.locator(".home-next");
  const stepStates = async () => page.locator(".home-steps li").evaluateAll((items) => items.map((item) => item.getAttribute("data-state")));
  const dataClient = createClient(url, KEY);
  must(await dataClient.auth.signIn.email({ email: user.email, password: user.password }), "sign in data client");

  // 1. Nothing yet ---------------------------------------------------------------------------------------------------------
  await next.waitFor();
  check("A new account is greeted by name", /Welcome back, Home a\./.test(await page.locator(".acct-greeting").innerText()), await page.locator(".acct-greeting").innerText());
  check("The next step is to import a repository", (await next.getByRole("heading", { level: 2 }).innerText()) === "Import a repository");
  check("The checklist has four steps and the first is current", (await stepStates()).join() === "current,todo,todo,todo");
  check("There is nothing to continue and the tour list says so", (await page.getByTestId("continue").count()) === 0 && (await page.getByText("You haven't made a tour yet.").count()) === 1);
  check("The repository list keeps its honest empty state", (await page.getByText("You haven't imported a repository.").count()) === 1);
  check("Account details are on Profile, not on the dashboard", (await page.locator(".acct-facts").count()) === 0 && (await page.getByText("Member since").count()) === 0);
  await next.getByRole("link", { name: "Import a repository" }).click();
  check("The button takes you to the import form and focuses the address box", await page.evaluate(() => document.activeElement?.id === "import-url"));
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/home-1-empty.png`, fullPage: true });

  // 2. A load that fails ------------------------------------------------------------------------------------------------------
  let blocking = true;
  await page.route((target) => target.href.startsWith(url) && /\/tours(\?|$)/.test(target.pathname + target.search), (route) => (blocking ? route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "boom" }) }) : route.continue()));
  await page.reload();
  const alert = page.locator(".acct-notice[role=alert]");
  await alert.waitFor({ timeout: 15000 });
  check("When the data does not load, the page says so and offers Try again", /didn't load/.test(await alert.innerText()) && (await alert.getByRole("button", { name: "Try again" }).count()) === 1);
  blocking = false;
  await alert.getByRole("button", { name: "Try again" }).click();
  await next.waitFor({ timeout: 15000 });
  check("Try again brings the page back", (await next.count()) === 1);

  // 3. A ready repository -------------------------------------------------------------------------------------------------------
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "home", github_name: `demo-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: sha(7), status: "ready", file_count: 1, completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  must(await service.from("snapshot_files").insert([{ snapshot_id: snap.id, owner_id: user.id, path: "app/main.py", language: "python", support_level: "deep", size_bytes: 100, line_count: 12 }]), "files");
  await page.reload();
  await next.waitFor();
  check("With a ready repository the next step is to plan a video", (await next.getByRole("heading", { level: 2 }).innerText()) === "Plan a video from your code");
  check("The checklist moves on: import done, plan current", (await stepStates()).join() === "done,current,todo,todo");
  check("Planning links to Make a video with the repository chosen, and building by hand is offered too", (await next.getByRole("link", { name: "Plan a video" }).getAttribute("href")) === `/make?repository=${repo.id}` && (await next.getByRole("link", { name: "Build a tour by hand" }).getAttribute("href")) === "/tours");
  check("The repository row offers Make a video", (await page.locator(".acct-repos").getByRole("link", { name: "make a video" }).getAttribute("href")) === `/make?repository=${repo.id}`);
  await next.getByRole("link", { name: "Plan a video" }).click();
  await page.getByTestId("make-form").waitFor();
  check("That link opens Make a video on this repository", (await page.getByLabel("What is the video about?").inputValue()) === repo.id);

  // 4. A tour with three scenes and no recording ------------------------------------------------------------------------------
  const tourId = must(await dataClient.rpc("create_tour", { p_repository_id: repo.id, p_title: "Home test tour" }), "create tour");
  const save = async (scenes) => must(await dataClient.from("tour_drafts").update({ content: { schema: 2, scenes } }).eq("tour_id", tourId).select("revision").single(), "save draft");
  await save([scene("scene-1", "Upload"), scene("scene-2", "Clean"), scene("scene-3", "Report")]);
  await page.goto(`${APP}/dashboard`);
  await next.waitFor();
  check("With a tour and no recording the next step is to record", (await next.getByRole("heading", { level: 2 }).innerText()) === "Record your first scene");
  check("The checklist: import and plan done, record current", (await stepStates()).join() === "done,done,current,todo");
  const cont = page.getByTestId("continue");
  check("The tour to continue is shown with its progress", /Home test tour/.test(await cont.innerText()) && /3 scenes, none recorded/.test(await cont.innerText()) && /Not published/.test(await cont.innerText()));
  const cards = page.getByTestId("home-tour");
  check("The tour card shows its repository, progress and publishing", (await cards.count()) === 1 && (await cards.first().innerText()).includes(`home/demo-${run}`) && /Private\. Not published\./.test(await cards.first().innerText()));
  check("The record button goes straight to the first scene", (await next.getByRole("link", { name: "Record scene" }).getAttribute("href")) === `/tours/${tourId}?record=scene-1`);
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/home-2-record.png`, fullPage: true });

  // phone, with the next step showing
  await page.setViewportSize({ width: 360, height: 780 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("On a phone the dashboard does not scroll sideways", overflow <= 1, `${overflow}px`);
  const small = await page.evaluate(() => [...document.querySelectorAll(".home-next a.auth-button, .home-continue a.auth-button")].filter((el) => el.getBoundingClientRect().height < 44).length);
  check("On a phone the main buttons are at least 44 px tall", small === 0, `${small} too small`);
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/home-phone.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 1000 });

  await next.getByRole("link", { name: "Record scene" }).click();
  await page.getByTestId("stage-recorder").waitFor({ timeout: 20000 });
  check("Following it opens the studio with the recorder ready on scene 1", /Recording Upload/.test((await page.getByTestId("stage-recorder").getAttribute("aria-label")) ?? ""));

  // 5. One scene recorded, not published ---------------------------------------------------------------------------------------
  const recording = must(await service.from("recordings").insert({ owner_id: user.id, tour_id: tourId, scene_key: "scene-1", kind: "audio", mime: "audio/webm", status: "ready", size_bytes: 1000, duration_ms: 4000 }).select("id").single(), "recording");
  must(await service.from("transcripts").insert({ owner_id: user.id, recording_id: recording.id, engine: "local-test", words: [{ w: "Hi", s: 0, e: 100 }], segments: [{ start_ms: 0, end_ms: 100, text: "Hi there." }] }), "transcript");
  await save([scene("scene-1", "Upload", { id: recording.id, duration_ms: 4000, kind: "audio" }), scene("scene-2", "Clean"), scene("scene-3", "Report")]);
  await page.goto(`${APP}/dashboard`);
  await next.waitFor();
  check("With a recorded scene the next step is to publish", (await next.getByRole("heading", { level: 2 }).innerText()) === "Publish a link to watch" && /a recorded scene/.test(await next.innerText()));
  check("The checklist: three done, publish current", (await stepStates()).join() === "done,done,done,current");
  check("The tour card says 1 of 3 scenes recorded", /1 of 3 scenes recorded/.test(await cards.first().innerText()));
  await next.getByRole("link", { name: "Publish a link" }).click();
  await page.getByRole("tab", { name: /Publish/ }).waitFor({ timeout: 20000 });
  check("Publish a link opens the studio on the publish panel", (await page.getByRole("tab", { name: /Publish/ }).getAttribute("aria-selected")) === "true");

  // 6. Published -------------------------------------------------------------------------------------------------------------------------
  must(await dataClient.rpc("publish_tour", { p_tour_id: tourId, p_visibility: "unlisted" }), "publish");
  await page.goto(`${APP}/dashboard`);
  await page.getByTestId("continue").waitFor();
  check("When all four steps are done the next-step card goes away", (await next.count()) === 0);
  check("The tour to continue says Published, version 1", /Published, version 1/.test(await page.getByTestId("continue").innerText()));
  const publicLink = page.getByTestId("continue").getByRole("link", { name: "Open the public page" });
  check("It links to the public page", /^\/t\/[0-9a-f]{12}$/.test((await publicLink.getAttribute("href")) ?? ""));
  await publicLink.click();
  await page.getByTestId("player").waitFor({ timeout: 20000 });
  check("The public page plays the published tour signed in or out", (await page.getByTestId("scene-announce").innerText()).startsWith("Scene 1 of 3"));

  // 7. Someone else -------------------------------------------------------------------------------------------------------------------------
  const other = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await signIn(other, stranger);
  await other.locator(".home-next").waitFor();
  check("Another account sees none of these tours", (await other.getByTestId("home-tour").count()) === 0 && (await other.getByTestId("continue").count()) === 0);
  check("No script errors in the browser", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "));
} catch (error) {
  console.error(error);
  check("The test ran to the end", false, String(error.message ?? error).slice(0, 220));
} finally {
  await browser.close();
  for (const user of users) await admin.deleteUser({ userId: user.id }).catch(() => {});
}
const failed = results.filter((item) => !item.pass);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
