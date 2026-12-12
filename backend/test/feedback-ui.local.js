import { randomBytes } from "node:crypto";
// Browser test of timestamped notes, LOCAL app only. A viewer with no account pins a note to a moment of a published
// tour; the author reads, resolves and deletes the notes in the studio, sees markers on the preview's seek bar, and a
// note that arrives while the studio is open shows up on its own. Run with the local stack up:  node test/feedback-ui.local.js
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
  const email = `notes-${label}-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Notes ${label}`, data: { emailVerified: true } });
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
const textLayer = (text) => ({ key: "layer-1", kind: "text", text, x: 1000, y: 4000, w: 6000, size: "large", style: "plain" });
const scene = (key, title, ms) => ({ key, title, notes: "", recording: null, diagram_id: null, highlights: [], duration_ms: ms, layers: [textLayer(title)] });
const setSeek = (page, value) =>
  page.locator("#player-seek").evaluate((element, next) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    setter.call(element, String(next));
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  }, value);

const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  const owner = await makeUser("a");
  const stranger = await makeUser("b");
  const repo = must(await service.from("repositories").insert({ owner_id: owner.id, github_owner: "notes", github_name: `demo-${run}` }).select("id").single(), "repo");
  must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: owner.id, commit_sha: "d".repeat(40), status: "ready", completed_at: new Date().toISOString() }), "snapshot");
  const dataClient = createClient(url, KEY);
  must(await dataClient.auth.signIn.email({ email: owner.email, password: owner.password }), "sign in data client");
  const tourId = must(await dataClient.rpc("create_tour", { p_repository_id: repo.id, p_title: "Notes tour" }), "create tour");
  const slug = must(await dataClient.from("tours").select("slug").eq("id", tourId).single(), "slug").slug;
  must(await dataClient.from("tour_drafts").update({ content: { schema: 2, scenes: [scene("scene-1", "The upload arrives", 6000), scene("scene-2", "The report is made", 8000)] } }).eq("tour_id", tourId).select("revision").single(), "draft");
  must(await dataClient.rpc("publish_tour", { p_tour_id: tourId, p_visibility: "unlisted" }), "publish");
  // The page updates its list first and saves right after, so read the database again for a few seconds until it agrees.
  const eventually = async (test) => {
    for (let i = 0; i < 20; i += 1) {
      if (test(await pins())) return true;
      await new Promise((done) => setTimeout(done, 250));
    }
    return false;
  };
  const pins = async () => must(await service.from("feedback_pins").select("*").eq("tour_id", tourId).order("created_at", { ascending: true }), "pins");

  // A viewer with no account -----------------------------------------------------------------------------------------------------
  const viewerContext = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  const viewer = await viewerContext.newPage();
  viewer.on("pageerror", (error) => consoleErrors.push(error.message));
  viewer.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
  });
  await viewer.goto(`${APP}/t/${slug}?chapters=1`);
  await viewer.getByTestId("player").waitFor({ timeout: 20000 });
  await viewer.locator("#player-seek").waitFor();
  const button = viewer.getByTestId("note-button");
  check("A viewer sees a button to leave a note at the current moment", /Leave a note at 0:00/.test(await button.innerText()));
  await setSeek(viewer, 3000);
  await viewer.waitForFunction(() => /Leave a note at 0:0[23]/.test(document.querySelector("[data-testid=note-button]")?.textContent ?? ""), null, { timeout: 5000 });
  const label = await button.innerText();
  await button.click();
  const form = viewer.getByTestId("note-form");
  await form.waitFor();
  check("The form names the moment and the scene", /Note for 0:0[23] in scene 1, The upload arrives/.test(await form.innerText()), (await form.locator("h3").innerText()).slice(0, 80));
  check("The text box has focus and Send is off while it is empty", (await viewer.evaluate(() => document.activeElement?.id)) === "note-body" && (await form.getByRole("button", { name: "Send the note" }).isDisabled()));
  check("The form warns that there is no account and no taking a note back", /no account and no way to take a note back/.test(await form.innerText()));
  await form.getByLabel("What is unclear or wrong here?").fill("I lost track of what the queue does here.");
  check("A counter counts to 500", /41 of 500/.test(await form.innerText()));
  await form.getByLabel("Your name (optional)").fill("Sam");
  await form.getByRole("button", { name: "Send the note" }).click();
  await viewer.getByTestId("note-sent").waitFor({ timeout: 15000 });
  check("Sending says it was sent", /Sent\. The author will see it/.test(await viewer.getByTestId("note-sent").innerText()));
  let rows = await pins();
  check("The note is stored for the tour's owner with scene, time, name and version", rows.length === 1 && rows[0].scene_key === "scene-1" && Math.abs(rows[0].at_ms - 3000) < 1500 && rows[0].author_name === "Sam" && rows[0].version === 1 && rows[0].body === "I lost track of what the queue does here." && rows[0].owner_id === owner.id, JSON.stringify(rows[0]));
  check("The viewer sees only the notes they sent on this visit", (await viewer.getByTestId("notes-sent").locator("li").count()) === 1 && /lost track/.test(await viewer.getByTestId("notes-sent").innerText()));
  if (process.env.SHOTS_DIR) await viewer.screenshot({ path: `${process.env.SHOTS_DIR}/note-form.png`, fullPage: true });
  await viewer.keyboard.press("Escape");
  await form.waitFor({ state: "detached" });
  check("Escape closes the form", (await viewer.getByTestId("note-form").count()) === 0);
  await viewer.getByRole("button", { name: "Next scene" }).click();
  await viewer.getByTestId("note-button").click();
  await viewer.getByTestId("note-form").waitFor();
  check("A note on the next scene is pinned to that scene", /in scene 2, The report is made/.test(await viewer.getByTestId("note-form").innerText()));
  await viewer.getByLabel("What is unclear or wrong here?").fill("Second scene: too fast.");
  await viewer.getByRole("button", { name: "Send the note" }).click();
  await viewer.getByTestId("note-sent").waitFor({ timeout: 15000 });
  rows = await pins();
  check("It is stored against scene 2 with no name", rows.length === 2 && rows[1].scene_key === "scene-2" && rows[1].author_name === null);
  check("The viewer's list now has both of their notes", (await viewer.getByTestId("notes-sent").locator("li").count()) === 2);

  // Limits show as plain sentences -----------------------------------------------------------------------------------------------------
  const burst = Array.from({ length: 10 }, (_, i) => ({ tour_id: tourId, owner_id: owner.id, version: 1, scene_key: "scene-2", at_ms: i, body: `burst ${i}`, author_name: null }));
  must(await service.from("feedback_pins").insert(burst), "burst");
  await viewer.getByLabel("What is unclear or wrong here?").fill("One more than the minute allows.");
  await viewer.getByRole("button", { name: "Send the note" }).click();
  await viewer.getByRole("alert").filter({ hasText: /Too many notes/ }).waitFor({ timeout: 15000 });
  check("Past the limit the form says to try again in a minute and keeps the text", (await viewer.getByLabel("What is unclear or wrong here?").inputValue()).startsWith("One more") && /Try again in a minute/.test(await viewer.getByRole("alert").innerText()));
  must(await service.from("feedback_pins").delete().eq("tour_id", tourId).like("body", "burst %"), "remove burst");

  // On a phone ------------------------------------------------------------------------------------------------------------------------------------
  const phoneContext = await browser.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true });
  const phone = await phoneContext.newPage();
  await phone.goto(`${APP}/t/${slug}?chapters=1`);
  await phone.getByTestId("note-button").click();
  await phone.getByTestId("note-form").waitFor();
  const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const small = await phone.evaluate(() => [...document.querySelectorAll("[data-testid=note-form] button, [data-testid=note-button]")].filter((el) => el.getBoundingClientRect().height < 44).length);
  check("On a phone the note form does not scroll sideways and its buttons are at least 44 px tall", overflow <= 1 && small === 0, `${overflow}px, ${small} small`);
  await phoneContext.close();

  // The author ----------------------------------------------------------------------------------------------------------------------------------------------
  const authorContext = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  await authorContext.addInitScript(() => window.localStorage.setItem("codetrail.studio.panel.dock", "open"));
  const author = await authorContext.newPage();
  author.on("pageerror", (error) => consoleErrors.push(error.message));
  await signIn(author, owner);
  await author.goto(`${APP}/tours/${tourId}`);
  await author.getByRole("tab", { name: /^Notes/ }).waitFor({ timeout: 20000 });
  check("The studio has a Notes tab that counts the open notes", (await author.getByRole("tab", { name: /^Notes/ }).innerText()) === "Notes (2)");
  await author.getByRole("tab", { name: /^Notes/ }).click();
  const panel = author.getByTestId("notes-panel");
  await panel.waitFor();
  check("The panel says how many are open", /2 open notes/.test(await panel.innerText()));
  const notes = author.getByTestId("note");
  check("Newest first, each with its scene, moment, text, name and version", (await notes.count()) === 2 && /Scene 2, The report is made at 0:00/.test(await notes.nth(0).innerText()) && /Scene 1, The upload arrives at 0:0[23]/.test(await notes.nth(1).innerText()) && /Sam, .*version 1/.test(await notes.nth(1).innerText()) && /A viewer/.test(await notes.nth(0).innerText()));
  if (process.env.SHOTS_DIR) await author.screenshot({ path: `${process.env.SHOTS_DIR}/notes-panel.png` });
  await notes.nth(0).getByRole("button", { name: "Mark resolved" }).click();
  await author.waitForFunction(() => document.querySelectorAll("[data-testid=note]").length === 1);
  check("Resolving a note takes it off the open list and updates the count", /1 open note\./.test(await panel.innerText()) && (await author.getByRole("tab", { name: /^Notes/ }).innerText()) === "Notes (1)");
  check("It is saved as resolved", await eventually((rows) => rows.filter((row) => row.resolved_at).length === 1));
  await panel.getByLabel("Show resolved notes").check();
  check("Show resolved notes brings it back, marked", (await notes.count()) === 2 && (await author.locator('[data-testid=note][data-resolved="true"]').count()) === 1);
  await author.locator('[data-testid=note][data-resolved="true"]').getByRole("button", { name: "Reopen" }).click();
  await author.waitForFunction(() => document.querySelectorAll('[data-testid=note][data-resolved="true"]').length === 0);
  check("Reopen makes it open again", await eventually((rows) => rows.every((row) => !row.resolved_at)));
  await notes.nth(0).getByRole("button", { name: "Delete", exact: true }).click();
  check("Delete asks first", (await notes.nth(0).getByRole("button", { name: "Delete this note" }).count()) === 1 && (await notes.nth(0).getByRole("button", { name: "Keep it" }).count()) === 1);
  await notes.nth(0).getByRole("button", { name: "Keep it" }).click();
  check("Keep it leaves the note alone", (await notes.count()) === 2 && (await pins()).length === 2);
  await notes.nth(0).getByRole("button", { name: "Delete", exact: true }).click();
  await notes.nth(0).getByRole("button", { name: "Delete this note" }).click();
  await author.waitForFunction(() => document.querySelectorAll("[data-testid=note]").length === 1);
  check("Confirming deletes it for good", await eventually((rows) => rows.length === 1));

  // A note that arrives while the studio is open -----------------------------------------------------------------------------------------------------
  must(await service.from("feedback_pins").insert({ tour_id: tourId, owner_id: owner.id, version: 1, scene_key: "scene-1", at_ms: 4500, body: "Arrived while you were looking.", author_name: "Kim" }), "late pin");
  await author.waitForFunction(() => document.querySelectorAll("[data-testid=note]").length === 2, null, { timeout: 25000 });
  check("A note sent while the studio is open appears without a reload", /Arrived while you were looking\./.test(await panel.innerText()) && (await author.getByRole("tab", { name: /^Notes/ }).innerText()) === "Notes (2)");

  // Markers on the preview ------------------------------------------------------------------------------------------------------------------------------------
  await author.goto(`${APP}/tours/${tourId}/preview?chapters=1`);
  await author.getByTestId("player").waitFor({ timeout: 20000 });
  await author.locator("#player-seek").waitFor();
  await author.getByTestId("pin-marker").first().waitFor({ timeout: 15000 });
  const markers = await author.getByTestId("pin-marker").evaluateAll((items) => items.map((item) => parseFloat(item.style.left)));
  check("The seek bar shows a marker for each open note of the scene, at its moment", markers.length === 2 && markers.some((left) => Math.abs(left - 50) < 5) && markers.some((left) => Math.abs(left - 75) < 5), markers.join(", "));
  check("The author's preview has no button for leaving a note", (await author.getByTestId("note-button").count()) === 0);
  await author.goto(`${APP}/tours/${tourId}/preview?chapters=1&scene=scene-2`);
  await author.getByTestId("scene-announce").waitFor();
  check("Open the scene from a note jumps to that scene in the preview", /Scene 2 of 2/.test(await author.getByTestId("scene-announce").innerText()));
  check("The viewer's page has no markers, so nobody sees other people's notes", (await viewer.getByTestId("pin-marker").count()) === 0);

  // Someone else -------------------------------------------------------------------------------------------------------------------------------------------------
  const other = await (await browser.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
  await signIn(other, stranger);
  const seen = await other.evaluate(async () => 0);
  const strangerClient = createClient(url, KEY);
  must(await strangerClient.auth.signIn.email({ email: stranger.email, password: stranger.password }), "stranger sign in");
  check("Another account reads none of these notes", must(await strangerClient.from("feedback_pins").select("id"), "stranger read").length === 0 && seen === 0);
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
