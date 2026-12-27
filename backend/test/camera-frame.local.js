import { randomBytes } from "node:crypto";
// Browser test of the editable camera frame, LOCAL app only (Chrome's fake camera): the frame can be dragged and resized
// right on the Scene view's stage (Remotion), moved and sized with the keyboard, set with the Camera panel, undone in one step,
// and the tour's player shows it where it was put. Run with the local stack up:  node test/camera-frame.local.js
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
  const email = `camframe-${label}-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Camframe ${label}`, data: { emailVerified: true } });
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
const waitSaved = (page) => page.locator(".save-status", { hasText: "All changes saved" }).first().waitFor({ timeout: 20000 });

const browser = await chromium.launch({ executablePath: chromePath, headless: true, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
try {
  const user = await makeUser("a");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "camframe", github_name: `demo-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "e".repeat(40), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const diagram = must(
    await service.from("diagrams").insert({ owner_id: user.id, repository_id: repo.id, snapshot_id: snap.id, name: "Flow", content: { nodes: [{ key: "node-1", label: "Upload", x: 0, y: 0, references: [] }, { key: "node-2", label: "Clean", x: 260, y: 0, references: [] }], edges: [{ key: "edge-1", from: "node-1", to: "node-2" }] } }).select("id").single(),
    "diagram",
  );
  const tour = must(await service.from("tours").insert({ owner_id: user.id, repository_id: repo.id, title: "Frame tour" }).select("id").single(), "tour");
  const draft = must(await service.from("tour_drafts").insert({ tour_id: tour.id, owner_id: user.id, snapshot_id: snap.id, content: { schema: 2, scenes: [{ key: "scene-1", title: "Intro", notes: "", recording: null, diagram_id: diagram.id, highlights: [] }] } }).select("id").single(), "draft");
  const presenterInDb = async () => must(await service.from("tour_drafts").select("content").eq("id", draft.id).single(), "draft").content.scenes[0].presenter;

  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, permissions: ["microphone", "camera"] });
  const page = await context.newPage();
  globalThis.__page = page;
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
  });
  await signIn(page, user);

  // A scene recorded with the camera
  await page.goto(`${APP}/tours/${tour.id}/scenes/scene-1`);
  await page.getByRole("button", { name: "Confirm the diagram" }).click();
  await page.getByTestId("confirmed").waitFor();
  await page.getByLabel("Audio and camera").check();
  await page.getByRole("button", { name: "Turn on microphone and camera" }).click();
  await page.getByRole("button", { name: "Start recording" }).click();
  await sleep(2500);
  await page.getByRole("button", { name: "Stop recording" }).click();
  // Chrome's fake devices sometimes hand over an empty first take. The page says so and offers "Try again", which a person would press.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const saved = await page.getByRole("button", { name: "Save this recording" }).waitFor({ timeout: 8000 }).then(() => true).catch(() => false);
    if (saved) break;
    await page.getByRole("button", { name: "Try again" }).click();
    await page.getByRole("button", { name: "Start recording" }).click();
    await sleep(2500);
    await page.getByRole("button", { name: "Stop recording" }).click();
  }
  await page.getByRole("button", { name: "Save this recording" }).click();
  await page.getByTestId("existing-recording").waitFor({ timeout: 30000 });
  await waitSaved(page);

  await page.goto(`${APP}/tours/${tour.id}`);
  const monitor = page.getByTestId("remotion-stage");
  await monitor.waitFor({ timeout: 30000 });
  // The camera on the stage: the video's own frame, and the editor's box over it that takes the dragging.
  const face = page.getByTestId("so-face-camera");
  await face.waitFor({ timeout: 30000 });
  const stageBox = () => monitor.locator(".monitor__screen").boundingBox();

  check("The camera frame on the stage can be edited: it is a control with a name for screen readers", (await face.getAttribute("role")) === "button" && /^Your camera\./.test((await face.getAttribute("aria-label")) ?? "") && (await face.getAttribute("tabindex")) === "0");
  check("It starts in its corner and nothing is stored yet", (await presenterInDb()) === undefined);

  // Drag it
  const before = await face.boundingBox();
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width / 2 - 200, before.y + before.height / 2 - 120, { steps: 10 });
  await page.mouse.up();
  await waitSaved(page);
  const moved = await face.boundingBox();
  check("Dragging moves the frame", moved.x < before.x - 150 && moved.y < before.y - 90, `${Math.round(before.x)},${Math.round(before.y)} to ${Math.round(moved.x)},${Math.round(moved.y)}`);
  check("It did not change size when moved", Math.abs(moved.width - before.width) < 3);
  const placed = await presenterInDb();
  check("Its place is stored with the scene as fractions of the stage", Number.isInteger(placed?.x) && Number.isInteger(placed?.y) && Number.isInteger(placed?.w) && placed.w > 1000 && placed.x > 0);
  const stage = await stageBox();
  check("The stored place matches what is on screen", Math.abs(placed.x / 10000 - (moved.x - stage.x) / stage.width) < 0.01);

  // Resize it with the corner
  const handle = await page.getByTestId("so-handle").boundingBox();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2 + 70, handle.y + handle.height / 2 + 70, { steps: 8 });
  await page.mouse.up();
  await waitSaved(page);
  const grown = await face.boundingBox();
  check("Dragging the corner makes the frame bigger", grown.width > moved.width + 40, `${Math.round(moved.width)} to ${Math.round(grown.width)}`);
  check("Its top left corner stayed", Math.abs(grown.x - moved.x) < 3 && Math.abs(grown.y - moved.y) < 3);
  const wide = (await presenterInDb()).w;
  const handle2 = await page.getByTestId("so-handle").boundingBox();
  await page.mouse.move(handle2.x + handle2.width / 2, handle2.y + handle2.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle2.x + handle2.width / 2 - 140, handle2.y + handle2.height / 2 - 140, { steps: 8 });
  await page.mouse.up();
  await waitSaved(page);
  check("Dragging it back makes it smaller", (await presenterInDb()).w < wide);

  // The keyboard
  await face.focus();
  const x0 = (await presenterInDb()).x;
  await page.keyboard.press("ArrowRight");
  await waitSaved(page);
  check("The arrow keys move it one percent", (await presenterInDb()).x === x0 + 100);
  const w0 = (await presenterInDb()).w;
  await page.keyboard.press("Alt+ArrowRight");
  await waitSaved(page);
  check("Alt with an arrow key changes its size", (await presenterInDb()).w === w0 + 100);
  await page.keyboard.press("Home");
  await waitSaved(page);
  const home = await presenterInDb();
  check("Home puts it back in its corner", home.x === undefined && home.y === undefined && home.w === undefined);

  // The Camera panel
  await page.locator("details.rec-look > summary").click();
  await page.getByLabel("Camera size").fill("40");
  await waitSaved(page);
  const sized = await presenterInDb();
  check("The size slider sets the width in percent of the stage", sized.w === 4000 && Number.isInteger(sized.x));
  await page.getByLabel("Camera shape").selectOption("rectangle");
  await waitSaved(page);
  check("The shape can be changed", (await presenterInDb()).shape === "rectangle");
  await page.getByLabel("Camera position").selectOption("top-left");
  await waitSaved(page);
  const corner = await presenterInDb();
  check("Choosing a corner puts it back in a corner at about the size it had", corner.corner === "top-left" && corner.x === undefined && corner.size === "large", JSON.stringify(corner));
  await page.getByLabel("Mirror my picture").uncheck();
  await waitSaved(page);
  check("Mirror can be turned off", (await presenterInDb()).mirror === false);
  const drawn = await page.locator("[data-testid=remotion-stage] [data-face]").evaluate((element) => ({ radius: getComputedStyle(element).borderRadius, aspect: getComputedStyle(element).aspectRatio, flip: element.firstElementChild.style.transform }));
  check("The stage shows the picture as chosen: a rectangle, not mirrored", drawn.radius !== "50%" && /16 \/ 9|1.77/.test(drawn.aspect) && drawn.flip === "", JSON.stringify(drawn));

  // One undo takes back a whole drag
  const quiet = await presenterInDb();
  const box = await face.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 160, box.y + box.height / 2 + 100, { steps: 12 });
  await page.mouse.up();
  await waitSaved(page);
  check("A drag leaves the frame free", Number.isInteger((await presenterInDb()).x));
  await page.getByRole("button", { name: "Undo", exact: true }).first().click();
  await waitSaved(page);
  check("One undo takes the whole drag back", JSON.stringify(await presenterInDb()) === JSON.stringify(quiet));
  await page.getByRole("button", { name: "Redo", exact: true }).first().click();
  await waitSaved(page);

  // The tour's player shows it where it was put
  await page.goto(`${APP}/tours/${tour.id}/preview?chapters=1`);
  const playerFace = page.locator(".player__stage .stage__face");
  await playerFace.waitFor({ timeout: 20000 });
  check("The player draws the frame where it was put, and does not let a viewer move it", /(left: [\d.]+%|inset: [\d.]+% auto auto [\d.]+%)/.test((await playerFace.getAttribute("style")) ?? "") && (await playerFace.getAttribute("role")) === null, `${await playerFace.getAttribute("style")} | ${JSON.stringify(await presenterInDb())}`);

  // Phone
  const phone = await browser.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true });
  const mobile = await phone.newPage();
  await signIn(mobile, user);
  await mobile.goto(`${APP}/tours/${tour.id}`);
  await mobile.getByTestId("remotion-stage").waitFor({ timeout: 30000 });
  const summary = await mobile.locator("details.rec-look > summary").boundingBox();
  check("On a phone the Camera panel button is at least 44 px tall", summary.height >= 43.5, `${summary.height}px`);
  check("On a phone nothing scrolls sideways", (await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 1);
  await phone.close();
  check("No script errors in the browser", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "));
} catch (error) {
  console.error(error);
  check("The test ran to the end", false, String(error.message ?? error).slice(0, 200));
  if (globalThis.__page && process.env.SHOTS_DIR) await globalThis.__page.screenshot({ path: `${process.env.SHOTS_DIR}/camera-frame-failure.png`, fullPage: true }).catch(() => {});
} finally {
  await browser.close();
  for (const user of users) await admin.deleteUser({ userId: user.id }).catch(() => {});
}
const failed = results.filter((item) => !item.pass);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
