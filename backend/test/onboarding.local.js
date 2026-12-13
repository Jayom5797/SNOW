import { randomBytes } from "node:crypto";
// Browser test of the start tour for new people and of the anonymous counts, LOCAL app only.
// Run with the local stack up:  node test/onboarding.local.js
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
  const email = `tour-${label}-${run}@example.com`;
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

const guide = (page) => page.getByTestId("guide-card");
const stopOf = async (page) => (await guide(page).count()) === 0 ? null : await guide(page).getAttribute("data-step");
async function waitStop(page, id) {
  await page.waitForFunction((want) => document.querySelector('[data-testid="guide-card"]')?.getAttribute("data-step") === want, id, { timeout: 8000 }).catch(() => {});
  return stopOf(page);
}
const inView = (box, width, height) => box && box.x >= 0 && box.y >= 0 && box.x + box.width <= width + 0.5 && box.y + box.height <= height + 0.5;

const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  const user = await makeUser("a");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "tour", github_name: `demo-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "4".repeat(40), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const tour = must(await service.from("tours").insert({ owner_id: user.id, repository_id: repo.id, title: "Walk tour" }).select("id").single(), "tour");
  const scene = { key: "scene-1", title: "First", notes: "", recording: null, diagram_id: null, highlights: [] };
  must(await service.from("tour_drafts").insert({ tour_id: tour.id, owner_id: user.id, snapshot_id: snap.id, content: { schema: 2, scenes: [scene] } }).select("id").single(), "draft");

  const before = await totals();
  check("The counts table can be read by the test as the service", before !== null);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const countRequests = [];
  page.on("request", (request) => {
    if (request.url().includes("/rpc/count_stuck")) countRequests.push(request);
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
  });

  // The offer ------------------------------------------------------------------------------------------------------------------------------
  await signIn(page, user);
  await page.getByTestId("tour-offer").waitFor({ timeout: 10000 });
  check("A new person sees the offer on the dashboard", (await page.getByTestId("tour-offer").count()) === 1);
  check("Nothing is circled before they say yes", (await guide(page).count()) === 0);
  await page.getByTestId("tour-offer-decline").click();
  check("No thanks takes the offer away", (await page.getByTestId("tour-offer").count()) === 0);
  await page.reload();
  await page.getByTestId("tour-start").waitFor({ timeout: 10000 });
  check("It does not come back after a reload", (await page.getByTestId("tour-offer").count()) === 0);
  check("The tour can still be started from the dashboard", (await page.getByTestId("tour-start").innerText()) === "Take the tour");

  // Walking ------------------------------------------------------------------------------------------------------------------------------
  await page.getByTestId("tour-start").click();
  check("Starting opens the first stop", (await waitStop(page, "next-step")) === "next-step");
  const ring = page.getByTestId("guide-ring");
  await ring.waitFor({ timeout: 5000 });
  const target = await page.locator(".home-next").boundingBox();
  const ringBox = await ring.boundingBox();
  check("The ring surrounds the control it talks about", ringBox.x <= target.x && ringBox.y <= target.y && ringBox.x + ringBox.width >= target.x + target.width && ringBox.y + ringBox.height >= target.y + target.height);
  check("The ring does not catch clicks", (await ring.evaluate((node) => getComputedStyle(node).pointerEvents)) === "none");
  const cardBox = await guide(page).boundingBox();
  const overlaps = cardBox.x < target.x + target.width && cardBox.x + cardBox.width > target.x && cardBox.y < target.y + target.height && cardBox.y + cardBox.height > target.y;
  check("The card sits beside the control, not over it, and inside the window", !overlaps && inView(cardBox, 1440, 900));
  check("It says which stop this is", /Stop 1 of 9/.test(await guide(page).innerText()));
  check("Back is off on the first stop", await guide(page).getByRole("button", { name: "Back" }).isDisabled());
  check("The page behind still works (the dashboard's own link can be reached)", (await page.getByRole("link", { name: "Make a video" }).first().isVisible()));

  await guide(page).getByTestId("guide-next").click();
  check("Next moves to the Make a video link", (await waitStop(page, "make-link")) === "make-link");
  await ring.waitFor({ timeout: 5000 });
  const linkBox = await page.locator('nav[aria-label="Account"] a[href="/make"]').boundingBox();
  const ring2 = await ring.boundingBox();
  check("The ring moved to that link", Math.abs(ring2.x + 5 - linkBox.x) < 3 && Math.abs(ring2.y + 5 - linkBox.y) < 3);
  check("Keyboard focus moved to the new stop's heading", (await page.evaluate(() => document.activeElement?.id)) === "guide-title");

  await guide(page).getByTestId("guide-next").click();
  check("The next stop belongs on another page, and says so", (await waitStop(page, "brief")) === "brief" && (await guide(page).getAttribute("data-mode")) === "wrong-page");
  check("There is no ring when the control is not here", (await ring.count()) === 0);
  await guide(page).getByTestId("guide-go").click();
  await page.waitForURL("**/make");
  await ring.waitFor({ timeout: 8000 });
  check("Following the link opens that page and circles the brief box", (await guide(page).getAttribute("data-mode")) === "ready" && (await stopOf(page)) === "brief");

  // The studio -----------------------------------------------------------------------------------------------------------------------------
  await guide(page).getByTestId("guide-next").click();
  check("The scene list stop belongs in the studio", (await waitStop(page, "scenes")) === "scenes" && (await guide(page).getAttribute("data-mode")) === "wrong-page");
  await guide(page).getByTestId("guide-go").click();
  await page.waitForURL("**/tours");
  await page.getByRole("link", { name: "Walk tour" }).first().click();
  await page.waitForURL(`**/tours/${tour.id}`);
  await ring.waitFor({ timeout: 8000 });
  check("In the studio the scene list is circled", (await guide(page).getAttribute("data-mode")) === "ready");
  const stops = ["stage", "voice", "chat", "timeline", "publish"];
  for (const id of stops) {
    await guide(page).getByTestId("guide-next").click();
    const got = await waitStop(page, id);
    await page.waitForTimeout(500);
    const mode = await guide(page).getAttribute("data-mode");
    const box = await guide(page).boundingBox();
    check(`Stop "${id}" is circled and its card is inside the window`, got === id && mode === "ready" && (await ring.count()) === 1 && inView(box, 1440, 900), `${got} ${mode}`);
  }
  check("The last stop says Finish", (await guide(page).getByTestId("guide-next").innerText()) === "Finish");

  // Leaving, resuming ----------------------------------------------------------------------------------------------------------------------
  await guide(page).getByRole("button", { name: "Back" }).click();
  await waitStop(page, "timeline");
  await page.reload();
  await ring.waitFor({ timeout: 8000 });
  check("A reload in the middle keeps the place", (await stopOf(page)) === "timeline");
  await page.keyboard.press("Escape");
  check("Escape leaves the tour", (await guide(page).count()) === 0 && (await ring.count()) === 0);
  await page.goto(`${APP}/dashboard`);
  await page.getByTestId("tour-start").waitFor({ timeout: 10000 });
  check("The button now offers to resume", (await page.getByTestId("tour-start").innerText()) === "Resume the tour");
  check("No request counted anything while the setting is off", countRequests.length === 0, `${countRequests.length}`);
  await page.getByTestId("tour-start").click();
  check("Resume goes back to the stop that was left", (await waitStop(page, "timeline")) === "timeline" && (await guide(page).getAttribute("data-mode")) === "wrong-page");
  await guide(page).getByTestId("guide-leave").click();
  check("Leave the tour closes it", (await guide(page).count()) === 0);

  // Anonymous counts -----------------------------------------------------------------------------------------------------------------------
  check("A visitor's call with a name that is not on the list adds nothing", await (async () => {
    const a = await countCall("tour_leave", "not-a-stop");
    const b = await countCall("anything", "chat");
    const c = await countCall("mood_hint", "happy");
    const after = await totals();
    return a.ok && b.ok && c.ok && JSON.stringify(after) === JSON.stringify(before);
  })());
  check("The table cannot be read or written through the Data API by a visitor", await (async () => {
    const read = await fetch(`${url}/rest/stuck_counts?select=*`, { headers: { apikey: KEY } });
    const write = await fetch(`${url}/rest/stuck_counts`, { method: "POST", headers: { apikey: KEY, "content-type": "application/json" }, body: JSON.stringify({ kind: "tour_leave", key: "chat", n: 5 }) });
    return !read.ok && !write.ok;
  })());
  await page.goto(`${APP}/settings`);
  const toggle = page.getByTestId("counts-setting").getByRole("checkbox");
  check("The counts setting is off by default", !(await toggle.isChecked()));
  await toggle.check();
  check("Turning it on is remembered on this device", (await page.evaluate(() => window.localStorage.getItem("codetrail.stuck"))) === "on");
  await page.goto(`${APP}/dashboard`);
  await page.getByTestId("tour-start").click();
  await waitStop(page, "timeline");
  await guide(page).getByTestId("guide-leave").click();
  await page.waitForTimeout(800);
  check("Leaving with the setting on sends one count", countRequests.length === 1, `${countRequests.length}`);
  if (countRequests.length === 1) {
    const request = countRequests[0];
    const headers = await request.allHeaders();
    check("It carries the name of the stop and nothing about the person", request.postData() === JSON.stringify({ p_kind: "tour_leave", p_key: "timeline" }));
    check("It has no sign-in token and no cookie", !("authorization" in headers) && !("cookie" in headers), Object.keys(headers).join(","));
  }
  const afterLeave = await totals();
  check("The database holds a total for that stop and day", (afterLeave?.["tour_leave:timeline"] ?? 0) === (before?.["tour_leave:timeline"] ?? 0) + 1);

  // Finishing ------------------------------------------------------------------------------------------------------------------------------
  await page.evaluate(() => window.localStorage.setItem("codetrail.onboarding", JSON.stringify({ status: "active", index: 8, offered: true })));
  await page.goto(`${APP}/tours/${tour.id}`);
  await page.getByTestId("guide-card").waitFor({ timeout: 10000 });
  check("A tour set to the last stop shows Finish", (await guide(page).getByTestId("guide-next").innerText()) === "Finish");
  await guide(page).getByTestId("guide-next").click();
  check("Finish closes the tour", (await guide(page).count()) === 0);
  await page.waitForTimeout(800);
  const afterFinish = await totals();
  check("Finishing adds one to the finished total", (afterFinish?.["tour_finish:all"] ?? 0) === (before?.["tour_finish:all"] ?? 0) + 1);
  await page.goto(`${APP}/help`);
  check("Help offers the tour again", (await page.getByTestId("tour-start").innerText()) === "Take the tour again");

  // Places it must not appear ----------------------------------------------------------------------------------------------------------------
  await page.evaluate(() => window.localStorage.setItem("codetrail.onboarding", JSON.stringify({ status: "active", index: 0, offered: true })));
  await page.goto(`${APP}/tours/${tour.id}/preview`);
  await page.waitForTimeout(800);
  check("It stays out of the owner's preview", (await guide(page).count()) === 0);
  await page.goto(`${APP}/t/aaaaaaaaaaaa`);
  await page.waitForTimeout(800);
  check("It stays out of a shared tour page", (await guide(page).count()) === 0);

  // A phone ---------------------------------------------------------------------------------------------------------------------------------
  const phone = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  const small = await phone.newPage();
  small.on("pageerror", (error) => consoleErrors.push(error.message));
  await signIn(small, user);
  await small.evaluate(() => window.localStorage.setItem("codetrail.onboarding", JSON.stringify({ status: "active", index: 0, offered: true })));
  await small.reload();
  await small.getByTestId("guide-card").waitFor({ timeout: 10000 });
  await small.waitForTimeout(500);
  const sheet = await small.getByTestId("guide-card").boundingBox();
  check("On a phone the card is a sheet along the bottom, inside the window", (await small.getByTestId("guide-card").getAttribute("data-placement")) === "sheet" && inView(sheet, 360, 740) && sheet.y > 300, JSON.stringify(sheet));
  const buttons = await small.getByTestId("guide-card").getByRole("button").evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().height));
  check("Every button on the card is at least 44 px tall", buttons.length >= 3 && buttons.every((height) => height >= 43.5), buttons.join(","));
  check("The page does not scroll sideways", await small.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await small.evaluate(() => window.localStorage.setItem("codetrail.onboarding", JSON.stringify({ status: "active", index: 3, offered: true })));
  await small.goto(`${APP}/tours/${tour.id}`);
  await small.getByTestId("guide-card").waitFor({ timeout: 10000 });
  await small.waitForTimeout(3600);
  check("A control that is closed on a phone is explained instead of circled", (await small.getByTestId("guide-card").getAttribute("data-mode")) === "hidden" && /closed/i.test(await small.getByTestId("guide-card").innerText()), `${await small.getByTestId("guide-card").getAttribute("data-mode")} ${await small.getByTestId("guide-card").getAttribute("data-step")} ${small.url()}`);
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
