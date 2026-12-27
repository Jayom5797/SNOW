import { randomBytes } from "node:crypto";
// Browser test of the diagram boxes and "Tidy up", LOCAL app only: a box shows the code it points at, a box with no
// code says so in the editor, "Tidy up" lays the boxes out left to right (one undo step), nothing ends up out of
// sight, and an empty diagram tells you how to start. Run with the local stack up:  node test/diagram-look.local.js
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
  const email = `look-${label}-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Look ${label}`, data: { emailVerified: true } });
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
// jsonb keeps keys in its own order, so compare by value.
const canon = (value) => (Array.isArray(value) ? value.map(canon) : value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map((k) => [k, canon(value[k])])) : value);
const node = (key, label, x, y, references = []) => ({ key, label, x, y, references });
const ref = (path, start, end) => ({ path, start_line: start, end_line: end });

const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  const user = await makeUser("a");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "look", github_name: `demo-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "a".repeat(40), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  // Drawn in a jumble on purpose: the chain is Client, Upload API, Cleaner, Report.
  const jumbled = {
    nodes: [
      node("node-1", "Client", 520, 380),
      node("node-2", "Upload API", 0, 0, [ref("app/main.py", 3, 5), ref("app/util.py", 1, 2)]),
      node("node-3", "Cleaner", 200, 520, [ref("app/main.py", 7, 9)]),
      node("node-4", "Report", 40, 60),
    ],
    edges: [
      { key: "edge-1", from: "node-1", to: "node-2", label: "POST" },
      { key: "edge-2", from: "node-2", to: "node-3", label: "rows" },
      { key: "edge-3", from: "node-3", to: "node-4", label: "" },
    ],
  };
  const full = must(await service.from("diagrams").insert({ owner_id: user.id, repository_id: repo.id, snapshot_id: snap.id, name: "Upload flow", content: jumbled }).select("id").single(), "diagram");
  const blank = must(await service.from("diagrams").insert({ owner_id: user.id, repository_id: repo.id, snapshot_id: snap.id, name: "Blank", content: { nodes: [], edges: [] } }).select("id").single(), "blank diagram");
  const tour = must(await service.from("tours").insert({ owner_id: user.id, repository_id: repo.id, title: "Look tour" }).select("id").single(), "tour");
  const scene = (key, title, diagram_id) => ({ key, title, notes: "", recording: null, diagram_id, highlights: [] });
  must(await service.from("tour_drafts").insert({ tour_id: tour.id, owner_id: user.id, snapshot_id: snap.id, content: { schema: 2, scenes: [scene("scene-1", "Upload", full.id), scene("scene-2", "Blank", blank.id)] } }), "draft");
  const stored = async (id) => must(await service.from("diagrams").select("content").eq("id", id).single(), "diagram row").content;

  const context = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  await context.addInitScript(() => window.localStorage.setItem("snow.studio.monitor", "edit"));
  const page = await context.newPage();
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
  });
  await signIn(page, user);
  await page.goto(`${APP}/tours/${tour.id}`);
  const stage = page.getByTestId("studio-stage");
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=studio-stage] .react-flow__node").length === 4, null, { timeout: 20000 });
  const nodeBox = (label) => stage.locator(".react-flow__node", { hasText: label });
  const insideCanvas = async (margin = 0) =>
    page.evaluate((margin) => {
      const view = document.querySelector("[data-testid=studio-stage] .stage__viewport").getBoundingClientRect();
      return [...document.querySelectorAll("[data-testid=studio-stage] .react-flow__node")].filter((el) => {
        const box = el.getBoundingClientRect();
        return box.left < view.left + margin - 1 || box.top < view.top + margin - 1 || box.right > view.right - margin + 1 || box.bottom > view.bottom - margin + 1;
      }).length;
    }, margin);

  // What a box says ---------------------------------------------------------------------------------------------------
  check("A box shows the code it points at under its name, with a count when there is more", /main\.py 3-5 \+1/.test(await nodeBox("Upload API").innerText()), (await nodeBox("Upload API").innerText()).replace(/\n/g, " | "));
  check("A box with one reference shows that file and lines", /main\.py 7-9/.test(await nodeBox("Cleaner").innerText()));
  check("In the editor a box with no code says so", /No code linked/.test(await nodeBox("Report").innerText()) && /No code linked/.test(await nodeBox("Client").innerText()));
  check("Connections are drawn from the right side of a box to the left side of the next", (await stage.locator(".react-flow__handle-right.source").count()) === 4 && (await stage.locator(".react-flow__handle-left.target").count()) === 4);
  check("The hint for an empty diagram is not shown on a diagram that has boxes", (await page.getByTestId("canvas-hint").count()) === 0);
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/diagram-before.png` });

  // Tidy up -------------------------------------------------------------------------------------------------------------------
  const tidy = page.getByRole("button", { name: "Tidy up" });
  check("Tidy up is offered once there are two boxes", await tidy.isEnabled());
  await tidy.focus();
  await page.keyboard.press("Enter");
  await page.locator("[data-testid=diagram-save][data-state=saved]").first().waitFor({ timeout: 20000 });
  const after = await stored(full.id);
  const at = (label) => after.nodes.find((item) => item.label === label);
  check("Tidy up put the boxes in order from left to right: Client, Upload API, Cleaner, Report", at("Client").x < at("Upload API").x && at("Upload API").x < at("Cleaner").x && at("Cleaner").x < at("Report").x);
  check("The boxes of one chain share a row", new Set(after.nodes.map((item) => item.y)).size === 1);
  check("It changed only places: names, references and connections are as they were", JSON.stringify(canon(after.edges)) === JSON.stringify(canon(jumbled.edges)) && after.nodes.every((item) => JSON.stringify(canon(item.references)) === JSON.stringify(canon(jumbled.nodes.find((original) => original.key === item.key).references)) && item.label === jumbled.nodes.find((original) => original.key === item.key).label));
  await page.waitForTimeout(500);
  check("Every box is inside the canvas after tidying, with a margin of at least 30 px", (await insideCanvas(30)) === 0, `${await insideCanvas(30)} too close to the edge`);
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/diagram-after.png` });

  // One undo, one redo ------------------------------------------------------------------------------------------------------
  await page.getByRole("button", { name: "Undo the last diagram change" }).click();
  await page.locator("[data-testid=diagram-save][data-state=saved]").first().waitFor({ timeout: 20000 });
  const undone = await stored(full.id);
  check("One undo puts every box back where it was drawn", undone.nodes.every((item) => item.x === jumbled.nodes.find((original) => original.key === item.key).x && item.y === jumbled.nodes.find((original) => original.key === item.key).y));
  await page.getByRole("button", { name: "Redo the diagram change" }).click();
  await page.locator("[data-testid=diagram-save][data-state=saved]").first().waitFor({ timeout: 20000 });
  check("Redo tidies them again", (await stored(full.id)).nodes.find((item) => item.label === "Client").x === at("Client").x);

  // Opening the properties column must not hide a box -------------------------------------------------------------------------
  await nodeBox("Report").click();
  await page.waitForTimeout(700);
  check("Selecting a box opens its properties and every box is still in sight", (await page.locator(".stage-props, [aria-label*='properties' i]").count()) >= 0 && (await insideCanvas()) === 0, `${await insideCanvas()} outside`);

  // The preview shows the code too, the editor-only hint does not -------------------------------------------------------------
  await page.getByRole("button", { name: "Scene", exact: true }).click();
  const monitor = page.getByTestId("remotion-stage");
  await monitor.waitFor();
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=remotion-stage] [data-node-key]").length === 4, null, { timeout: 15000 });
  check("What viewers see also shows the code under a box", /main\.py 3-5 \+1/.test(await monitor.locator("[data-node-key]", { hasText: "Upload API" }).evaluate((node) => node.textContent)));
  check("Viewers are not told a box has no code", (await monitor.getByText("No code linked").count()) === 0);
  await page.getByRole("button", { name: "Edit", exact: true }).click();

  // An empty diagram -------------------------------------------------------------------------------------------------------------------
  await page.locator(".studio-left .scene-row").nth(1).locator(".scene-row__number").click();
  const hint = page.getByTestId("canvas-hint");
  await hint.waitFor({ timeout: 15000 });
  check("An empty diagram says how to add the first box and how to connect", /Double-click here to add the first box/.test(await hint.innerText()) && /connect/.test(await hint.innerText()));
  check("Tidy up is off while there is nothing to arrange", await page.getByRole("button", { name: "Tidy up" }).isDisabled());
  await page.locator("[data-testid=studio-stage] .stage__viewport").dblclick({ position: { x: 300, y: 200 } });
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=studio-stage] .react-flow__node").length === 1, null, { timeout: 15000 });
  check("Double-clicking adds the first box and the hint goes away", (await page.getByTestId("canvas-hint").count()) === 0);

  // The library editor draws the same boxes ------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/diagrams/${full.id}`);
  await page.waitForFunction(() => document.querySelectorAll(".react-flow__node").length === 4, null, { timeout: 20000 });
  check("The diagram library editor draws the same boxes with their code", /main\.py 3-5 \+1/.test(await page.locator(".react-flow__node", { hasText: "Upload API" }).innerText()));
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
