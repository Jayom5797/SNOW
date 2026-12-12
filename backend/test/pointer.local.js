import { randomBytes } from "node:crypto";
// Browser test of the presenter's pointer, clicks and pen, LOCAL app only.
// Run with the local stack up (`aws amplifygen3 local run`):  npm run test:pointer -w backend
//
// The presenter records a scene while moving the mouse over the diagram, clicking, and drawing
// with the pen. The test checks what was stored, that the player replays it in step with the
// narration (also on the public page), that viewers can hide it, that turning it off records
// nothing, and who may read or write the stored events.
import { existsSync, readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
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
const KEY = "hpk_v1.local";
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
  const email = `pointer-${label}-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Pointer ${label}`, data: { emailVerified: true } });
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

const browser = await chromium.launch({ executablePath: chromePath, headless: true, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
try {
  const user = await makeUser("a");
  const stranger = await makeUser("b");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "pointer", github_name: `demo-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "d".repeat(40), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const content = { nodes: [{ key: "node-1", label: "Upload API", x: 0, y: 0, references: [] }, { key: "node-2", label: "Cleaner", x: 260, y: 0, references: [] }], edges: [{ key: "edge-1", from: "node-1", to: "node-2" }] };
  const diagram = must(await service.from("diagrams").insert({ owner_id: user.id, repository_id: repo.id, snapshot_id: snap.id, name: "Upload flow", content }).select("id").single(), "diagram");
  const tour = must(await service.from("tours").insert({ owner_id: user.id, repository_id: repo.id, title: "Pointer tour" }).select("id,slug").single(), "tour");
  const scene = (key, title) => ({ key, title, notes: "", recording: null, diagram_id: diagram.id, highlights: [] });
  must(await service.from("tour_drafts").insert({ tour_id: tour.id, owner_id: user.id, snapshot_id: snap.id, content: { schema: 2, scenes: [scene("scene-1", "Pointing"), scene("scene-2", "Without pointing")] } }), "draft");
  const rowFor = async (recordingId) => must(await service.from("recording_annotations").select("data").eq("recording_id", recordingId), "annotations");
  const recordingOf = async (key) => must(await service.from("tour_drafts").select("content").eq("tour_id", tour.id).single(), "draft").content.scenes.find((item) => item.key === key).recording;

  // Tall, so the whole diagram is on screen and the mouse can reach all of it.
  const context = await browser.newContext({ viewport: { width: 1280, height: 1600 }, permissions: ["microphone", "camera"] });
  const page = await context.newPage();
  const watch = (target) => {
    target.on("pageerror", (error) => consoleErrors.push(error.message));
    target.on("console", (message) => {
      if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
    });
  };
  watch(page);
  globalThis.__page = page;
  await signIn(page, user);

  // Recording with the pointer ------------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}/scenes/scene-1`);
  await page.getByRole("button", { name: "Confirm the diagram" }).click();
  await page.getByTestId("confirmed").waitFor();
  await page.getByRole("button", { name: "Turn on microphone", exact: true }).click();
  await page.getByRole("button", { name: "Start recording" }).waitFor();
  check("Pointing is offered, and on by default", await page.getByLabel(/Show viewers my mouse pointer/).isChecked());
  check("While not recording the sheet over the diagram lets the page scroll", (await page.getByTestId("capture").evaluate((el) => getComputedStyle(el).touchAction)) === "auto");
  await page.getByRole("button", { name: "Start recording" }).click();
  await page.getByRole("button", { name: "Stop recording" }).waitFor();
  check("The checkbox is locked while recording", await page.getByLabel(/Show viewers my mouse pointer/).isDisabled());
  const box = await page.getByTestId("capture").boundingBox();
  const at = (fx, fy) => [box.x + box.width * fx, box.y + box.height * fy];
  await page.mouse.move(...at(0.2, 0.3));
  await sleep(120);
  await page.mouse.move(...at(0.4, 0.4), { steps: 6 });
  await sleep(120);
  await page.mouse.move(...at(0.5, 0.5), { steps: 4 });
  await page.waitForSelector("[data-testid=capture] [data-testid=pointer]", { timeout: 3000 });
  check("While recording the presenter sees their own pointer on the diagram", true);
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForSelector("[data-testid=capture] [data-testid=click]", { timeout: 3000 });
  check("A click shows a ripple", true);
  await page.getByLabel("Pen", { exact: true }).check();
  // Choosing the pen can move the page, so measure the diagram again.
  const penBox = await page.getByTestId("capture").boundingBox();
  const penAt = (fx, fy) => [penBox.x + penBox.width * fx, penBox.y + penBox.height * fy];
  await page.mouse.move(...penAt(0.2, 0.7));
  await page.mouse.down();
  for (let step = 1; step <= 8; step += 1) {
    await page.mouse.move(...penAt(0.2 + step * 0.05, 0.7 + Math.sin(step) * 0.05), { steps: 2 });
    await sleep(40);
  }
  await page.waitForSelector("[data-testid=capture] [data-testid=stroke]", { timeout: 3000 });
  check("Drawing with the pen shows the stroke as it is drawn", true);
  await page.mouse.up();
  await sleep(600);
  await page.getByRole("button", { name: "Stop recording" }).click();
  await page.getByRole("button", { name: "Save this recording" }).waitFor();
  check("The take can be reviewed with the pointer and drawing replayed over it", (await page.getByTestId("annotations").count()) === 1);
  await page.getByRole("button", { name: "Save this recording" }).click();
  await page.getByTestId("existing-recording").waitFor({ timeout: 30000 });
  await waitSaved(page);
  const recording = await recordingOf("scene-1");
  const rows = await rowFor(recording.id);
  const events = rows[0]?.data.events ?? [];
  const moves = events.filter((event) => event[0] === "m");
  const clicks = events.filter((event) => event[0] === "c");
  const strokes = events.filter((event) => event[0] === "s");
  check("The events are stored with the recording: moves, one click, one stroke", rows.length === 1 && moves.length >= 3 && clicks.length === 1 && strokes.length === 1, `${moves.length} moves, ${clicks.length} clicks, ${strokes.length} strokes`);
  check("Positions are fractions of the stage, from 0 to 10000", events.every((event) => event[0] === "s" ? event[3].every((point) => point[1] >= 0 && point[1] <= 10000 && point[2] >= 0 && point[2] <= 10000) : event[2] >= 0 && event[2] <= 10000 && event[3] >= 0 && event[3] <= 10000));
  check("The click was where the mouse was: the middle of the diagram", Math.abs(clicks[0][2] - 5000) < 250 && Math.abs(clicks[0][3] - 5000) < 250, JSON.stringify(clicks[0]));
  check("The stroke has several points, in the pen colour", strokes[0][3].length >= 5 && strokes[0][2] === "#ff9a3d");
  check("Events are in time order, inside the recording", events.every((event, index) => index === 0 || event[1] >= events[index - 1][1]) && events[events.length - 1][1] <= recording.duration_ms + 1500);
  check("The data is small", JSON.stringify(rows[0].data).length < 20000, `${JSON.stringify(rows[0].data).length} bytes`);

  // Replay in the scene editor -----------------------------------------------------------------------------------------
  await page.reload();
  await page.getByTestId("existing-recording").waitFor();
  await page.getByRole("button", { name: "Play Recording" }).waitFor();
  // Play it: the ripple and the stroke appear at their moments, as the narration goes by.
  const clickTime = clicks[0][1];
  await page.getByRole("button", { name: "Play Recording" }).click();
  await page.waitForSelector("[data-testid=existing-recording] [data-testid=click]", { timeout: 9000 });
  check("Playing the saved recording shows the click ripple at its moment", true);
  await page.waitForSelector("[data-testid=existing-recording] [data-testid=stroke]", { timeout: 9000 });
  check("And the pen stroke, drawn as the narration goes by", true);
  await page.getByRole("button", { name: "Pause Recording" }).click().catch(() => {});
  await page.getByRole("button", { name: /Play Recording|Pause Recording/ }).waitFor();
  // Who may read or write the events -----------------------------------------------------------------------------------------
  const other = createClient(url, KEY);
  await other.auth.signIn.email({ email: stranger.email, password: stranger.password });
  check("Another user cannot read the events", (await other.from("recording_annotations").select("id").eq("recording_id", recording.id)).data.length === 0);
  const forged = await other.from("recording_annotations").insert({ recording_id: recording.id, data: { v: 1, events: [] } });
  check("Another user cannot add events to my recording", Boolean(forged.error), forged.error?.code);
  const mine = createClient(url, KEY);
  await mine.auth.signIn.email({ email: user.email, password: user.password });
  const twice = await mine.from("recording_annotations").insert({ recording_id: recording.id, data: { v: 1, events: [] } });
  check("A recording has only one set of events", Boolean(twice.error), twice.error?.code);
  const bad = await mine.from("recording_annotations").insert({ recording_id: (await recordingOf("scene-1")).id, data: { v: 1, events: "no" } });
  check("Events that are not a list are refused", Boolean(bad.error));
  const edit = await mine.from("recording_annotations").update({ data: { v: 1, events: [] } }).eq("recording_id", recording.id).select();
  check("Stored events can't be edited", Boolean(edit.error) || edit.data.length === 0);

  // Publishing carries them to viewers -------------------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}?panel=publish`);
  await page.getByRole("button", { name: "Publish version 1" }).waitFor();
  await waitSaved(page);
  await page.getByRole("button", { name: "Publish version 1" }).click();
  await page.getByTestId("publish-live").waitFor();
  const published = must(await service.from("tour_versions").select("content").eq("tour_id", tour.id).single(), "version").content;
  check("The published version holds a copy of the events", published.annotations?.[recording.id]?.events?.length === events.length);
  const visitorContext = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  const visitor = await visitorContext.newPage();
  watch(visitor);
  await visitor.goto(`${APP}/t/${tour.slug}?chapters=1`);
  await visitor.getByTestId("player").waitFor();
  await visitor.waitForFunction(() => document.querySelector("audio, video")?.readyState >= 1, null, { timeout: 15000 });
  await visitor.getByRole("button", { name: "Play", exact: true }).click();
  await visitor.waitForSelector("[data-testid=annotations] [data-testid=click]", { timeout: 9000 });
  check("A signed-out visitor sees the presenter's click on the public page", true);
  await visitor.getByRole("button", { name: "Presenter's pointer on" }).click();
  check("A viewer can hide the presenter's pointer", (await visitor.getByTestId("annotations").count()) === 0 && (await visitor.getByRole("button", { name: "Presenter's pointer off" }).count()) === 1);
  await visitor.getByRole("button", { name: "Presenter's pointer off" }).click();
  await visitor.waitForSelector("[data-testid=annotations]", { timeout: 4000 });
  check("And show it again", true);
  await visitorContext.close();

  // Pointing off records nothing ------------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}/scenes/scene-2`);
  await page.getByRole("button", { name: "Confirm the diagram" }).click();
  await page.getByTestId("confirmed").waitFor();
  await page.getByRole("button", { name: "Turn on microphone", exact: true }).click();
  await page.getByRole("button", { name: "Start recording" }).waitFor();
  await page.getByLabel(/Show viewers my mouse pointer/).uncheck();
  check("With pointing off there is no sheet over the diagram", (await page.getByTestId("capture").count()) === 0);
  await page.getByRole("button", { name: "Start recording" }).click();
  await sleep(1800);
  await page.getByRole("button", { name: "Stop recording" }).click();
  await page.getByRole("button", { name: "Save this recording" }).click();
  await page.getByTestId("existing-recording").waitFor({ timeout: 30000 });
  await waitSaved(page);
  const second = await recordingOf("scene-2");
  check("A take recorded with pointing off stores no events", (await rowFor(second.id)).length === 0);

  // Re-recording replaces the events ------------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}/scenes/scene-1`);
  await page.getByTestId("existing-recording").waitFor();
  await page.getByRole("button", { name: "Turn on microphone", exact: true }).click();
  await page.getByRole("button", { name: "Start recording" }).click();
  const fresh = await page.getByTestId("capture").boundingBox();
  await page.mouse.move(fresh.x + fresh.width * 0.3, fresh.y + fresh.height * 0.3);
  await sleep(900);
  await page.mouse.move(fresh.x + fresh.width * 0.6, fresh.y + fresh.height * 0.6, { steps: 5 });
  await sleep(600);
  await page.getByRole("button", { name: "Stop recording" }).click();
  await page.getByRole("button", { name: "Save this recording" }).click();
  await page.getByTestId("existing-recording").waitFor({ timeout: 30000 });
  await waitSaved(page);
  await sleep(800);
  const replaced = await recordingOf("scene-1");
  check("A new take has its own events", replaced.id !== recording.id && (await rowFor(replaced.id)).length === 1);
  check("The old take's live events are removed with its row, but the published version keeps its own copy", (await rowFor(recording.id)).length === 0 && must(await service.from("tour_versions").select("content").eq("tour_id", tour.id).single(), "version").content.annotations?.[recording.id]?.events?.length === events.length);

  check("The browser console showed no errors", consoleErrors.length === 0, consoleErrors.slice(0, 2).join(" | "));
} catch (error) {
  check("Pointer test completed", false, String(error.message).split("\n").slice(0, 3).join(" ").slice(0, 300));
  if (globalThis.__page && process.env.SHOTS_DIR) await globalThis.__page.screenshot({ path: `${process.env.SHOTS_DIR}/pointer-failure.png`, fullPage: true }).catch(() => {});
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
