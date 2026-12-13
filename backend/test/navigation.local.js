import { randomBytes } from "node:crypto";
// Browser test of the moving between a diagram and the studio, the scene page and the preview, and back, LOCAL app only.
// Run with the local stack up:  node test/navigation.local.js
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
  const email = `nav-${label}-${run}@example.com`;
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

const enc = encodeURIComponent;
const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  const user = await makeUser("a");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "nav", github_name: `demo-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "8".repeat(40), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const content = { nodes: [{ key: "node-1", label: "Upload", x: 0, y: 0, references: [] }, { key: "node-2", label: "Clean", x: 260, y: 0, references: [] }], edges: [{ key: "edge-1", from: "node-1", to: "node-2", label: "" }] };
  const made = must(await service.from("diagrams").insert({ owner_id: user.id, repository_id: repo.id, snapshot_id: snap.id, name: "Upload flow", content }).select("id,revision").single(), "diagram");
  const lonely = must(await service.from("diagrams").insert({ owner_id: user.id, repository_id: repo.id, snapshot_id: snap.id, name: "Nobody uses me", content }).select("id").single(), "diagram");
  const tour = must(await service.from("tours").insert({ owner_id: user.id, repository_id: repo.id, title: "Nav tour" }).select("id").single(), "tour");
  const scene = (key, title, diagramId) => ({ key, title, notes: "", recording: null, diagram_id: diagramId, confirmed_revision: diagramId ? made.revision : null, highlights: [], duration_ms: 3000 });
  must(await service.from("tour_drafts").insert({ tour_id: tour.id, owner_id: user.id, snapshot_id: snap.id, content: { schema: 2, scenes: [scene("one", "Opening", made.id), scene("two", "Middle", null), scene("three", "Closing", made.id)] } }).select("id").single(), "draft");

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
  });
  await signIn(page, user);
  await page.evaluate(() => window.localStorage.setItem("codetrail.onboarding", JSON.stringify({ status: "dismissed", index: 0, offered: true })));
  const studioScene = (key) => `${APP}/tours/${tour.id}?scene=${key}`;

  // From the diagram to the scenes that use it ----------------------------------------------------------------------------------------------
  await page.goto(`${APP}/diagrams/${made.id}`);
  await page.getByTestId("used-in").waitFor({ timeout: 10000 });
  const links = page.getByTestId("used-in-link");
  check("The diagram page lists the scenes that use it, with the tour and scene named", (await links.count()) === 2 && /Nav tour, scene 1: Opening/.test(await links.nth(0).innerText()) && /scene 3: Closing/.test(await links.nth(1).innerText()), await links.allInnerTexts().then((list) => list.join(" | ")));
  check("There is a trail and, with no earlier page, a way back to the list", /Diagrams/.test(await page.getByTestId("trail").innerText()) && (await page.getByTestId("trail-back").innerText()) === "Back to your diagrams");
  await links.nth(1).click();
  await page.waitForURL(/\/tours\/.*scene=three/);
  check("A scene link opens the studio on that scene", page.url().includes(`/tours/${tour.id}`) && page.url().includes("scene=three"));
  await page.getByTestId("studio-return").waitFor({ timeout: 10000 });
  check("The studio says how to go back to the diagram", (await page.getByTestId("studio-return").innerText()) === "Back to the diagram");
  check("The scene that was chosen is the one selected", /Closing/.test(await page.locator(".studio__stage, [data-testid=studio-stage]").first().innerText().catch(() => "")) || (await page.locator('[aria-label="The selected scene"]').count()) === 1);
  await page.getByTestId("studio-return").click();
  await page.waitForURL(`**/diagrams/${made.id}`);
  check("Going back lands on the same diagram", (await page.locator("#diagram-name").inputValue()) === "Upload flow");

  // From the studio to the diagram and back to the same scene ------------------------------------------------------------------------------------
  await page.goto(studioScene("three"));
  const open = page.getByTestId("open-diagram-page");
  await open.waitFor({ timeout: 10000 });
  check("The diagram's name in the studio is a link to its page", /Upload flow/.test(await open.innerText()));
  await open.click();
  await page.waitForURL(/\/diagrams\//);
  await page.locator("#diagram-name").waitFor({ timeout: 10000 });
  check("It opens the diagram page, remembering where it came from", page.url().includes(`from=${enc(`/tours/${tour.id}?scene=three`)}`), page.url());
  check("Its Back button says where it goes", (await page.getByTestId("trail-back").innerText()) === "Back to the video");
  await page.getByTestId("trail-back").click();
  await page.waitForURL(/\/tours\//);
  await page.getByTestId("studio-stage").waitFor({ timeout: 10000 });
  check("Back returns to the studio on the same scene", page.url().includes("scene=three") && !page.url().includes("from="), page.url());
  check("Opening the diagram from the studio and coming back does not pile up addresses", page.url().length < 140, `${page.url().length}`);

  // The long way round: scene page, diagram, back, back --------------------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}/scenes/one`);
  await page.getByTestId("edit-diagram-link").waitFor({ timeout: 10000 });
  check("The scene page has a trail from the tours list", /Tours/.test(await page.getByTestId("trail").innerText()) && /Nav tour/.test(await page.getByTestId("trail").innerText()));
  await page.getByTestId("edit-diagram-link").click();
  await page.waitForURL(/\/diagrams\//);
  await page.locator("#diagram-name").waitFor({ timeout: 10000 });
  check("Edit diagram from a scene says it returns to the scene", (await page.getByTestId("trail-back").innerText()) === "Back to the scene", `${page.url()} | ${await page.getByTestId("trail-back").innerText()}`);
  await page.getByTestId("trail-back").click();
  await page.waitForURL(`**/tours/${tour.id}/scenes/one`);
  check("It comes back to that scene page", true);

  // Preview and back --------------------------------------------------------------------------------------------------------------------------------
  await page.goto(studioScene("three"));
  await page.getByRole("link", { name: "Preview the tour" }).click();
  await page.waitForURL(/\/preview/);
  check("Preview remembers the scene it was opened from", page.url().includes("scene=three"));
  await page.getByTestId("preview-back").waitFor({ timeout: 10000 });
  check("Its link back says where it goes", (await page.getByTestId("preview-back").innerText()) === "Back to the video");
  await page.getByTestId("preview-back").click();
  await page.waitForURL(/\/tours\/[^/]+\?scene=three/);
  check("Back from the preview lands on the same scene in the studio", true);

  // A diagram nobody uses, and addresses that must not be followed ------------------------------------------------------------------------------
  await page.goto(`${APP}/diagrams/${lonely.id}`);
  await page.getByTestId("used-in-empty").waitFor({ timeout: 10000 });
  check("A diagram no scene uses says so, and says what to do", /Open a video in the studio/.test(await page.getByTestId("used-in-empty").innerText()));
  for (const bad of ["https://evil.example/", "//evil.example/x", "javascript:alert(1)", "/\\evil.example"]) {
    await page.goto(`${APP}/diagrams/${made.id}?from=${enc(bad)}`);
    await page.getByTestId("trail").waitFor({ timeout: 10000 });
    const hrefs = await page.getByTestId("trail").locator("a").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href")));
    check(`A return address of "${bad}" is ignored`, hrefs.every((href) => href.startsWith("/") && !href.startsWith("//")) && (await page.getByTestId("trail-back").innerText()) === "Back to your diagrams", hrefs.join(","));
  }

  // Keyboard and a phone ----------------------------------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/diagrams/${made.id}?from=${enc(`/tours/${tour.id}?scene=one`)}`);
  await page.getByTestId("trail-back").focus();
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/tours\//);
  check("The back button works from the keyboard", page.url().includes("scene=one"));
  const phone = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  const small = await phone.newPage();
  small.on("pageerror", (error) => consoleErrors.push(error.message));
  await signIn(small, user);
  await small.evaluate(() => window.localStorage.setItem("codetrail.onboarding", JSON.stringify({ status: "dismissed", index: 0, offered: true })));
  await small.goto(`${APP}/diagrams/${made.id}?from=${enc(`/tours/${tour.id}?scene=one`)}`);
  await small.getByTestId("trail-back").waitFor({ timeout: 10000 });
  const height = (await small.getByTestId("trail-back").boundingBox()).height;
  check("On a phone the back button is at least 44 px tall", height >= 43.5, `${height}`);
  check("On a phone nothing scrolls sideways", await small.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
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