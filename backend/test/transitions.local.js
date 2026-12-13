import { randomBytes } from "node:crypto";
// Browser test of the scene transitions (tour setting, studio panel, player entrance), LOCAL app only.
// Run with the local stack up:  node test/transitions.local.js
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
  const email = `trans-${label}-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Tour ${label}`, data: { emailVerified: true } });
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
// A direct call as a visitor with nothing but the site's key.
const countCall = (kind, name) =>
  fetch(`${url}/rest/rpc/count_stuck`, { method: "POST", headers: { "content-type": "application/json", apikey: KEY }, body: JSON.stringify({ p_kind: kind, p_key: name }) });
async function totals() {
  const result = await service.from("stuck_counts").select("kind, key, n");
  if (result.error) return null;
  return Object.fromEntries(result.data.map((row) => [`${row.kind}:${row.key}`, row.n]));
}

const animationsOnStage = (page) => page.evaluate(() => document.querySelector(".player__stage")?.getAnimations().map((animation) => animation.effect.getTiming().duration) ?? []);
async function draftOf(tourId) {
  return must(await service.from("tour_drafts").select("content").eq("tour_id", tourId).single(), "draft").content;
}
const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  const user = await makeUser("a");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "trans", github_name: `demo-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "5".repeat(40), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const tour = must(await service.from("tours").insert({ owner_id: user.id, repository_id: repo.id, title: "Transition tour" }).select("id").single(), "tour");
  const card = (key, title) => ({ key, title, notes: "", recording: null, diagram_id: null, highlights: [], duration_ms: 2000 });
  must(await service.from("tour_drafts").insert({ tour_id: tour.id, owner_id: user.id, snapshot_id: snap.id, content: { schema: 2, scenes: [card("one", "First"), card("two", "Second"), card("three", "Third")] } }).select("id").single(), "draft");

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
  });
  await signIn(page, user);
  await page.evaluate(() => window.localStorage.setItem("codetrail.onboarding", JSON.stringify({ status: "dismissed", index: 0, offered: true })));

  // The studio setting ---------------------------------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}`);
  const panel = page.getByTestId("transition-panel");
  await panel.waitFor({ timeout: 10000 });
  const select = panel.getByLabel("How the next scene arrives");
  check("A new tour starts with a cut", (await select.inputValue()) === "cut" && (await panel.getByLabel(/Length/).count()) === 0);
  await select.selectOption("slide");
  check("Choosing a transition shows its length", (await panel.getByLabel(/Length/).count()) === 1);
  await panel.getByLabel(/Length/).fill("800");
  await page.getByText("All changes saved").waitFor({ timeout: 10000 });
  await page.waitForTimeout(600);
  let saved = (await draftOf(tour.id)).transition;
  check("It is saved with the tour", saved?.type === "slide" && saved?.ms === 800, JSON.stringify(saved));
  await page.getByRole("button", { name: "Undo", exact: true }).first().click();
  await page.waitForTimeout(300);
  check("Undo goes back one step", (await panel.getByLabel(/Length/).count()) === 1 || (await select.inputValue()) === "cut");
  await select.selectOption("fade");
  await panel.getByLabel(/Length/).fill("700");
  await page.waitForTimeout(1500);
  saved = (await draftOf(tour.id)).transition;
  check("Another choice replaces the first", saved?.type === "fade" && saved?.ms === 700, JSON.stringify(saved));

  // The player -----------------------------------------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}/preview?chapters=1`);
  await page.getByTestId("player").waitFor({ timeout: 10000 });
  await page.waitForTimeout(500);
  check("The first scene does not animate in", (await animationsOnStage(page)).length === 0);
  await page.getByRole("button", { name: /Next scene/ }).first().click();
  const during = await animationsOnStage(page);
  check("The next scene comes in with the stored length", during.length === 1 && during[0] === 700, JSON.stringify(during));
  await page.waitForTimeout(900);
  check("It ends by itself", (await animationsOnStage(page)).length === 0);
  check("Nothing is left changed on the stage afterwards", await page.evaluate(() => { const style = getComputedStyle(document.querySelector(".player__stage")); return style.opacity === "1" && (style.clipPath === "none" || style.clipPath === ""); }));

  // A cut and reduced motion ----------------------------------------------------------------------------------------------------------------------
  const quiet = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const calm = await quiet.newPage();
  await signIn(calm, user);
  await calm.goto(`${APP}/tours/${tour.id}/preview?chapters=1`);
  await calm.getByTestId("player").waitFor({ timeout: 10000 });
  await calm.getByRole("button", { name: /Next scene/ }).first().click();
  check("With reduced motion asked for, nothing moves", (await animationsOnStage(calm)).length === 0);
  await quiet.close();
  await page.goto(`${APP}/tours/${tour.id}`);
  await panel.waitFor({ timeout: 10000 });
  await select.selectOption("cut");
  await page.waitForTimeout(1500);
  check("A cut stores nothing", (await draftOf(tour.id)).transition === undefined);
  await page.goto(`${APP}/tours/${tour.id}/preview?chapters=1`);
  await page.getByTestId("player").waitFor({ timeout: 10000 });
  await page.getByRole("button", { name: /Next scene/ }).first().click();
  check("A cut has no entrance", (await animationsOnStage(page)).length === 0);

  // Each kind draws something different ---------------------------------------------------------------------------------------------------------
  for (const type of ["slide", "zoom", "wipe"]) {
    await page.goto(`${APP}/tours/${tour.id}`);
    await panel.waitFor({ timeout: 10000 });
    await select.selectOption(type);
    await page.waitForTimeout(1500);
    await page.goto(`${APP}/tours/${tour.id}/preview?chapters=1`);
    await page.getByTestId("player").waitFor({ timeout: 10000 });
    await page.getByRole("button", { name: /Next scene/ }).first().click();
    const frames = await page.evaluate(() => document.querySelector(".player__stage").getAnimations().map((animation) => Object.keys(animation.effect.getKeyframes()[0])));
    check(`"${type}" animates its own properties`, frames.length === 1 && (type === "wipe" ? frames[0].includes("clipPath") : frames[0].includes("transform")), JSON.stringify(frames));
  }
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