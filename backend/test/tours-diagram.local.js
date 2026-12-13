import { randomBytes } from "node:crypto";
// Browser test of the diagram library, the scene's diagram choice, the diagram editor and the
// code reference picker, LOCAL app only.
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
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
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
const typeNew = async (page, name) => {
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Create diagram" }).click();
  await page.waitForURL(/\/diagrams\/[0-9a-f-]{36}$/);
};
const waitSaved = (page) => page.locator(".save-status", { hasText: "All changes saved" }).waitFor();
const MAIN_PY = ["import os", "", "def upload(path):", "    data = open(path).read()", "    return clean(data)", "", "class Cleaner:", "    def run(self, rows):", "        return [r.strip() for r in rows]", "", "VALUE = 1", ""].join("\n");

const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  const user = await makeUser("a");
  const other = await makeUser("b");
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
  const scene = (key, title) => ({ key, title, notes: "", recording: null, diagram_id: null, highlights: [] });
  const draft = must(
    await service.from("tour_drafts").insert({ tour_id: tour.id, owner_id: user.id, snapshot_id: snap.id, content: { schema: 2, scenes: [scene("scene-1", "Upload"), scene("scene-2", "Cleaning")] } }).select("id").single(),
    "draft",
  );
  const scenesInDb = async () => must(await service.from("tour_drafts").select("content").eq("id", draft.id).single(), "draft").content.scenes;
  const libraryInDb = async () => must(await service.from("diagrams").select("id,name,content,revision").eq("repository_id", repo.id).order("created_at"), "diagrams");
  let diagramId = null;
  const diagramInDb = async () => (await libraryInDb()).find((item) => item.id === diagramId).content;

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

  // Choosing a diagram for a scene -------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}`);
  await page.getByText("No diagram yet").first().waitFor();
  check("A scene with no diagram says so in the tour", true);
  await page.getByRole("link", { name: "Choose the diagram of Upload" }).click();
  await page.waitForURL(`**/tours/${tour.id}/scenes/scene-1`);
  await page.getByText("This scene has no diagram yet.").waitFor();
  check("The scene page links from the tour and explains the empty state", true);
  const foot = page.getByTestId("scene-foot");
  check("The scene page ends with Back to the editor and Next scene", (await foot.getByRole("link", { name: "Back to the editor" }).count()) === 1 && (await foot.getByRole("link", { name: /^Next scene/ }).count()) === 1 && (await foot.getByRole("link", { name: "Previous scene" }).count()) === 0);
  await foot.getByRole("link", { name: /^Next scene/ }).click();
  await page.waitForURL(`**/tours/${tour.id}/scenes/scene-2`);
  await page.getByTestId("scene-foot").getByRole("link", { name: "Previous scene" }).waitFor({ timeout: 10000 });
  check("Next scene opens the next scene", (await page.getByTestId("scene-foot").getByRole("link", { name: "Previous scene" }).count()) === 1);
  await page.getByTestId("scene-foot").getByRole("link", { name: "Previous scene" }).click();
  await page.waitForURL(`**/tours/${tour.id}/scenes/scene-1`);
  await page.getByText("This scene has no diagram yet.").waitFor();
  check("With an empty library there is no picker, only a way to draw a new diagram", (await page.getByLabel("Use a diagram from your library").count()) === 0 && (await page.getByLabel("Draw a new diagram for this scene").count()) === 1);
  await page.getByLabel("Draw a new diagram for this scene").fill("Upload flow");
  await page.getByRole("button", { name: "Create diagram" }).click();
  await page.getByTestId("current-diagram").waitFor();
  await waitSaved(page);
  let library = await libraryInDb();
  diagramId = library[0]?.id;
  check("Creating a diagram for the scene adds it to the library", library.length === 1 && library[0].name === "Upload flow");
  check("The scene now points at it", (await scenesInDb())[0].diagram_id === diagramId);
  check("The scene page says it is used only in this scene", (await page.getByTestId("current-diagram").innerText()).includes("Used only in this scene."));
  await page.getByRole("link", { name: "Edit diagram" }).click();
  await page.waitForURL((address) => address.pathname === `/diagrams/${diagramId}`);
  await page.getByRole("button", { name: "Add a node" }).waitFor();
  check("Edit diagram opens the library diagram", true);
  check("The editor shows the diagram's name, repository and commit", (await page.getByLabel("Diagram name").inputValue()) === "Upload flow" && (await page.locator(".editor__about").innerText()).includes(`diagram/demo-${run}`));
  check("The editor says it is used in 1 scene", (await page.getByTestId("usage").innerText()).includes("Used in 1 scene."));
  await page.getByText("Nothing here yet.").waitFor();
  check("An empty diagram says so", true);

  // Adding and naming nodes ------------------------------------------------------------------
  await page.getByRole("button", { name: "Add a node" }).click();
  await page.getByLabel("Node name").fill("Upload API");
  await page.getByRole("button", { name: "Add a node" }).click();
  await page.getByLabel("Node name").fill("Cleaner");
  await waitSaved(page);
  let diagram = await diagramInDb();
  check("Two nodes were saved with their names", diagram.nodes.map((node) => node.label).join("|") === "Upload API|Cleaner");
  check("The canvas draws both nodes", (await page.locator(".react-flow__node").count()) === 2);
  check("The node list shows both", (await page.getByRole("list", { name: "Nodes in this diagram" }).locator("li").count()) === 2);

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
  // Grab the box near its top edge: a connection that is drawn across the middle of a box can sit above it.
  await page.mouse.move(box.x + box.width / 2, box.y + 5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + 5 + 50, { steps: 8 });
  await page.mouse.up();
  await waitSaved(page);
  const after = (await diagramInDb()).nodes.find((node) => node.key === "node-1");
  check("Dragging a node saves its new position", after.x !== before.x || after.y !== before.y, `${before.x},${before.y} to ${after.x},${after.y}`);

  // Code references through the picker --------------------------------------------------------
  await page.getByRole("list", { name: "Nodes in this diagram" }).getByRole("button", { name: /Upload API/ }).click();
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
  await page.getByRole("list", { name: "Nodes in this diagram" }).getByRole("button", { name: /Cleaner/ }).click();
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
  await page.getByRole("list", { name: "Nodes in this diagram" }).getByRole("button", { name: /Upload API/ }).click();
  check("The reference is listed after a reload", (await page.getByText("lines 3 to 5, app.main.upload").count()) === 1);

  // Renaming ------------------------------------------------------------------------------------
  await page.getByLabel("Diagram name").fill("Upload and cleaning flow");
  await page.getByRole("button", { name: "Save name" }).click();
  await page.getByText("Name saved.").waitFor();
  check("The diagram can be renamed", (await libraryInDb())[0].name === "Upload and cleaning flow");
  const revisionBefore = (await libraryInDb())[0].revision;
  await page.getByRole("list", { name: "Nodes in this diagram" }).getByRole("button", { name: /Upload API/ }).click();
  await page.getByLabel("Node name").fill("Upload API 2");
  await waitSaved(page);
  check("Saving after a rename still works", (await libraryInDb())[0].revision > revisionBefore);

  // Reusing a diagram in another scene -------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}/scenes/scene-2`);
  await page.getByLabel("Use a diagram from your library").selectOption(diagramId);
  await page.getByRole("button", { name: "Use this diagram" }).click();
  await page.getByTestId("current-diagram").waitFor();
  await waitSaved(page);
  check("A second scene can use the same diagram without drawing it again", (await scenesInDb())[1].diagram_id === diagramId && (await libraryInDb()).length === 1);
  await page.getByText("Used in 2 scenes, so changes to it apply to all of them.").waitFor();
  check("The scene page says it is shared by 2 scenes", true);
  await page.goto(`${APP}/diagrams/${diagramId}`);
  await page.getByTestId("usage").waitFor();
  check("The editor warns that changes apply to every scene", (await page.getByTestId("usage").innerText()).includes("Used in 2 scenes. Changes here apply to every scene that uses it."));
  await page.goto(`${APP}/tours/${tour.id}`);
  await page.getByText(/Upload and cleaning flow, 1 node, 0 connections/).first().waitFor();
  check("The tour lists the diagram name on each scene that uses it", (await page.getByText(/Upload and cleaning flow, 1 node/).count()) === 2);

  // A private copy for one scene --------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}/scenes/scene-2`);
  await page.getByRole("button", { name: "Make a copy for this scene" }).click();
  await page.waitForFunction(() => document.querySelector("[data-testid=current-diagram]")?.innerText.includes("(Cleaning)"));
  await waitSaved(page);
  library = await libraryInDb();
  const scenes = await scenesInDb();
  check("Make a copy creates a second library diagram with the same content", library.length === 2 && JSON.stringify(library[0].content) === JSON.stringify(library[1].content));
  check("Only the second scene moved to the copy", scenes[0].diagram_id === diagramId && scenes[1].diagram_id === library[1].id && scenes[1].diagram_id !== diagramId);
  check("The copy keeps the code references", library[1].content.nodes[0].references.length === 1);
  const copyId = library[1].id;
  await page.getByRole("button", { name: "Remove from this scene" }).click();
  await waitSaved(page);
  check("Remove from this scene unsets the diagram but keeps it in the library", (await scenesInDb())[1].diagram_id === null && (await libraryInDb()).length === 2);

  // The library page -------------------------------------------------------------------------------------
  await page.goto(`${APP}/diagrams`);
  await page.waitForURL("**/diagrams");
  await page.getByText("2 diagrams").first().waitFor();
  check("The library lists both diagrams", (await page.locator(".tour-row").count()) === 2);
  await page.getByRole("button", { name: "Delete Upload and cleaning flow", exact: true }).click();
  await page.getByText("This diagram is used in 1 scene.").waitFor();
  check("A diagram that a scene uses cannot be deleted, and the page says where to go", (await libraryInDb()).length === 2);
  await page.getByRole("button", { name: /^Delete Upload and cleaning flow \(Cleaning\)$/ }).click();
  await page.getByRole("button", { name: "Keep it" }).click();
  check("Keep it cancels a diagram delete", (await libraryInDb()).length === 2);
  await page.getByRole("button", { name: /^Delete Upload and cleaning flow \(Cleaning\)$/ }).click();
  await page.getByRole("button", { name: "Delete diagram" }).click();
  await page.getByText("1 diagram", { exact: true }).first().waitFor();
  check("An unused diagram can be deleted", (await libraryInDb()).length === 1);
  await page.getByRole("button", { name: "Copy Upload and cleaning flow" }).click();
  await page.waitForURL(/\/diagrams\/[0-9a-f-]{36}$/);
  await page.getByRole("button", { name: "Add a node" }).waitFor();
  check("Copy in the library duplicates the diagram and opens it", (await libraryInDb()).length === 2 && (await page.getByLabel("Diagram name").inputValue()) === "Upload and cleaning flow copy");
  check("A copy made in the library is not used by any scene", (await page.locator(".editor__about").innerText()).includes("Not used in any scene yet."));
  await page.goto(`${APP}/diagrams`);
  await typeNew(page, "Second diagram");
  check("A diagram can be created from the library page", (await libraryInDb()).some((item) => item.name === "Second diagram"));

  // Missing things --------------------------------------------------------------------------------------
  await page.goto(`${APP}/diagrams/00000000-0000-4000-8000-000000000000`);
  await page.getByText("That diagram wasn't found.").waitFor();
  check("An unknown diagram says so and links back", (await page.getByRole("link", { name: "Back to your diagrams" }).count()) === 1);
  await page.goto(`${APP}/tours/${tour.id}/scenes/nope`);
  await page.getByText("That scene isn't in this tour.").waitFor();
  check("An unknown scene says so and links back", (await page.getByRole("link", { name: "Back to the tour" }).count()) === 1);

  // Another user cannot see these diagrams ---------------------------------------------------------------
  const stranger = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const strangerPage = await stranger.newPage();
  watch(strangerPage);
  await signIn(strangerPage, other);
  await strangerPage.goto(`${APP}/diagrams/${diagramId}`);
  await strangerPage.getByText("That diagram wasn't found.").waitFor();
  check("Another user cannot open the diagram", true);
  await strangerPage.goto(`${APP}/diagrams`);
  await strangerPage.getByText("You haven't made a diagram yet.").waitFor();
  check("Another user's library is empty", true);
  await stranger.close();

  // Phone layout ----------------------------------------------------------------------------------
  const phone = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, storageState: await context.storageState() });
  const mobile = await phone.newPage();
  watch(mobile);
  await mobile.goto(`${APP}/diagrams/${diagramId}`);
  await mobile.getByRole("button", { name: "Add a node" }).waitFor();
  await mobile.getByRole("list", { name: "Nodes in this diagram" }).getByRole("button", { name: /Upload API/ }).click();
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
