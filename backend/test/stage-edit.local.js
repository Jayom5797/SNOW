import { randomBytes } from "node:crypto";
// Browser test of editing the diagram right on the studio's stage, LOCAL app only: adding nodes the easy
// ways, the inspector that opens above the canvas for what is selected, code references, a shared
// diagram, and a scene that has no diagram yet. Run with the local stack up:  node test/stage-edit.local.js
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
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
const storageRoot = resolve(import.meta.dirname, "../../.local-storage");
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

function check(name, pass, detail = "") {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}
const must = (result, what) => {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  return result.data;
};
async function makeUser(label) {
  const email = `player-${label}-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Player ${label}`, data: { emailVerified: true } });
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
const waitSaved = (page) => page.locator(".save-status", { hasText: "All changes saved" }).waitFor();

// Confirms the scene's diagram, records a take of about `ms` milliseconds, saves it.
async function recordScene(page, tourId, sceneKey, { camera, ms }) {
  await page.goto(`${APP}/tours/${tourId}/scenes/${sceneKey}`);
  await page.getByRole("button", { name: "Confirm the diagram" }).click();
  await page.getByTestId("confirmed").waitFor();
  if (camera) await page.getByLabel("Audio and camera").check();
  await page.getByRole("button", { name: camera ? "Turn on microphone and camera" : "Turn on microphone", exact: true }).click();
  await page.getByRole("button", { name: "Start recording" }).click();
  if (process.env.DEBUG_CONSOLE) console.log("  step: recording", sceneKey);
  await sleep(ms);
  if (process.env.DEBUG_CONSOLE) console.log("  step: stopping", sceneKey, await page.getByTestId("clock").innerText().catch(() => "no clock"));
  await page.getByRole("button", { name: "Stop recording" }).click();
  if (process.env.DEBUG_CONSOLE) console.log("  step: stopped", sceneKey, (await page.locator(".record-panel").innerText().catch(() => "")).slice(0, 160).replace(/\n/g, " | "));
  await page.getByRole("button", { name: "Save this recording" }).click();
  await page.getByTestId("existing-recording").waitFor({ timeout: 30000 });
  await waitSaved(page);
  await page.locator("[data-testid=transcript] textarea").first().waitFor({ timeout: 30000 });
}

