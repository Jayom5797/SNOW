import { randomBytes } from "node:crypto";
// Browser test of the highlight editor and the tour player, LOCAL app only.
// Run with the local stack up (`aws amplifygen3 local run`):  npm run test:player -w backend
//
// Chrome runs with a fake microphone and camera. The test records two real takes through the
// scene page (audio for scene 1, camera for scene 2), adds highlights with the editor, then
// watches the tour in the player: highlights, captions, transcript, scene navigation, the
// keyboard, speed, automatic next scene, and a 360px phone. It deletes everything it made.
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

  // Two real takes ----------------------------------------------------------------------------------------
  await recordScene(page, tour.id, "scene-1", { camera: false, ms: 4200 });
  await recordScene(page, tour.id, "scene-2", { camera: true, ms: 3000 });
  check("Two takes were recorded through the scene page", (await sceneInDb("scene-1")).recording?.kind === "audio" && (await sceneInDb("scene-2")).recording?.kind === "video");

  // The highlight editor --------------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}/scenes/scene-1`);
  await page.getByRole("heading", { name: "Highlights", exact: true }).waitFor();
  check("The highlight editor appears once a scene has a recording", (await page.getByTestId("highlight-list").count()) === 0 && (await page.getByText("None yet.").count()) === 1);
  await page.getByRole("button", { name: "Add highlight" }).click();
  await page.getByText("Choose at least one part of the diagram to point at.").waitFor();
  check("A highlight with nothing chosen is refused", true);
  await page.getByLabel("At (minutes:seconds)").fill("abc");
  await page.getByLabel("Upload API", { exact: true }).check();
  await page.getByRole("button", { name: "Add highlight" }).click();
  await page.getByText(/Type a time like 0:12/).waitFor();
  check("A time that isn't a time is explained", true);
  await page.getByLabel("At (minutes:seconds)").fill("2:30");
  await page.getByRole("button", { name: "Add highlight" }).click();
  await page.getByText("That time is after the end of the recording.").waitFor();
  check("A time after the end of the recording is refused", true);
  await page.getByLabel("At (minutes:seconds)").fill("0");
  await page.getByRole("button", { name: "Add highlight" }).click();
  await page.getByTestId("highlight-list").waitFor();
  await page.getByLabel("At (minutes:seconds)").fill("1.5");
  await page.getByLabel("Cleaner", { exact: true }).check();
  await page.getByLabel("Upload API to Cleaner (rows)").check();
  await page.getByRole("button", { name: "Add highlight" }).click();
  await page.getByLabel("At (minutes:seconds)").fill("3");
  await page.getByLabel("Upload API", { exact: true }).check();
  await page.getByRole("button", { name: "Add highlight" }).click();
  await page.locator("[data-testid=highlight-list] li").nth(2).waitFor();
  await page.getByRole("button", { name: "Remove the highlight at 0:03" }).click();
  await waitSaved(page);
  const saved = (await sceneInDb("scene-1")).highlights;
  check("Highlights are saved in time order, and one can be removed", saved.length === 2 && saved[0].at_ms === 0 && saved[1].at_ms === 1500 && saved[1].nodes.join() === "node-2" && saved[1].edges.join() === "edge-1", JSON.stringify(saved));
  await page.getByRole("button", { name: "Play Recording" }).click();
  await sleep(1900);
  const litInEditor = await page.locator(".diagram-preview .node-on").count();
  check("While the recording plays in the editor, the highlighted part stands out", litInEditor === 1);
  await page.getByRole("button", { name: "Pause Recording" }).click();
  await page.getByLabel("At (minutes:seconds)").fill("");
  await page.getByLabel("Upload API", { exact: true }).check();
  await page.getByRole("button", { name: /Use the current time/ }).click();
  check("Use the current time fills in where the recording is", /^\d+\.\d$/.test(await page.getByLabel("At (minutes:seconds)").inputValue()));

  // The player --------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}`);
  await page.getByRole("link", { name: "Preview the tour" }).click();
  await page.waitForURL((address) => /^\/tours\/[^/]+\/preview$/.test(address.pathname));
  // The preview opens on the video as the export draws it (Remotion); the interactive player is one link away.
  await page.getByTestId("video-preview").waitFor({ timeout: 60000 });
  check("The tour page links to a preview, and it opens on the video", (await page.getByTestId("player").count()) === 0);
  await page.getByTestId("open-interactive").click();
  await page.getByTestId("player").waitFor();
  check("The interactive player is one link away", /player=1/.test(page.url()));

  // The preview plays the tour as ONE video: no chapters, one progress bar, a way back to the editor ----------------------------
  check("The preview shows no scene list and no Previous or Next scene", (await page.locator(".player__scenes").count()) === 0 && (await page.getByRole("button", { name: "Previous scene" }).count()) === 0 && (await page.getByRole("button", { name: "Next scene" }).count()) === 0);
  check("The scene announcement is there for screen readers but not drawn", (await page.getByTestId("scene-announce").innerText()).startsWith("Scene 1 of 3") && (await page.getByTestId("scene-announce").boundingBox().then((box) => !box || box.width <= 2)));
  await page.locator(".player__transcript button").first().waitFor();
  const wholeTime = await page.getByTestId("time").innerText();
  const [, wholeTotal] = wholeTime.split(" / ");
  check("The clock shows the length of the whole tour, not of one scene", wholeTotal !== "0:00" && Number(wholeTotal.split(":")[1]) >= 3, wholeTime);
  check("The preview has Edit this part and Back to the editor", (await page.getByTestId("player-edit").getAttribute("href")) === `/tours/${tour.id}?scene=scene-1` && (await page.getByTestId("player-back").getAttribute("href")) === `/tours/${tour.id}`);
  const seekMax = Number(await page.locator("#player-seek").getAttribute("max"));
  await page.locator("#player-seek").fill(String(Math.round(seekMax * 0.55)));
  await page.waitForFunction(() => /^Scene [23] of 3/.test(document.querySelector("[data-testid=scene-announce]")?.textContent ?? ""), null, { timeout: 15000 });
  check("Moving the one progress bar into the tour changes scene without any scene buttons", /^Scene [23] of 3/.test(await page.getByTestId("scene-announce").innerText()));
  await page.getByTestId("player-edit").click();
  await page.waitForURL(/\/tours\/[^/?]+\?scene=scene-[23]/);
  const wantedScene = Number(new URL(page.url()).searchParams.get("scene").split("-")[1]);
  await page.locator('.studio-left .scene-row[data-selected="true"] .scene-row__number').waitFor();
  check("Edit this part opens the studio on the scene being watched", Number(await page.locator('.studio-left .scene-row[data-selected="true"] .scene-row__number').innerText()) === wantedScene, `scene ${wantedScene}`);
  await page.goto(`${APP}/tours/${tour.id}/preview?chapters=1`);
  await page.getByTestId("player").waitFor();
  check("The player says which scene it is on", (await page.getByTestId("scene-announce").innerText()) === "Scene 1 of 3: Upload");
  check("The scene list names every scene", (await page.locator(".player__scenes button").count()) === 3);
  await page.locator(".player__transcript button").first().waitFor();
  await page.waitForFunction(() => document.querySelector("audio")?.readyState >= 1);
  check("The transcript is listed for the scene", (await page.locator(".player__transcript button").count()) >= 2);
  check("Before play the highlight set for 0:00 already points at Upload API", (await page.locator(".diagram-preview .node-on").count()) === 1 && (await page.locator(".diagram-preview .node-on").innerText()).includes("Upload API"));
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".diagram-preview .node-on") !== null, null, { timeout: 5000 });
  check("At the start the first highlight points at Upload API", (await page.locator(".diagram-preview .node-on").innerText()).includes("Upload API") && (await page.locator(".diagram-preview .node-dim").innerText()).includes("Cleaner"));
  check("A caption shows the line being spoken", (await page.getByTestId("caption").count()) === 1 && (await page.getByTestId("caption").innerText()).length > 3);
  check("The spoken transcript line is marked", (await page.locator('.player__transcript [aria-current="true"]').count()) === 1);
  await page.waitForFunction(() => document.querySelector(".diagram-preview .node-on")?.textContent?.includes("Cleaner"), null, { timeout: 5000 });
  check("At 1.5 seconds the highlight moves to Cleaner and its connection", (await page.locator(".diagram-preview .edge-on").count()) === 1);
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  check("Pause stops playback", (await page.evaluate(() => document.querySelector("audio").paused)) === true);

  // Seeking and the keyboard ------------------------------------------------------------------------------------------
  const lines = page.locator(".player__transcript button");
  const lastLine = lines.last();
  await lastLine.click();
  await sleep(300);
  const afterSeek = await page.evaluate(() => document.querySelector("audio").currentTime);
  check("Clicking a transcript line jumps there", afterSeek > 0.5, `currentTime ${afterSeek.toFixed(2)}`);
  await page.locator(".player__stage").focus();
  await page.keyboard.press("Space");
  await sleep(300);
  check("Space plays from the keyboard", (await page.evaluate(() => !document.querySelector("audio").paused)) === true);
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowLeft");
  await sleep(200);
  const back = await page.evaluate(() => document.querySelector("audio").currentTime);
  check("The left arrow skips back 5 seconds", back < afterSeek, `${afterSeek.toFixed(2)} to ${back.toFixed(2)}`);
  await page.keyboard.press("ArrowRight");
  await sleep(200);
  check("The right arrow skips ahead", (await page.evaluate(() => document.querySelector("audio").currentTime)) > back);
  await page.keyboard.press("c");
  check("C turns captions off", (await page.getByTestId("caption").count()) === 0 && (await page.getByRole("button", { name: "Captions off" }).count()) === 1);
  await page.keyboard.press("c");
  await page.getByLabel("Speed").selectOption("1.5");
  check("Speed changes the playback rate", (await page.evaluate(() => document.querySelector("audio").playbackRate)) === 1.5);
  await page.getByLabel("Speed").selectOption("1");

  // Scenes ---------------------------------------------------------------------------------------------------------------
  await page.locator(".player__stage").focus();
  await page.keyboard.press("n");
  await page.getByText("Scene 2 of 3: Cleaning").waitFor();
  await page.locator(".stage__face video").waitFor();
  check("N moves to the next scene, which shows the camera face in its layout", (await page.locator(".stage__face--round.stage__face--bottom-right").count()) === 1);
  await page.waitForFunction(() => document.querySelector("video")?.readyState >= 1);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await sleep(600);
  check("A camera scene plays", (await page.evaluate(() => !document.querySelector("video").paused)) === true);
  await page.getByRole("button", { name: "Previous scene" }).click();
  await page.getByText("Scene 1 of 3: Upload").waitFor();
  check("Previous scene goes back, and keeps playing", true);
  // Let the first scene end by itself: the next one should start.
  await page.waitForFunction(() => document.querySelector("audio") !== null);
  await page.evaluate(() => {
    const audio = document.querySelector("audio");
    audio.currentTime = Math.max(0, audio.duration - 1);
    audio.play();
  });
  await page.getByText("Scene 2 of 3: Cleaning").waitFor({ timeout: 8000 });
  await page.waitForFunction(() => document.querySelector("video") && !document.querySelector("video").paused, null, { timeout: 8000 });
  check("When a scene ends the next one starts by itself", true);
  await page.locator(".player__scenes button").nth(2).click();
  await page.getByText("This scene has no narration. Use Next scene to continue.").waitFor();
  check("A scene with no narration says so, and cannot be played", (await page.getByRole("button", { name: "Play", exact: true }).isDisabled()) && (await page.getByRole("button", { name: "Next scene" }).isDisabled()));
  await page.locator(".player__scenes button").first().click();
  await page.getByText("Scene 1 of 3: Upload").waitFor();

  // The code inspector ---------------------------------------------------------------------------------------------------
  await page.getByRole("button", { name: "Previous scene" }).click().catch(() => {});
  await page.getByText("Scene 1 of 3: Upload").waitFor();
  const codeButtons = page.locator(".player__code button");
  await codeButtons.first().waitFor();
  check("The player lists the nodes that have code, with how many references each", (await codeButtons.allInnerTexts()).join(" | ").replace(/\s+/g, " ") === "Upload API 2 references | Cleaner 2 references");
  check("Nothing is open before the viewer asks", (await page.getByTestId("inspector").count()) === 0);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await codeButtons.first().click();
  const inspector = page.getByTestId("inspector");
  await inspector.waitFor();
  check("Choosing a node opens the inspector docked beside the player", (await inspector.getAttribute("data-mode")) === "docked" && (await page.locator(".player__side [data-testid=inspector]").count()) === 1);
  await page.getByText("def upload(path):").first().waitFor();
  check("It shows the referenced file with exactly the referenced lines marked", (await page.locator(".inspector .code-line[data-active='true']").count()) === 3);
  check("It says which reference this is", (await page.getByTestId("inspector-position").innerText()) === "1 of 2");
  check("The narration keeps playing while the code is open", (await page.evaluate(() => !document.querySelector("audio").paused)) === true);
  await page.getByRole("button", { name: "Next code reference" }).click();
  await page.getByText("def clean(data):").first().waitFor();
  check("Next shows the node's second reference", (await page.getByTestId("inspector-position").innerText()) === "2 of 2");
  await page.getByRole("button", { name: "Next code reference" }).click();
  check("Next wraps around to the first", (await page.getByTestId("inspector-position").innerText()) === "1 of 2");
  await page.getByRole("button", { name: "Previous code reference" }).click();
  await page.getByRole("button", { name: "Float" }).click();
  check("Float turns it into a window over the page", (await inspector.getAttribute("data-mode")) === "floating" && (await inspector.evaluate((el) => getComputedStyle(el).position)) === "fixed");
  const first = await inspector.boundingBox();
  const bar = page.locator(".inspector__bar");
  const barBox = await bar.boundingBox();
  await page.mouse.move(barBox.x + 40, barBox.y + 12);
  await page.mouse.down();
  await page.mouse.move(barBox.x - 160, barBox.y - 100, { steps: 8 });
  await page.mouse.up();
  const moved = await inspector.boundingBox();
  check("The window can be dragged by its title bar", Math.abs(moved.x - first.x) > 100 && moved.y < first.y - 60, `${first.x},${first.y} to ${moved.x},${moved.y}`);
  const grip = await page.locator(".inspector__grip").boundingBox();
  await page.mouse.move(grip.x + 10, grip.y + 10);
  await page.mouse.down();
  await page.mouse.move(grip.x + 90, grip.y + 70, { steps: 8 });
  await page.mouse.up();
  const resized = await inspector.boundingBox();
  check("The window can be resized by its corner", resized.width > moved.width + 40 && resized.height > moved.height + 30, `${moved.width}x${moved.height} to ${resized.width}x${resized.height}`);
  await page.locator(".inspector__bar h3").focus();
  await page.keyboard.press("ArrowLeft");
  const nudged = await inspector.boundingBox();
  check("The arrow keys move the window from the keyboard", Math.abs(nudged.x - (resized.x - 16)) <= 1, `${resized.x} to ${nudged.x}`);
  await page.keyboard.press("Shift+ArrowDown");
  check("Shift with the arrows resizes it", (await inspector.boundingBox()).height > nudged.height + 10);
  const remembered = await inspector.boundingBox();
  await page.getByRole("button", { name: "Maximize" }).click();
  const big = await inspector.boundingBox();
  check("Maximize fills nearly the whole screen", big.width > 1200 && big.height > 940, `${big.width}x${big.height}`);
  await page.getByRole("button", { name: "Float" }).click();
  const placed = await inspector.boundingBox();
  check("Going back to a window keeps its place and size", Math.abs(placed.x - remembered.x) <= 1 && Math.abs(placed.width - remembered.width) <= 1, `${JSON.stringify(remembered)} vs ${JSON.stringify(placed)}`);
  await page.keyboard.press("Escape");
  await inspector.waitFor({ state: "detached" });
  check("Escape closes it, and focus returns to the button that opened it", (await page.evaluate(() => document.activeElement?.textContent ?? "")).includes("Upload API"), await page.evaluate(() => document.activeElement?.tagName + ":" + (document.activeElement?.textContent ?? "").slice(0, 40)));
  // A node with a reference to a file that isn't in the commit.
  await page.locator(".diagram-preview .react-flow__node", { hasText: "Cleaner" }).click();
  await inspector.waitFor();
  await page.getByText("def run(self, rows):").first().waitFor();
  check("Clicking a node in the diagram opens its code, at the saved mode", (await inspector.getAttribute("data-mode")) === "floating" && (await page.locator(".inspector .code-line[data-active='true']").count()) === 3);
  await page.getByRole("button", { name: "Next code reference" }).click();
  await page.getByText(/gone\/missing\.py isn't in the imported commit/).waitFor();
  check("A reference to a file that isn't in the commit is explained, not hidden", true);
  // Coming back later: the same mode, place, and reference.
  await page.getByRole("button", { name: "Close the code inspector" }).click();
  await page.reload();
  await page.getByTestId("player").waitFor();
  await page.locator(".player__code button").nth(1).click();
  await inspector.waitFor();
  check("Reopening the same node resumes where the viewer left off", (await inspector.getAttribute("data-mode")) === "floating" && (await page.getByTestId("inspector-position").innerText()) === "2 of 2");
  const resumed = await inspector.boundingBox();
  check("The window comes back in the same place and size", Math.abs(resumed.x - placed.x) <= 2 && Math.abs(resumed.width - placed.width) <= 2);
  // The floating window sits over the scene list, so choose the scene from the keyboard.
  await page.locator(".player__scenes button").nth(2).focus();
  await page.keyboard.press("Enter");
  await page.getByText("Scene 3 of 3: No narration").waitFor();
  await page.getByTestId("inspector").waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
  check("Moving to a scene without that node closes the inspector", (await page.getByTestId("inspector").count()) === 0);
  await page.locator(".player__scenes button").first().click();
  await page.getByText("Scene 1 of 3: Upload").waitFor();

  // Empty tour, missing tour, other user ---------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${emptyTour.id}/preview?chapters=1`);
  await page.getByText("This tour has no scenes yet.").waitFor();
  check("A tour with no scenes says so", true);
  const outsider = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const outsiderPage = await outsider.newPage();
  watch(outsiderPage);
  await signIn(outsiderPage, stranger);
  await outsiderPage.goto(`${APP}/tours/${tour.id}/preview?chapters=1`);
  await outsiderPage.getByText("That tour wasn't found.").waitFor();
  check("Another user cannot preview my tour", true);
  await outsider.close();

  // Phone ----------------------------------------------------------------------------------------------------------------------
  const phone = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, permissions: ["microphone", "camera"], storageState: await context.storageState() });
  const mobile = await phone.newPage();
  watch(mobile);
  await mobile.goto(`${APP}/tours/${tour.id}/preview?chapters=1`);
  await mobile.getByTestId("player").waitFor();
  await mobile.locator(".player__transcript button").first().waitFor();
  await mobile.waitForTimeout(500);
  const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("No sideways scrolling on a 360px phone", overflow <= 0, `overflow ${overflow}px`);
  await mobile.locator(".player__code button").first().click();
  const sheet = mobile.getByTestId("inspector");
  await sheet.waitFor();
  await mobile.getByText("def upload(path):").first().waitFor();
  const sheetBox = await sheet.boundingBox();
  check("On a phone the inspector is a sheet along the bottom edge", (await sheet.getAttribute("data-mode")) === "sheet" && sheetBox.width >= 359 && sheetBox.y + sheetBox.height >= 739, JSON.stringify(sheetBox));
  await mobile.getByRole("button", { name: "Taller" }).click();
  await mobile.waitForTimeout(200);
  check("Taller makes the sheet bigger", (await sheet.boundingBox()).height > sheetBox.height + 100);
  const sheetSmall = await mobile.evaluate(() => [...document.querySelectorAll("[data-testid=inspector] button")].filter((el) => el.offsetParent !== null).map((el) => ({ name: el.textContent.trim(), height: Math.round(el.getBoundingClientRect().height) })).filter((item) => item.height < 44));
  check("The sheet's buttons are at least 44px tall", sheetSmall.length === 0, sheetSmall.map((s) => `${s.name}:${s.height}`).join(", "));
  check("The sheet adds no sideways scrolling", (await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0);
  await mobile.getByRole("button", { name: "Close the code inspector" }).click();
  const small = await mobile.evaluate(() =>
    [...document.querySelectorAll(".player button, .player select, .player label.player__check, .player input:not([type=hidden]):not([type=checkbox]):not([type=radio])")]
      .filter((el) => el.offsetParent !== null && !el.closest(".visually-hidden") && !el.closest(".react-flow"))
      .map((el) => ({ name: (el.textContent?.trim() || el.getAttribute("aria-label") || el.id).slice(0, 24), height: Math.round(el.getBoundingClientRect().height) }))
      .filter((item) => item.height < 44),
  );
  check("Controls are at least 44px tall on a phone", small.length === 0, small.map((s) => `${s.name}:${s.height}`).join(", "));
  await phone.close();

  check("The browser console showed no errors", consoleErrors.length === 0, consoleErrors.slice(0, 2).join(" | "));
} catch (error) {
  check("Player test completed", false, String(error.message).split("\n").slice(0, 3).join(" ").slice(0, 300));
  if (globalThis.__page && process.env.SHOTS_DIR) await globalThis.__page.screenshot({ path: `${process.env.SHOTS_DIR}/player-failure.png`, fullPage: true }).catch(() => {});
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
