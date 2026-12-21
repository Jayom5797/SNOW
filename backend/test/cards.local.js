import { randomBytes } from "node:crypto";
// Browser test of text cards: scenes with no recording that have a length of their own. LOCAL app only.
// The length is set on the stage, a layer is timed with seconds boxes, the owner's preview and a
// signed-out visitor both play through the cards by themselves, and nothing needs a microphone.
// Run with the local stack up:  node test/cards.local.js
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
  const email = `cards-${label}-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Cards ${label}`, data: { emailVerified: true } });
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
const waitSaved = (page) => page.locator(".save-status", { hasText: "All changes saved" }).first().waitFor({ timeout: 20000 });

const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  const user = await makeUser("a");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "cards", github_name: `demo-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "d".repeat(40), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const tour = must(await service.from("tours").insert({ owner_id: user.id, repository_id: repo.id, title: "Card tour" }).select("id,slug").single(), "tour");
  const text = (key, words, extra = {}) => ({ key, kind: "text", text: words, size: "large", style: "plain", align: "center", x: 1000, y: 3500, w: 8000, ...extra });
  const card = (key, title, layers, extra = {}) => ({ key, title, notes: "", recording: null, diagram_id: null, highlights: [], layers, ...extra });
  const draft = must(
    await service.from("tour_drafts").insert({
      tour_id: tour.id,
      owner_id: user.id,
      snapshot_id: snap.id,
      content: { schema: 2, scenes: [card("scene-1", "Opening", [text("layer-1", "Opening words")], { duration_ms: 2000 }), card("scene-2", "Closing", [text("layer-1", "Closing words")], { duration_ms: 2000 }), card("scene-3", "Open ended", [text("layer-1", "Press next")])] },
    }).select("id").single(),
    "draft",
  );
  const sceneInDb = async (key) => must(await service.from("tour_drafts").select("content").eq("id", draft.id).single(), "draft").content.scenes.find((item) => item.key === key);

  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  await context.addInitScript(() => window.localStorage.setItem("snow.studio.monitor", "edit"));
  const page = await context.newPage();
  globalThis.__page = page;
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
  });
  await signIn(page, user);

  // Setting the length on the stage ---------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}`);
  const stage = page.getByTestId("studio-stage");
  await stage.waitFor();
  const length = page.getByLabel("Scene length in seconds");
  check("A scene with no recording shows its length box, already filled", (await length.inputValue()) === "2");
  await length.fill("3.5");
  await length.press("Enter");
  await waitSaved(page);
  check("The length is stored in milliseconds", (await sceneInDb("scene-1")).duration_ms === 3500);
  await length.fill("");
  await length.press("Enter");
  await waitSaved(page);
  check("Emptying the box removes the length", (await sceneInDb("scene-1")).duration_ms === undefined);
  await length.fill("2");
  await length.press("Enter");
  await waitSaved(page);
  check("A length can be set again", (await sceneInDb("scene-1")).duration_ms === 2000);
  await length.fill("9999");
  await length.press("Tab");
  await waitSaved(page);
  check("A length past five minutes is held at 300 seconds", (await sceneInDb("scene-1")).duration_ms === 300000);
  await length.fill("2");
  await length.press("Enter");
  await waitSaved(page);

  // Timing a layer with seconds boxes ---------------------------------------------------------------------------
  await stage.locator(".layer").first().click();
  await page.getByLabel("Show from, in seconds").fill("1");
  await page.getByLabel("Show from, in seconds").press("Enter");
  await waitSaved(page);
  await page.getByLabel("Show until, in seconds").fill("1.8");
  await page.getByLabel("Show until, in seconds").press("Enter");
  await waitSaved(page);
  const timed = (await sceneInDb("scene-1")).layers[0];
  check("From and until seconds are stored on the layer", timed.start_ms === 1000 && timed.end_ms === 1800, `${timed.start_ms} to ${timed.end_ms}`);
  check("The inspector says when it shows", /^from .+ to /.test(await page.getByTestId("layer-when").innerText()), await page.getByTestId("layer-when").innerText());
  check("The timeline's Media lane shows the layer on a scene with no recording", (await page.getByTestId("media-chip").count()) === 2, "one for each card that has a length");
  await page.getByRole("button", { name: "All scene" }).click();
  await waitSaved(page);
  await page.getByLabel("Show from, in seconds").fill("1");
  await page.getByLabel("Show from, in seconds").press("Enter");
  await waitSaved(page);

  // The owner's preview plays the cards by itself ----------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}/preview?chapters=1`);
  await page.getByTestId("player").waitFor();
  check("The preview starts on scene 1", (await page.getByTestId("scene-announce").innerText()) === "Scene 1 of 3: Opening");
  check("A text card says nothing about a missing diagram", (await page.getByText("This diagram has no nodes yet.").count()) === 0);
  check("A card with a length gives no 'no narration' note", (await page.getByText("This scene has no narration").count()) === 0);
  check("The layer is hidden before its start time", (await page.locator('[data-testid=layers] .layer').count()) === 0);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.locator('[data-testid=layers] .layer').first().waitFor({ timeout: 4000 });
  check("The layer appears once the clock reaches its start time", (await page.locator('[data-testid=layers]').innerText()).includes("Opening words"));
  await page.getByText("Scene 2 of 3: Closing").waitFor({ timeout: 8000 });
  check("When the card's length is over, the next scene starts by itself", true);
  await page.getByText("Scene 3 of 3: Open ended").waitFor({ timeout: 8000 });
  check("And the one after that", true);
  await sleep(2500);
  check("A card with no length stays until the viewer moves on", (await page.getByTestId("scene-announce").innerText()) === "Scene 3 of 3: Open ended");

  // Published, a visitor does the same ------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}?panel=publish`);
  await page.getByRole("button", { name: "Publish version 1" }).click();
  await page.getByTestId("publish-live").waitFor();
  const warnings = await page.locator("body").innerText();
  check("Cards with their own length get no 'no recording' warning", !/"Opening" has no recording/.test(warnings) && !/"Closing" has no recording/.test(warnings));
  const visitorContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const visit = await visitorContext.newPage();
  visit.on("pageerror", (error) => consoleErrors.push(error.message));
  await visit.goto(`${APP}/t/${tour.slug}?chapters=1`);
  await visit.getByTestId("player").waitFor({ timeout: 20000 });
  await visit.getByRole("button", { name: "Play", exact: true }).click();
  await visit.getByText("Scene 2 of 3: Closing").waitFor({ timeout: 10000 });
  check("A signed-out visitor sees the published cards advance by themselves", (await visit.getByTestId("layers").innerText()).includes("Closing words"));
  const published = must(await service.from("tour_versions").select("content").eq("tour_id", tour.id), "versions")[0].content.tour.scenes[0];
  check("The published version carries the scene's length", published.duration_ms === 2000);
  await visitorContext.close();

  // Phone ------------------------------------------------------------------------------------------------------------
  const phone = await browser.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true });
  const mobile = await phone.newPage();
  mobile.on("pageerror", (error) => consoleErrors.push(error.message));
  await signIn(mobile, user);
  await mobile.goto(`${APP}/tours/${tour.id}`);
  await mobile.getByLabel("Scene length in seconds").waitFor();
  const box = await mobile.getByLabel("Scene length in seconds").boundingBox();
  check("On a phone the length box is at least 44 px tall", box.height >= 43.5, `${box.height}px`);
  const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("On a phone the page does not scroll sideways", overflow <= 1, `${overflow}px`);
  await phone.close();

  check("No script errors in the browser", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "));
} catch (error) {
  console.error(error);
  check("The test ran to the end", false, String(error.message ?? error).slice(0, 200));
  if (globalThis.__page && process.env.SHOTS_DIR) {
    await globalThis.__page.screenshot({ path: `${process.env.SHOTS_DIR}/cards-failure.png`, fullPage: true }).catch(() => {});
    console.log("controls:", (await globalThis.__page.locator(".player__controls").innerText().catch(() => "none")).replace(/\n/g, " | "));
  }
} finally {
  await browser.close();
  for (const user of users) await admin.deleteUser({ userId: user.id }).catch(() => {});
}
function sleep(ms) {
  return new Promise((done) => setTimeout(done, ms));
}
const failed = results.filter((item) => !item.pass);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