const browser = await chromium.launch({ executablePath: chromePath, headless: true, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
try {
  const user = await makeUser("a");
  const stranger = await makeUser("b");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "player", github_name: `demo-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "f".repeat(40), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const MAIN_PY = ["import os", "", "def upload(path):", "    data = open(path).read()", "    return clean(data)", "", "class Cleaner:", "    def run(self, rows):", "        return [r.strip() for r in rows]", "", "VALUE = 1", ""].join("\n");
  const UTIL_PY = ["def clean(data):", "    return data.strip()", ""].join("\n");
  const content = {
    nodes: [
      { key: "node-1", label: "Upload API", x: 0, y: 0, references: [{ path: "app/main.py", start_line: 3, end_line: 5, symbol: "app.main.upload" }, { path: "app/util.py", start_line: 1, end_line: 2 }] },
      { key: "node-2", label: "Cleaner", x: 260, y: 0, references: [{ path: "app/main.py", start_line: 7, end_line: 9 }, { path: "gone/missing.py", start_line: 1, end_line: 1 }] },
    ],
    edges: [{ key: "edge-1", from: "node-1", to: "node-2", label: "rows" }] };
  must(
    await service.from("snapshot_files").insert([
      { snapshot_id: snap.id, owner_id: user.id, path: "app/main.py", language: "python", support_level: "deep", size_bytes: MAIN_PY.length, line_count: 12 },
      { snapshot_id: snap.id, owner_id: user.id, path: "app/util.py", language: "python", support_level: "deep", size_bytes: UTIL_PY.length, line_count: 3 },
    ]),
    "files",
  );
  for (const [path, text] of [["app/main.py", MAIN_PY], ["app/util.py", UTIL_PY]]) {
    const full = resolve(storageRoot, "snapshots", snap.id, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, text);
  }
  const diagram = must(await service.from("diagrams").insert({ owner_id: user.id, repository_id: repo.id, snapshot_id: snap.id, name: "Upload flow", content }).select("id").single(), "diagram");
  const tour = must(await service.from("tours").insert({ owner_id: user.id, repository_id: repo.id, title: "Player tour" }).select("id").single(), "tour");
  const scene = (key, title, diagram_id) => ({ key, title, notes: "", recording: null, diagram_id, highlights: [] });
  const emptyTour = must(await service.from("tours").insert({ owner_id: user.id, repository_id: repo.id, title: "Empty tour" }).select("id").single(), "empty tour");
  must(await service.from("tour_drafts").insert({ tour_id: emptyTour.id, owner_id: user.id, snapshot_id: snap.id, content: { schema: 2, scenes: [] } }), "empty draft");
  const draft = must(
    await service.from("tour_drafts").insert({ tour_id: tour.id, owner_id: user.id, snapshot_id: snap.id, content: { schema: 2, scenes: [scene("scene-1", "Upload", diagram.id), scene("scene-2", "Cleaning", diagram.id), scene("scene-3", "No narration", null)] } }).select("id").single(),
    "draft",
  );
  const sceneInDb = async (key) => must(await service.from("tour_drafts").select("content").eq("id", draft.id).single(), "draft").content.scenes.find((item) => item.key === key);

  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, permissions: ["microphone", "camera"] });
  await context.addInitScript(() => window.localStorage.setItem("snow.studio.monitor", "edit"));
  const page = await context.newPage();
  const watch = (target) => {
    target.on("pageerror", (error) => consoleErrors.push(error.message));
    if (process.env.DEBUG_CONSOLE) target.on("console", (message) => console.log("  [browser]", message.type(), message.text().slice(0, 200)));
    target.on("console", (message) => {
      if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
    });
  };
  watch(page);
  globalThis.__page = page;
  await signIn(page, user);
  const diagramRow = async () => must(await service.from("diagrams").select("content,name,revision").eq("id", diagram.id).single(), "diagram");
  const saved = () => page.locator("[data-testid=diagram-save][data-state=saved]").first().waitFor({ timeout: 20000 });
  const nodesOnStage = () => page.locator("[data-testid=studio-stage] .react-flow__node").count();
  await page.goto(`${APP}/tours/${tour.id}`);
  const stage = page.getByTestId("studio-stage");
  await stage.waitFor();
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=studio-stage] .react-flow__node").length === 2);
  check("The stage shows the scene's diagram as an editable canvas", (await nodesOnStage()) === 2 && (await page.getByRole("toolbar", { name: "Diagram tools" }).count()) === 1);
  check("Nothing is selected at first, so the bar above the canvas is about the diagram", /Click a node or a connection to change it/.test(await page.getByRole("region", { name: "Diagram" }).innerText()));
  check("The stage says the diagram is shared with another scene", /shared by 2 scenes/.test(await page.locator(".stage-tools__name").innerText()));

  // Add a node, three easy ways -----------------------------------------------------------------------
  await page.getByRole("button", { name: "Add a node" }).click();
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=studio-stage] .react-flow__node").length === 3);
  check("Add a node puts a node on the canvas", (await nodesOnStage()) === 3);
  check("The new node is selected and its name is ready to type over", (await page.getByLabel("Node name").inputValue()) === "New node" && (await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))) === "Node name");
  await page.keyboard.type("Cleaner step");
  await saved();
  let row = await diagramRow();
  check("Typing names it, and it is saved", row.content.nodes.length === 3 && row.content.nodes.some((n) => n.label === "Cleaner step"), row.content.nodes.map((n) => n.label).join(","));

  const canvas = await page.locator("[data-testid=studio-stage] .stage__viewport").boundingBox();
  await page.mouse.dblclick(canvas.x + canvas.width * 0.5, canvas.y + canvas.height * 0.85);
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=studio-stage] .react-flow__node").length === 4);
  await saved();
  check("Double-clicking an empty place adds a node there", (await diagramRow()).content.nodes.length === 4);

  const handle = await page.locator("[data-testid=studio-stage] .react-flow__node", { hasText: "Upload API" }).locator(".react-flow__handle.source.react-flow__handle-right").boundingBox();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(canvas.x + canvas.width * 0.12, canvas.y + canvas.height * 0.75, { steps: 8 });
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=studio-stage] .react-flow__node").length === 5);
  await saved();
  row = await diagramRow();
  check("Dragging out of a node onto empty space adds a node that is already connected", row.content.nodes.length === 5 && row.content.edges.length === 2, `${row.content.nodes.length} nodes, ${row.content.edges.length} connections`);

  // The bar above the canvas follows what is selected ----------------------------------------------------
  await page.locator("[data-testid=studio-stage] .react-flow__node", { hasText: "Upload API" }).click();
  check("Selecting a node opens its tools above the canvas", (await page.getByRole("region", { name: "Node Upload API" }).count()) === 1 && (await page.getByLabel("Node name").inputValue()) === "Upload API");
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/stage-node.png` });
  check("Only what a node needs is shown: name, connect, code, delete", (await page.getByRole("button", { name: "Delete node" }).count()) === 1 && (await page.getByRole("button", { name: "Add code" }).count()) === 1 && (await page.getByRole("button", { name: "Delete connection" }).count()) === 0);
  await page.getByLabel("Connect to").selectOption({ label: "Cleaner step" });
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await saved();
  check("Connect to joins two nodes from the bar", (await diagramRow()).content.edges.length === 3);

  await page.locator("[data-testid=studio-stage] .react-flow__edge-textwrapper, [data-testid=studio-stage] .react-flow__edge label").first().click({ force: true }).catch(() => {});
  // The connector bends at right angles, so the middle of its box is not on the line: the click is sent to the connection itself.
  await page.locator("[data-testid=studio-stage] .react-flow__edge").first().dispatchEvent("click");
  const edgeBar = page.getByRole("region", { name: "Connection" });
  await edgeBar.waitFor();
  check("Selecting a connection opens a different bar: its label and delete", (await edgeBar.getByLabel("Connection label").count()) === 1 && (await edgeBar.getByRole("button", { name: "Delete connection" }).count()) === 1);
  await edgeBar.getByLabel("Connection label").fill("sends rows");
  await saved();
  check("A connection's label is saved", (await diagramRow()).content.edges.some((e) => e.label === "sends rows"));

  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/stage-edge.png` });
  // Options float next to a box or connection under the pointer -------------------------------------------------------
  await page.keyboard.press("Escape");
  await page.mouse.move(5, 5);
  const hoverNode = page.locator("[data-testid=studio-stage] .react-flow__node", { hasText: "Upload API" });
  await hoverNode.hover();
  const tools = page.getByTestId("hover-tools");
  await tools.waitFor({ timeout: 5000 });
  check("Pointing at a box shows its options beside it", (await tools.getByRole("button").allInnerTexts()).join(",").startsWith("Rename,Add code") && (await tools.getAttribute("data-kind")) === "node");
  const toolsBox = await tools.boundingBox();
  const nodeBox = await hoverNode.boundingBox();
  check("The options sit next to the box, not far away", Math.abs(toolsBox.x + toolsBox.width / 2 - (nodeBox.x + nodeBox.width / 2)) < 40 && (toolsBox.y + toolsBox.height <= nodeBox.y + 4 || toolsBox.y >= nodeBox.y + nodeBox.height - 4));
  await tools.getByRole("button", { name: "Rename" }).click();
  await page.waitForFunction(() => document.activeElement?.tagName === "INPUT" && document.activeElement.closest(".stage-inspector"), null, { timeout: 3000 }).catch(() => {});
  check("Rename from the options puts the cursor in the name box", await page.evaluate(() => document.activeElement?.closest(".stage-inspector") !== null && document.activeElement?.tagName === "INPUT"));
  await page.keyboard.press("Escape");
  await page.mouse.move(5, 5);
  await tools.waitFor({ state: "detached", timeout: 3000 });
  check("The options go away when the pointer leaves", true);
  const hoverEdge = page.locator("[data-testid=studio-stage] .react-flow__edge").first();
  // The diagram in this test has boxes laid over its lines, so the pointer is sent to the line itself.
  const edgeBox = await hoverEdge.boundingBox();
  await hoverEdge.dispatchEvent("mouseover", { bubbles: true, clientX: edgeBox.x + edgeBox.width / 2, clientY: edgeBox.y + edgeBox.height / 2 });  await page.waitForSelector("[data-testid=hover-tools][data-kind=edge]", { timeout: 5000 });
  check("Pointing at a connection shows Label and Delete", (await tools.getByRole("button").allInnerTexts()).join(",") === "Label,Delete" && (await tools.getAttribute("data-kind")) === "edge");
  await hoverEdge.dispatchEvent("mouseout", { bubbles: true });
  await page.mouse.move(5, 5);
  await tools.waitFor({ state: "detached", timeout: 3000 });

  // Code on a node ------------------------------------------------------------------------------------------
  await page.locator("[data-testid=studio-stage] .react-flow__node", { hasText: "Upload API" }).click();
  await page.getByRole("button", { name: "Add code" }).click();
  const picker = page.getByRole("dialog", { name: /Point Upload API at code/ });
  await picker.waitFor();
  const pickerBox = await picker.boundingBox();
  const viewport = page.viewportSize();
  check("The code picker is a window above the page, fully inside the screen", pickerBox.x >= 0 && pickerBox.y >= 0 && pickerBox.x + pickerBox.width <= viewport.width + 1 && pickerBox.y + pickerBox.height <= viewport.height + 1 && (await picker.evaluate((el) => el.closest("[data-testid=modal]")?.parentElement === document.body)));
  await page.keyboard.press("Escape");
  check("Escape closes the code picker", (await picker.count()) === 0);
  await page.getByRole("button", { name: "Add code" }).click();
  await picker.waitFor();
  await picker.locator(".picker__files").getByRole("button", { name: "app/main.py" }).click();
  await picker.getByLabel("First line").fill("7");
  await picker.getByLabel("Last line").fill("9");
  await picker.getByRole("button", { name: "Add this reference" }).click();
  await saved();
  check("Code is added from a panel that opens over the canvas, and the panel closes", (await picker.count()) === 0 && (await diagramRow()).content.nodes.find((n) => n.label === "Upload API").references.length === 3);
  check("The node's code shows as a chip in the bar", (await page.locator(".stage-chip", { hasText: "main.py:7-9" }).count()) === 1);

  // Delete with the keyboard, and undo ------------------------------------------------------------------------
  await page.locator("[data-testid=studio-stage] .react-flow__node", { hasText: "New node" }).first().click();
  await page.keyboard.press("Delete");
  await saved();
  check("The Delete key removes the selected node and its connections", (await diagramRow()).content.nodes.length === 4);
  await page.getByRole("button", { name: "Undo the last diagram change" }).click();
  await saved();
  check("Undo diagram brings it back", (await diagramRow()).content.nodes.length === 5);

  // A diagram shared with another scene -----------------------------------------------------------------------
  await page.locator("[data-testid=studio-stage] .react-flow__pane").click({ position: { x: 20, y: 20 } });
  await page.getByRole("button", { name: "Make a copy for this scene" }).click();
  await page.waitForFunction(() => !/shared by/.test(document.querySelector(".stage-tools__name")?.textContent ?? ""), null, { timeout: 15000 });
  for (let i = 0; i < 40 && (await sceneInDb("scene-1")).diagram_id === diagram.id; i += 1) await new Promise((done) => setTimeout(done, 250));
  const afterCopy = await sceneInDb("scene-1");
  const sibling = await sceneInDb("scene-2");
  check("Make a copy gives this scene its own diagram and leaves the other scene's alone", afterCopy.diagram_id !== diagram.id && sibling.diagram_id === diagram.id);
  check("The copy keeps what was drawn", must(await service.from("diagrams").select("content").eq("id", afterCopy.diagram_id).single(), "copy").content.nodes.length === 5);

  // A scene with no diagram -------------------------------------------------------------------------------------
  await page.getByLabel("Title of scene 3").focus();
  await page.getByRole("button", { name: "Start a diagram" }).click();
  await page.waitForFunction(() => document.querySelector("[data-testid=studio-stage] .stage-tools"), null, { timeout: 15000 });
  for (let i = 0; i < 40 && !(await sceneInDb("scene-3")).diagram_id; i += 1) await new Promise((done) => setTimeout(done, 250));
  const third = await sceneInDb("scene-3");
  check("Start a diagram makes one for the scene and opens it for editing", Boolean(third.diagram_id) && (await page.getByRole("button", { name: "Add a node" }).count()) === 1);
  await page.getByRole("button", { name: "Add a node" }).click();
  await saved();
  check("The first node can be added at once", must(await service.from("diagrams").select("content").eq("id", third.diagram_id).single(), "new").content.nodes.length === 1);

  // A phone -------------------------------------------------------------------------------------------------------
  const phone = await browser.newContext({ viewport: { width: 360, height: 740 } });
  const mobile = await phone.newPage();
  watch(mobile);
  await signIn(mobile, user);
  await mobile.goto(`${APP}/tours/${tour.id}`);
  await mobile.getByRole("button", { name: "Add a node" }).waitFor({ timeout: 20000 });
  check("No sideways scrolling on a 360px phone", (await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0);
  const small = await mobile.evaluate(() => [...document.querySelectorAll(".stage-tools button, .stage-inspector button, .stage-inspector select, .stage-inspector input")].filter((el) => el.offsetParent !== null).map((el) => ({ name: (el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 20), h: Math.round(el.getBoundingClientRect().height) })).filter((item) => item.h < 44));
  check("The stage's controls are at least 44px tall on a phone", small.length === 0, small.map((x) => `${x.name}:${x.h}`).join(", "));
  await phone.close();
  check("The browser console showed no errors", consoleErrors.length === 0, consoleErrors.slice(0, 2).join(" | "));
} catch (error) {
  check("Stage editing test completed", false, String(error.message).split("\n").slice(0, 3).join(" ").slice(0, 300));
  if (globalThis.__page && process.env.SHOTS_DIR) await globalThis.__page.screenshot({ path: `${process.env.SHOTS_DIR}/stage-failure.png`, fullPage: true }).catch(() => {});
} finally {
  await browser.close();
  let removed = 0;
  for (const user of users) {
    const done = await admin.deleteUser({ userId: user.id });
    if (!done.error) removed += 1;
    rmSync(resolve(storageRoot, "recordings", user.id), { recursive: true, force: true });
  }
  const failed = results.filter((result) => !result.pass).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed. Deleted ${removed} test users.`);
  process.exitCode = failed ? 1 : 0;
}
