import { randomBytes } from "node:crypto";
// Browser test of the tour board, LOCAL app only: scenes as cards in the order they play, joined by lines; selecting,
// opening, reordering by drag and by keyboard (one undo step), an empty tour, and that the choice is remembered.
// Run with the local stack up:  node test/board.local.js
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
  const email = `board-${label}-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Board ${label}`, data: { emailVerified: true } });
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
const node = (key, label, x, y, references = []) => ({ key, label, x, y, references });

const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  const user = await makeUser("a");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "board", github_name: `demo-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "c".repeat(40), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const diagram = must(
    await service.from("diagrams").insert({ owner_id: user.id, repository_id: repo.id, snapshot_id: snap.id, name: "Upload flow", content: { nodes: [node("n1", "Upload API", 0, 0, [{ path: "app/main.py", start_line: 3, end_line: 5 }]), node("n2", "Cleaner", 240, 0)], edges: [{ key: "e1", from: "n1", to: "n2", label: "rows" }] } }).select("id").single(),
    "diagram",
  );
  const tour = must(await service.from("tours").insert({ owner_id: user.id, repository_id: repo.id, title: "Board tour" }).select("id").single(), "tour");
  const recording = must(await service.from("recordings").insert({ owner_id: user.id, tour_id: tour.id, scene_key: "scene-1", kind: "audio", mime: "audio/webm", status: "ready", size_bytes: 1000, duration_ms: 23000 }).select("id").single(), "recording");
  must(await service.from("transcripts").insert({ owner_id: user.id, recording_id: recording.id, engine: "local-test", words: [{ w: "The", s: 0, e: 100 }], segments: [{ start_ms: 0, end_ms: 2000, text: "The upload arrives at the API and is queued." }] }), "transcript");
  const scene = (key, title, extra = {}) => ({ key, title, notes: "", recording: null, diagram_id: null, highlights: [], ...extra });
  const scenes = [
    scene("scene-1", "The upload arrives", { diagram_id: diagram.id, recording: { id: recording.id, kind: "audio", duration_ms: 23000 } }),
    scene("scene-2", "The background pipeline", { diagram_id: diagram.id }),
    scene("scene-3", "Why it is built this way", { duration_ms: 5000, layers: [{ key: "layer-1", kind: "text", text: "One request, one job", x: 1000, y: 4000, w: 6000, size: "large", style: "plain" }] }),
    scene("scene-4", "Reading the results"),
    scene("scene-5", "Wrap up"),
  ];
  const draft = must(await service.from("tour_drafts").insert({ tour_id: tour.id, owner_id: user.id, snapshot_id: snap.id, content: { schema: 2, scenes } }).select("id").single(), "draft");
  const emptyTour = must(await service.from("tours").insert({ owner_id: user.id, repository_id: repo.id, title: "Empty board tour" }).select("id").single(), "empty tour");
  must(await service.from("tour_drafts").insert({ tour_id: emptyTour.id, owner_id: user.id, snapshot_id: snap.id, content: { schema: 2, scenes: [] } }), "empty draft");
  const order = async () => must(await service.from("tour_drafts").select("content").eq("id", draft.id).single(), "draft").content.scenes.map((item) => item.key).join(",");

  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await context.newPage();
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
  });
  await signIn(page, user);
  await page.goto(`${APP}/tours/${tour.id}`);
  await page.getByTestId("studio-stage").waitFor();
  const cards = page.getByTestId("board-card");
  const cardKeys = async () => page.locator("[data-testid=board-card]").evaluateAll((items) => items.map((item) => item.getAttribute("data-key")));
  const settle = () => page.waitForTimeout(500);

  // Opening the board ------------------------------------------------------------------------------------------------------------
  const rail = page.getByRole("navigation", { name: "Editor sections" }).getByRole("button", { name: "Board" });
  check("The editor has a Board button in its side rail, off at first", (await rail.getAttribute("aria-pressed")) === "false" && (await page.getByTestId("board").count()) === 0);
  await rail.click();
  await page.getByTestId("board").waitFor();
  await cards.first().waitFor();
  await settle();
  check("The board replaces the stage and shows one card per scene, in order", (await page.getByTestId("studio-stage").count()) === 0 && (await cardKeys()).join() === "scene-1,scene-2,scene-3,scene-4,scene-5");
  check("The Board button is now pressed", (await rail.getAttribute("aria-pressed")) === "true");
  check("A line joins each card to the next, which is the playing order", (await page.locator(".board .react-flow__edge").count()) === 4);
  const first = cards.nth(0);
  check("A card shows its number, title, diagram picture and how it sounds", /1/.test(await first.innerText()) && /The upload arrives/.test(await first.innerText()) && /Recorded, 23 s/.test(await first.innerText()) && (await first.locator("svg.board-card__diagram rect").count()) === 2);
  check("A box that points at code is drawn differently in the picture", (await first.locator('rect[data-code="true"]').count()) === 1);
  check("A recorded card shows the first words said", /The upload arrives at the API/.test(await first.innerText()));
  check("A card with no recording says so", /Not recorded/.test(await cards.nth(3).innerText()) && /No diagram/.test(await cards.nth(3).innerText()));
  check("A text card shows its text and its length", /One request, one job/.test(await cards.nth(2).innerText()) && /Card, 5 s/.test(await cards.nth(2).innerText()));
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/board.png` });

  // Selecting and opening -----------------------------------------------------------------------------------------------------------
  await cards.nth(1).click();
  check("Clicking a card selects that scene", (await cards.nth(1).getAttribute("data-selected")) === "true" && (await cards.nth(0).getAttribute("data-selected")) === "false");
  check("The side panel follows the selected scene", /For scene: The background pipeline/.test(await page.getByRole("complementary", { name: "Suggestions and publishing" }).innerText()));
  await cards.nth(1).dblclick();
  await page.getByTestId("studio-stage").waitFor();
  check("Double-clicking opens the scene on the stage", (await page.getByTestId("board").count()) === 0 && /2\. The background pipeline/.test(await page.getByTestId("studio-stage").innerText()));
  await rail.click();
  await page.getByTestId("board").waitFor();
  await settle();

  // Reordering by drag ------------------------------------------------------------------------------------------------------------------
  const from = await cards.nth(0).boundingBox();
  const to = await cards.nth(2).boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + 20, { steps: 12 });
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector("[data-testid=board-card]")?.getAttribute("data-key") === "scene-2", null, { timeout: 15000 });
  await settle();
  check("Dragging card 1 onto the third place moves the scene there", (await cardKeys()).join() === "scene-2,scene-3,scene-1,scene-4,scene-5");
  let saved = false;
  for (let i = 0; i < 40 && !saved; i += 1) {
    saved = (await order()) === "scene-2,scene-3,scene-1,scene-4,scene-5";
    if (!saved) await page.waitForTimeout(500);
  }
  check("The new order is saved with the tour", saved, await order());
  const rows = await page.locator(".studio-left .scene-row input[type=text]").evaluateAll((items) => items.map((item) => item.value));
  check("The scene list on the left shows the same order", rows.length === 5 && /The background pipeline/.test(rows[0]) && /The upload arrives/.test(rows[2]), `${rows.length} rows: ${rows.join(" | ")}`);
  await page.getByRole("button", { name: "Undo", exact: true }).first().click();
  await settle();
  check("One undo puts the order back", (await cardKeys()).join() === "scene-1,scene-2,scene-3,scene-4,scene-5");
  const dropped = await cards.nth(3).boundingBox();
  await page.mouse.move(dropped.x + dropped.width / 2, dropped.y + 20);
  await page.mouse.down();
  await page.mouse.move(dropped.x + dropped.width / 2 + 30, dropped.y + 40, { steps: 5 });
  await page.mouse.up();
  await settle();
  check("A card dropped back near its own place stays where it was", (await cardKeys()).join() === "scene-1,scene-2,scene-3,scene-4,scene-5");

  // Keyboard -----------------------------------------------------------------------------------------------------------------------------------------
  await cards.nth(0).focus();
  await page.keyboard.press("Alt+ArrowRight");
  await settle();
  check("Alt and the right arrow moves the focused card one place later", (await cardKeys()).join() === "scene-2,scene-1,scene-3,scene-4,scene-5");
  await page.keyboard.press("Alt+ArrowLeft");
  await settle();
  check("Alt and the left arrow moves it back", (await cardKeys()).join() === "scene-1,scene-2,scene-3,scene-4,scene-5");
  await cards.nth(3).focus();
  await page.keyboard.press("Enter");
  await page.getByTestId("studio-stage").waitFor();
  check("Enter on a card opens that scene on the stage", /4\. Reading the results/.test(await page.getByTestId("studio-stage").innerText()));

  // Remembered -------------------------------------------------------------------------------------------------------------------------------------------
  await rail.click();
  await page.getByTestId("board").waitFor();
  await page.reload();
  await page.getByTestId("board").waitFor({ timeout: 20000 });
  check("After a reload the board is still open", (await page.getByTestId("board").count()) === 1);
  await page.getByRole("button", { name: "Fit all" }).click();
  check("Fit all and the zoom buttons are there", (await page.locator(".board .react-flow__controls-zoomin").count()) === 1);
  await rail.click();
  await page.getByTestId("studio-stage").waitFor();
  check("The Board button turns it off again", (await page.getByTestId("board").count()) === 0);

  // A tour with no scenes ----------------------------------------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${emptyTour.id}`);
  await rail.click();
  await page.getByTestId("board-empty").waitFor();
  check("A tour with no scenes says so and offers the first one", /no scenes yet/.test(await page.getByTestId("board-empty").innerText()));
  await page.getByRole("button", { name: "Add the first scene" }).click();
  await cards.first().waitFor();
  check("Adding a scene puts its card on the board", (await cards.count()) === 1);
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
