import { randomBytes } from "node:crypto";
// Browser test of the studio's layout on a small laptop screen, LOCAL app only: one font, the canvas keeps its room,
// panels fold away and stay folded, the properties column opens and closes, a scene card's buttons work without
// choosing the card first, and nothing scrolls sideways. Run with the local stack up:  node test/studio-layout.local.js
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
  const email = `layout-${label}-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Layout ${label}`, data: { emailVerified: true } });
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
const titles = (page) => page.locator(".scene-row__main input").evaluateAll((inputs) => inputs.map((input) => input.value));
const waitSaved = (page) => page.locator(".save-status", { hasText: "All changes saved" }).first().waitFor({ timeout: 20000 });

const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  const user = await makeUser("a");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "layout", github_name: `demo-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "a".repeat(40), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const diagram = must(
    await service.from("diagrams").insert({ owner_id: user.id, repository_id: repo.id, snapshot_id: snap.id, name: "Flow", content: { nodes: [{ key: "node-1", label: "Upload", x: 0, y: 0, references: [] }, { key: "node-2", label: "Clean", x: 260, y: 0, references: [] }], edges: [{ key: "edge-1", from: "node-1", to: "node-2" }] } }).select("id").single(),
    "diagram",
  );
  const tour = must(await service.from("tours").insert({ owner_id: user.id, repository_id: repo.id, title: "Layout tour" }).select("id").single(), "tour");
  const scene = (key, title) => ({ key, title, notes: "", recording: null, diagram_id: diagram.id, highlights: [] });
  must(await service.from("tour_drafts").insert({ tour_id: tour.id, owner_id: user.id, snapshot_id: snap.id, content: { schema: 2, scenes: [scene("scene-1", "Upload"), scene("scene-2", "Clean"), scene("scene-3", "Report")] } }), "draft");

  // A 1092 by 600 window: a 1366 by 768 laptop at 125% scaling, with the browser's own bars taken off.
  const context = await browser.newContext({ viewport: { width: 1092, height: 600 } });
  await context.addInitScript(() => window.localStorage.setItem("codetrail.studio.monitor", "edit"));
  const page = await context.newPage();
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
  });
  await signIn(page, user);
  await page.goto(`${APP}/tours/${tour.id}`);
  const stage = page.getByTestId("studio-stage");
  await stage.waitFor();
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=studio-stage] .react-flow__node").length === 2);

  // One font ------------------------------------------------------------------------------------------------------
  const fonts = await page.evaluate(() => {
    const family = (selector) => { const el = document.querySelector(selector); return el ? getComputedStyle(el).fontFamily : "missing"; };
    return { button: family(".stage-tools .studio-btn"), select: family(".stage-template"), input: family(".scene-row__main input"), tab: family(".studio-tabs button"), body: family(".studio-app") };
  });
  const sameFace = Object.values(fonts).every((value) => value.split(",")[0].trim() === fonts.body.split(",")[0].trim());
  check("Buttons, selects, inputs and tabs use the same typeface as the text around them", sameFace, JSON.stringify(fonts));
  check("The typeface is the app's own, not the browser's default", /^"?Inter Tight"?/i.test(fonts.body) && (await page.evaluate(() => document.fonts.check("12px \"Inter Tight\""))), fonts.body.split(",")[0]);

  // The canvas keeps its room -------------------------------------------------------------------------------------------
  const canvas = await page.locator("[data-testid=studio-stage] .stage__viewport").boundingBox();
  check("On a small laptop the canvas is at least 190 px tall", canvas.height >= 190, `${Math.round(canvas.width)} by ${Math.round(canvas.height)}`);
  check("Nothing scrolls sideways", (await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 1);
  check("The tools are one row", (await page.locator(".stage-tools").boundingBox()).height < 46);

  // Timeline labels sit beside their tracks -------------------------------------------------------------------------------
  const aligned = await page.evaluate(() => {
    const gutter = [...document.querySelectorAll(".timeline__gutter-row")].map((el) => Math.round(el.getBoundingClientRect().top));
    const lanes = [...document.querySelectorAll(".timeline__track, .timeline__lane")].map((el) => Math.round(el.getBoundingClientRect().top));
    return { gutter, lanes };
  });
  check("Each timeline label starts at the same height as its track", aligned.gutter.length === aligned.lanes.length && aligned.gutter.every((top, i) => Math.abs(top - aligned.lanes[i]) <= 1), JSON.stringify(aligned));

  // Properties open beside the canvas and close again ------------------------------------------------------------------------
  check("With nothing chosen there is no properties column", (await page.locator(".stage-inspector:not([data-kind=diagram])").count()) === 0);
  const before = (await page.locator("[data-testid=studio-stage] .stage__viewport").boundingBox()).width;
  await page.locator("[data-testid=studio-stage] .react-flow__node").first().click();
  const column = page.getByRole("region", { name: /Node/ });
  await column.waitFor();
  const colBox = await column.boundingBox();
  const canvasBox = await page.locator("[data-testid=studio-stage] .stage__viewport").boundingBox();
  check("Choosing a node opens its properties beside the canvas, not over it", colBox.x >= canvasBox.x + canvasBox.width - 1 && canvasBox.width < before);
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.querySelectorAll(".stage-inspector:not([data-kind=diagram])").length === 0);
  check("Escape closes the properties", true);
  await page.locator("[data-testid=studio-stage] .react-flow__node").first().click();
  await page.getByRole("button", { name: "Close the properties" }).click();
  check("The close button closes the properties", (await page.locator(".stage-inspector:not([data-kind=diagram])").count()) === 0);

  // The tips open on hover or focus ----------------------------------------------------------------------------------------
  const tip = page.locator("#stage-tip-text");
  check("The canvas tips are hidden until asked for", !(await tip.isVisible()));
  await page.getByRole("button", { name: "Tips for the canvas" }).hover();
  check("Pointing at the help icon shows the tips", await tip.isVisible());
  await page.mouse.move(5, 300);

  // A scene card's buttons work without choosing the card first -----------------------------------------------------------------
  await page.getByRole("button", { name: "Move Report up" }).click();
  await waitSaved(page);
  check("A card's move button works on a card that is not chosen", (await titles(page)).join("|") === "Upload|Report|Clean");
  check("Using a card's button did not choose that card", (await page.locator('.scene-row[data-selected="true"] .scene-row__main input').inputValue()) === "Upload");

  // Panels fold away and stay folded ---------------------------------------------------------------------------------------------
  const wide = (await page.locator("[data-testid=studio-stage] .stage__viewport").boundingBox()).width;
  await page.getByRole("button", { name: "Scenes", exact: true }).click();
  check("The rail button folds the scene panel away", (await page.locator(".studio-left").count()) === 1 && !(await page.locator(".studio-left").isVisible()));
  await page.getByRole("button", { name: "Hide the side panel" }).waitFor({ state: "hidden" }).catch(() => {});
  const widerStage = (await page.locator("[data-testid=studio-stage] .stage__viewport").boundingBox()).width;
  check("Folding the scene panel gives the stage the room", widerStage > wide + 150, `${Math.round(wide)} to ${Math.round(widerStage)}`);
  await page.reload();
  await stage.waitFor();
  check("The scene panel stays folded after a reload", !(await page.locator(".studio-left").isVisible()));
  await page.getByRole("button", { name: "Scenes", exact: true }).click();
  check("The rail button brings it back", await page.locator(".studio-left").isVisible());
  await page.setViewportSize({ width: 1366, height: 640 });
  await page.reload();
  await stage.waitFor();
  await page.getByRole("button", { name: "Hide the side panel" }).click();
  check("The side panel can be folded away", !(await page.locator(".studio-right").isVisible()));
  await page.getByRole("button", { name: "Show the side panel" }).click();
  check("And opened again from its edge tab", await page.locator(".studio-right").isVisible());
  check("The AI helpers in the side panel start closed and open on a click", (await page.locator(".agent-fold[open]").count()) === 0 && (await page.locator(".agent-fold summary").count()) === 2);
  await page.locator(".agent-fold summary").first().click();
  check("Opening one shows its form", await page.getByLabel("What should the tour explain?").isVisible());

  // The side panels can be dragged wider or narrower; the timeline has a height limit ---------------------------------
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.reload();
  await stage.waitFor();
  const widthOf = async (selector) => Math.round((await page.locator(selector).boundingBox()).width);
  const leftBefore = await widthOf(".studio-left");
  const leftHandle = await page.getByTestId("split-left").boundingBox();
  await page.mouse.move(leftHandle.x + leftHandle.width / 2, leftHandle.y + 200);
  await page.mouse.down();
  await page.mouse.move(leftHandle.x + leftHandle.width / 2 + 80, leftHandle.y + 200, { steps: 6 });
  await page.mouse.up();
  const leftAfter = await widthOf(".studio-left");
  check("Dragging the left panel's edge makes it wider", leftAfter >= leftBefore + 70, `${leftBefore} to ${leftAfter}`);
  await page.reload();
  await stage.waitFor();
  check("The left panel's width is remembered", Math.abs((await widthOf(".studio-left")) - leftAfter) <= 1);
  const dockBefore = await widthOf(".studio-right");
  const dockHandle = await page.getByTestId("split-dock").boundingBox();
  await page.mouse.move(dockHandle.x + dockHandle.width / 2, dockHandle.y + 200);
  await page.mouse.down();
  await page.mouse.move(dockHandle.x + dockHandle.width / 2 - 90, dockHandle.y + 200, { steps: 6 });
  await page.mouse.up();
  check("Dragging the right panel's edge makes it wider", (await widthOf(".studio-right")) >= dockBefore + 80, `${dockBefore} to ${await widthOf(".studio-right")}`);
  await page.getByTestId("split-dock").focus();
  await page.keyboard.press("Home");
  check("Home puts the right panel back to its first width", Math.abs((await widthOf(".studio-right")) - dockBefore) <= 1);
  await page.keyboard.press("ArrowLeft");
  check("The arrow keys change the width too", (await widthOf(".studio-right")) === dockBefore + 16);
  await page.getByTestId("split-left").focus();
  for (let i = 0; i < 40; i += 1) await page.keyboard.press("Shift+ArrowRight");
  check("A panel stops growing at its limit", (await widthOf(".studio-left")) <= 420 && (await widthOf(".studio-left")) >= 400);
  await page.getByTestId("split-left").focus();
  await page.keyboard.press("Home");
  const handle = await page.locator(".studio-timeline__resize").boundingBox();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + 4);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2, 10, { steps: 8 });
  await page.mouse.up();
  const tall = (await page.locator(".studio-timeline").boundingBox()).height;
  check("The timeline stops growing at 340 px", tall <= 342 && tall >= 300, String(Math.round(tall)));
  check("The stage above it keeps its room", (await page.getByTestId("studio-stage").boundingBox()).height >= 300);

  // A phone ------------------------------------------------------------------------------------------------------------------------
  const phone = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true });
  const mobile = await phone.newPage();
  await signIn(mobile, user);
  await mobile.goto(`${APP}/tours/${tour.id}`);
  await mobile.getByTestId("studio-stage").waitFor();
  check("On a phone nothing scrolls sideways", (await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 1);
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
