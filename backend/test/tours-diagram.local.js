// Browser test of the scene diagram editor and the code reference picker, LOCAL app only.
// Run with the local stack up (`aws amplifygen3 local run`):  npm run test:tours-diagram -w backend
//
// It creates a temporary verified user with a repository, a finished snapshot, two files and
// some symbols (as the worker would), writes the file text where the local API reads it, drives
// your installed Chrome through the editor, checks what was saved in the database, and deletes
// everything it made.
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
const chromePath = [
  process.env.CHROME_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "/usr/bin/google-chrome",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].find((candidate) => candidate && existsSync(candidate));
if (!chromePath) throw new Error("Chrome was not found. Set CHROME_PATH to its executable.");

process.env.AWS_REGION ??= "us-east-1";
const admin = createServerAdmin({ baseUrl: `${url}/auth` });
const service = createClient(url, undefined, { awsCredentialsProvider: async () => ({ accessKeyId: "local", secretAccessKey: "local" }) });
const run = Date.now();
const results = [];
const emails = [];
const consoleErrors = [];
const storageRoot = resolve(import.meta.dirname, "../../.local-storage");
let storedDir = null;

function check(name, pass, detail = "") {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}
const must = (result, what) => {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  return result.data;
};
async function makeUser(label) {
  const email = `diagram-${label}-${run}@example.com`;
  const password = `Diagram-${run}-${label}`;
  emails.push(email);
  const { data, error } = await admin.createUser({ email, password, name: `Diagram ${label}`, data: { emailVerified: true } });
  if (error) throw new Error(`createUser ${label}: ${error.message}`);
  return { email, password, id: (data.user ?? data).id };
}
async function signIn(page, user) {
  await page.goto(`${APP}/signin`);
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(user.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard");
}
const waitSaved = (page) => page.locator(".save-status", { hasText: "All changes saved" }).waitFor();
const MAIN_PY = ["import os", "", "def upload(path):", "    data = open(path).read()", "    return clean(data)", "", "class Cleaner:", "    def run(self, rows):", "        return [r.strip() for r in rows]", "", "VALUE = 1", ""].join("\n");

const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  const user = await makeUser("a");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "diagram", github_name: `demo-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "b".repeat(40), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const files = must(
    await service
      .from("snapshot_files")
      .insert([
        { snapshot_id: snap.id, owner_id: user.id, path: "app/main.py", language: "python", support_level: "deep", size_bytes: MAIN_PY.length, line_count: 12 },
        { snapshot_id: snap.id, owner_id: user.id, path: "README.md", language: "markdown", support_level: "file", size_bytes: 20, line_count: 2 },
        { snapshot_id: snap.id, owner_id: user.id, path: "logo.png", language: "image", support_level: "file", size_bytes: 10, line_count: 0 },
      ])
      .select("id,path"),
    "files",
  );
  const mainFile = files.find((file) => file.path === "app/main.py");
  must(
    await service.from("symbols").insert([
      { snapshot_id: snap.id, file_id: mainFile.id, owner_id: user.id, name: "upload", qualified_name: "app.main.upload", kind: "function", start_line: 3, end_line: 5 },
      { snapshot_id: snap.id, file_id: mainFile.id, owner_id: user.id, name: "Cleaner", qualified_name: "app.main.Cleaner", kind: "class", start_line: 7, end_line: 9 },
    ]),
    "symbols",
  );
  storedDir = resolve(storageRoot, "snapshots", snap.id);
  for (const [path, text] of [["app/main.py", MAIN_PY], ["README.md", "# Demo\nHello\n"]]) {
    const full = resolve(storedDir, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, text);
  }
  const tour = must(await service.from("tours").insert({ owner_id: user.id, repository_id: repo.id, title: "Diagram tour" }).select("id").single(), "tour");
  const draft = must(
    await service.from("tour_drafts").insert({ tour_id: tour.id, owner_id: user.id, snapshot_id: snap.id, content: { schema: 1, scenes: [{ key: "scene-1", title: "Upload", notes: "", recording: null, diagram: { nodes: [], edges: [] }, highlights: [] }] } }).select("id").single(),
    "draft",
  );
  const diagramInDb = async () => must(await service.from("tour_drafts").select("content").eq("id", draft.id).single(), "draft").content.scenes[0].diagram;

  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const watch = (target) => {
    target.on("pageerror", (error) => consoleErrors.push(error.message));
    target.on("console", (message) => {
      if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
    });
  };
  watch(page);
  await signIn(page, user);

  // Opening the editor from the tour ---------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}`);
  await page.getByRole("link", { name: "Edit the diagram of Upload" }).click();
  await page.waitForURL(`**/tours/${tour.id}/scenes/scene-1`);
  await page.getByRole("button", { name: "Add a node" }).waitFor();
  check("The scene row links to its diagram editor", true);
  await page.getByText("Nothing here yet.").waitFor();
  check("An empty scene says so", true);

  // Adding and naming nodes ------------------------------------------------------------------
  await page.getByRole("button", { name: "Add a node" }).click();
  await page.getByLabel("Node name").fill("Upload API");
  await page.getByRole("button", { name: "Add a node" }).click();
  await page.getByLabel("Node name").fill("Cleaner");
  await waitSaved(page);
  let diagram = await diagramInDb();
  check("Two nodes were saved with their names", diagram.nodes.map((node) => node.label).join("|") === "Upload API|Cleaner");
  check("The canvas draws both nodes", (await page.locator(".react-flow__node").count()) === 2);
  check("The node list shows both", (await page.getByRole("list", { name: "Nodes in this scene" }).locator("li").count()) === 2);

  // Connecting with the select (keyboard route) ----------------------------------------------
  await page.getByLabel("Connect to").selectOption({ label: "Upload API" });
  await page.getByLabel("Label (optional)").fill("returns rows");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await waitSaved(page);
  diagram = await diagramInDb();
  check("Connect to saves an edge from the selected node", diagram.edges.length === 1 && diagram.edges[0].from === "node-2" && diagram.edges[0].to === "node-1" && diagram.edges[0].label === "returns rows");
  check("The canvas draws the connection", (await page.locator(".react-flow__edge").count()) === 1);
  await page.getByRole("button", { name: "Remove the connection to Upload API" }).click();
  await waitSaved(page);
  check("A connection can be removed", (await diagramInDb()).edges.length === 0);
  await page.getByLabel("Connect to").selectOption({ label: "Upload API" });
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await waitSaved(page);
  check("A connection can be made without a label", (await diagramInDb()).edges.length === 1);

  // Dragging ---------------------------------------------------------------------------------
  const before = (await diagramInDb()).nodes.find((node) => node.key === "node-1");
  const box = await page.locator(".react-flow__node").first().boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 + 50, { steps: 8 });
  await page.mouse.up();
  await waitSaved(page);
  const after = (await diagramInDb()).nodes.find((node) => node.key === "node-1");
  check("Dragging a node saves its new position", after.x !== before.x || after.y !== before.y, `${before.x},${before.y} to ${after.x},${after.y}`);

  // Code references through the picker --------------------------------------------------------
  await page.getByRole("list", { name: "Nodes in this scene" }).getByRole("button", { name: /Upload API/ }).click();
  await page.getByRole("button", { name: "Add a code reference" }).click();
  await page.getByLabel("Find a file").fill("main");
  check("The file search narrows the list", (await page.locator(".picker__files li").count()) === 1);
  await page.getByLabel("Find a file").fill("");
  check("Images are not offered as code", (await page.locator(".picker__files li", { hasText: "logo.png" }).count()) === 0);
  await page.locator(".picker__files").getByRole("button", { name: "app/main.py" }).click();
  await page.getByText("def upload(path):").first().waitFor();
  check("Choosing a file shows its code", true);
  await page.getByRole("button", { name: /app\.main\.upload/ }).click();
  check("Choosing a symbol fills in its lines", (await page.getByLabel("First line").inputValue()) === "3" && (await page.getByLabel("Last line").inputValue()) === "5");
  check("The chosen lines are highlighted", (await page.locator(".code-line[data-active='true']").count()) === 3);
  await page.getByRole("button", { name: "Add this reference" }).click();
  await waitSaved(page);
  let node = (await diagramInDb()).nodes.find((item) => item.key === "node-1");
  check("A symbol reference is saved with its path, lines and symbol", node.references.length === 1 && Object.entries({ path: "app/main.py", start_line: 3, end_line: 5, symbol: "app.main.upload" }).every(([name, value]) => node.references[0][name] === value));

  await page.getByRole("button", { name: "Add a code reference" }).click();
  await page.locator(".picker__files").getByRole("button", { name: "app/main.py" }).click();
  await page.getByLabel("First line").fill("1");
  await page.getByLabel("Last line").fill("99");
  await page.getByText("This file has 12 lines, so line 99 doesn't exist.").waitFor();
  check("A range past the end of the file is explained", true);
  check("An invalid range cannot be added", await page.getByRole("button", { name: "Add this reference" }).isDisabled());
  await page.getByLabel("First line").fill("5");
  await page.getByLabel("Last line").fill("2");
  await page.getByText("The last line can't come before the first line.").waitFor();
  check("A reversed range is explained", true);
  await page.getByLabel("Last line").fill("9");
  await page.getByRole("button", { name: "Add this reference" }).click();
  await waitSaved(page);
  node = (await diagramInDb()).nodes.find((item) => item.key === "node-1");
  check("A typed range is saved without a symbol", node.references.length === 2 && node.references[1].start_line === 5 && node.references[1].end_line === 9 && !("symbol" in node.references[1]));

  await page.getByRole("button", { name: "Add a code reference" }).click();
  await page.locator(".picker__files").getByRole("button", { name: "app/main.py" }).click();
  await page.getByLabel("First line").fill("5");
  await page.getByLabel("Last line").fill("9");
  await page.getByRole("button", { name: "Add this reference" }).click();
  await page.getByText("This node already points at that code.").waitFor();
  check("Adding the same range twice is refused", true);
  await page.getByRole("button", { name: "Cancel" }).click();
  check("Cancel closes the picker", (await page.locator(".picker").count()) === 0);

  await page.getByRole("button", { name: /Remove the reference to app\/main\.py lines 5 to 9/ }).click();
  await waitSaved(page);
  node = (await diagramInDb()).nodes.find((item) => item.key === "node-1");
  check("A reference can be removed", node.references.length === 1);

  // Deleting a node removes its connections ---------------------------------------------------
  await page.getByRole("list", { name: "Nodes in this scene" }).getByRole("button", { name: /Cleaner/ }).click();
  await page.getByRole("button", { name: "Delete node", exact: true }).click();
  await page.getByRole("button", { name: "Keep it" }).click();
  check("Keep it cancels a node delete", (await diagramInDb()).nodes.length === 2);
  await page.getByRole("button", { name: "Delete node", exact: true }).click();
  await page.getByRole("button", { name: "Delete node and its connections" }).click();
  await waitSaved(page);
  diagram = await diagramInDb();
  check("Deleting a node also deletes its connections", diagram.nodes.length === 1 && diagram.edges.length === 0);

  // Reload keeps everything ---------------------------------------------------------------------
  await page.reload();
  await page.getByRole("button", { name: "Add a node" }).waitFor();
  check("After a reload the node and its reference are still there", (await page.locator(".react-flow__node").count()) === 1);
  await page.getByRole("list", { name: "Nodes in this scene" }).getByRole("button", { name: /Upload API/ }).click();
  check("The reference is listed after a reload", (await page.getByText("lines 3 to 5, app.main.upload").count()) === 1);

  // Missing scene ---------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}/scenes/nope`);
  await page.getByText("That scene isn't in this tour.").waitFor();
  check("An unknown scene says so and links back", (await page.getByRole("link", { name: "Back to the tour" }).count()) === 1);

  // Phone layout ----------------------------------------------------------------------------------
  const phone = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, storageState: await context.storageState() });
  const mobile = await phone.newPage();
  watch(mobile);
  await mobile.goto(`${APP}/tours/${tour.id}/scenes/scene-1`);
  await mobile.getByRole("button", { name: "Add a node" }).waitFor();
  await mobile.getByRole("list", { name: "Nodes in this scene" }).getByRole("button", { name: /Upload API/ }).click();
  await mobile.getByRole("button", { name: "Add a code reference" }).click();
  await mobile.locator(".picker__files").getByRole("button", { name: "README.md" }).click();
  await mobile.waitForTimeout(500);
  const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("No sideways scrolling on a 360px phone", overflow <= 0, `overflow ${overflow}px`);
  const small = await mobile.evaluate(() =>
    [...document.querySelectorAll(".scene-editor button, .scene-editor a, .scene-editor input:not([type=hidden]), .scene-editor select")]
      .filter((el) => el.offsetParent !== null && !el.closest(".visually-hidden") && !el.closest(".react-flow"))
      .map((el) => ({ name: (el.textContent?.trim() || el.getAttribute("aria-label") || el.id).slice(0, 24), height: Math.round(el.getBoundingClientRect().height) }))
      .filter((item) => item.height < 44),
  );
  check("Controls are at least 44px tall on a phone", small.length === 0, small.map((s) => `${s.name}:${s.height}`).join(", "));
  await phone.close();

  check("The browser console showed no errors", consoleErrors.length === 0, consoleErrors.slice(0, 2).join(" | "));
} catch (error) {
  check("Diagram test completed", false, String(error.message).split("\n")[0]);
} finally {
  await browser.close();
  if (storedDir) rmSync(storedDir, { recursive: true, force: true });
  let removed = 0;
  for (const address of emails) {
    const found = await admin.listUsers({ search: { field: "email", value: address } });
    for (const user of found.data?.users ?? []) {
      if (user.email === address) {
        await admin.deleteUser({ userId: user.id });
        removed += 1;
      }
    }
  }
  const failed = results.filter((result) => !result.pass).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed. Deleted ${removed} test users.`);
  process.exitCode = failed ? 1 : 0;
}
