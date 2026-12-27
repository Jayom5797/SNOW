import { randomBytes } from "node:crypto";
// Browser test of pictures and text laid over a scene, LOCAL app only: add by button, drop and paste,
// drag and resize, opacity, the time window, reorder, delete and undo, the Media lane on the timeline,
// publishing, and a signed-out visitor seeing the layers. Run with the local stack up:
//   node test/layers.local.js
import { existsSync, readFileSync } from "node:fs";
import { makePng } from "./png.js";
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

const PNG_A = makePng(24, 16, [200, 60, 40]);
const PNG_B = makePng(16, 16, [40, 120, 200]);

async function makeUser(label) {
  const email = `layers-${label}-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Layers ${label}`, data: { emailVerified: true } });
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

async function recordScene(page, tourId, sceneKey, ms) {
  await page.goto(`${APP}/tours/${tourId}/scenes/${sceneKey}`);
  await page.getByRole("button", { name: "Confirm the diagram" }).click();
  await page.getByTestId("confirmed").waitFor();
  await page.getByRole("button", { name: "Turn on microphone", exact: true }).click();
  await page.getByRole("button", { name: "Start recording" }).click();
  await sleep(ms);
  await page.getByRole("button", { name: "Stop recording" }).click();
  await page.getByRole("button", { name: "Save this recording" }).click();
  await page.getByTestId("existing-recording").waitFor({ timeout: 30000 });
  await waitSaved(page);
  await page.locator("[data-testid=transcript] textarea").first().waitFor({ timeout: 30000 });
}

const browser = await chromium.launch({ executablePath: chromePath, headless: true, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
try {
  const user = await makeUser("a");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "layers", github_name: `demo-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "e".repeat(40), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const diagram = must(
    await service.from("diagrams").insert({ owner_id: user.id, repository_id: repo.id, snapshot_id: snap.id, name: "Flow", content: { nodes: [{ key: "node-1", label: "Upload", x: 0, y: 0, references: [] }, { key: "node-2", label: "Clean", x: 260, y: 0, references: [] }], edges: [{ key: "edge-1", from: "node-1", to: "node-2" }] } }).select("id").single(),
    "diagram",
  );
  const tour = must(await service.from("tours").insert({ owner_id: user.id, repository_id: repo.id, title: "Layer tour" }).select("id,slug").single(), "tour");
  const scene = (key, title) => ({ key, title, notes: "", recording: null, diagram_id: diagram.id, highlights: [] });
  const draft = must(await service.from("tour_drafts").insert({ tour_id: tour.id, owner_id: user.id, snapshot_id: snap.id, content: { schema: 2, scenes: [scene("scene-1", "Intro"), scene("scene-2", "Second"), { ...scene("scene-3", "Closing"), diagram_id: null }] } }).select("id").single(), "draft");
  const layersInDb = async () => (must(await service.from("tour_drafts").select("content").eq("id", draft.id).single(), "draft").content.scenes.find((item) => item.key === "scene-1").layers ?? []);

  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, permissions: ["microphone", "camera"] });
  await context.addInitScript(() => window.localStorage.setItem("snow.studio.monitor", "edit"));
  const page = await context.newPage();
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
  });
  await signIn(page, user);

  // A take gives the scene a time line to put layers on.
  await recordScene(page, tour.id, "scene-1", 2500);
  await page.goto(`${APP}/tours/${tour.id}`);
  const stage = page.getByTestId("studio-stage");
  await stage.waitFor();
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=studio-stage] .react-flow__node").length === 2);

  // Add a picture with the button ------------------------------------------------------------------------
  const chooser = page.getByLabel("Choose pictures to add");
  await chooser.setInputFiles({ name: "red-box.png", mimeType: "image/png", buffer: PNG_A });
  const picture = stage.locator(".layer[data-kind=image]").first();
  await picture.waitFor({ timeout: 20000 });
  await page.waitForFunction(() => {
    const img = document.querySelector("[data-testid=studio-stage] [data-kind=image] img");
    return img && img.complete && img.naturalWidth === 24;
  }, null, { timeout: 20000 });
  check("Adding a picture draws it on the stage from its stored file", (await picture.locator("img").count()) === 1);
  check("The new picture is selected and its inspector is open", (await page.getByRole("region", { name: "Picture" }).count()) === 1 && (await picture.getAttribute("data-selected")) === "true");
  check("Its description starts from the file name", (await page.getByLabel("Picture description").inputValue()) === "red box");
  await waitSaved(page);
  let layers = await layersInDb();
  check("The draft stores one image layer pointing at the stored file", layers.length === 1 && layers[0].kind === "image" && /^[0-9a-f-]{36}$/.test(layers[0].asset));
  const asset = must(await service.from("recordings").select("kind,mime,status").eq("id", layers[0].asset).single(), "asset row");
  check("That file is a ready image", asset.kind === "image" && asset.mime === "image/png" && asset.status === "ready");

  // A wrong file is refused with a message ----------------------------------------------------------------
  await chooser.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
  await sleep(500);
  check("A text file is refused and no layer is added", (await stage.locator(".layer").count()) === 1);

  // Drag and resize ----------------------------------------------------------------------------------------
  await picture.scrollIntoViewIfNeeded();
  const before = layers[0];
  let box = await picture.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 + 40, { steps: 6 });
  await page.mouse.up();
  await waitSaved(page);
  layers = await layersInDb();
  check("Dragging a picture moves it right and down", layers[0].x > before.x && layers[0].y > before.y, `${before.x},${before.y} to ${layers[0].x},${layers[0].y}`);
  box = await picture.boundingBox();
  const handle = page.getByTestId("layer-handle");
  const hb = await handle.boundingBox();
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb.x + hb.width / 2 + 80, hb.y + hb.height / 2 + 10, { steps: 6 });
  await page.mouse.up();
  await waitSaved(page);
  const widened = (await layersInDb())[0];
  check("Dragging the corner handle makes the picture wider", widened.w > layers[0].w, `${layers[0].w} to ${widened.w}`);

  // Keyboard: arrows move, Alt + arrows resize ------------------------------------------------------------
  await picture.focus();
  const beforeKeys = widened;
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Alt+ArrowRight");
  await waitSaved(page);
  const afterKeys = (await layersInDb())[0];
  check("Arrow keys move a picture and Alt with an arrow resizes it", afterKeys.x < beforeKeys.x && afterKeys.w > beforeKeys.w);

  // Opacity, description ----------------------------------------------------------------------------------
  await page.getByLabel("Picture description").fill("A red box");
  await page.getByLabel("Opacity").fill("50");
  await waitSaved(page);
  const edited = (await layersInDb())[0];
  check("Description and opacity are saved", edited.alt === "A red box" && edited.opacity === 50);
  check("The stage draws the picture at half opacity", Math.abs(Number(await picture.evaluate((element) => getComputedStyle(element).opacity)) - 0.5) < 0.05);

  // Text layer ----------------------------------------------------------------------------------------------
  await page.getByRole("button", { name: "Add text" }).click();
  const text = stage.locator(".layer[data-kind=text]").first();
  await text.waitFor();
  await page.getByRole("textbox", { name: "Text", exact: true }).fill("One upload, five steps");
  await page.getByLabel("Text style").selectOption("pill");
  await page.getByLabel("Text size").selectOption("large");
  await waitSaved(page);
  layers = await layersInDb();
  const textLayer = layers.find((item) => item.kind === "text");
  check("A text layer keeps its words, style and size", textLayer?.text === "One upload, five steps" && textLayer.style === "pill" && textLayer.size === "large");
  check("The stage shows the words in the chosen style", (await text.innerText()).includes("One upload, five steps") && (await text.locator(".layer__text").getAttribute("data-style")) === "pill");

  // Time window ----------------------------------------------------------------------------------------------
  check("A new layer shows for the whole scene", (await page.getByTestId("layer-when").innerText()) === "all scene");
  const ruler = page.getByTestId("timeline-ruler");
  const rb = await ruler.boundingBox();
  await page.mouse.click(rb.x + 120, rb.y + rb.height / 2);
  await page.getByRole("button", { name: "From here" }).click();
  await waitSaved(page);
  const timed = (await layersInDb()).find((item) => item.kind === "text");
  check("From here starts the layer at the playhead", typeof timed.start_ms === "number" && timed.start_ms > 0, `${timed.start_ms} ms`);
  check("The inspector says when it shows", /^from /.test(await page.getByTestId("layer-when").innerText()));
  await page.getByRole("button", { name: "All scene" }).click();
  await waitSaved(page);
  const untimed = (await layersInDb()).find((item) => item.kind === "text");
  check("All scene removes the time window", untimed.start_ms === undefined && untimed.end_ms === undefined);

  // Media lane -------------------------------------------------------------------------------------------------
  check("The timeline's Media lane shows a chip for each layer", (await page.getByTestId("media-chip").count()) === 2);

  // Order, delete, undo ----------------------------------------------------------------------------------------
  await page.getByRole("button", { name: "Send back" }).click();
  await waitSaved(page);
  layers = await layersInDb();
  check("Send back puts the text layer under the picture", layers[0].kind === "text" && layers[1].kind === "image");
  // At the bottom of the front group, Send back moves the layer behind the diagram.
  await page.getByRole("button", { name: "Send back" }).click();
  await waitSaved(page);
  layers = await layersInDb();
  const sentBehind = layers.find((item) => item.kind === "text");
  check("Send back at the bottom puts the layer behind the diagram", sentBehind.behind === true);
  check("The inspector says where the layer sits", /Behind the diagram/.test(await page.getByTestId("layer-position").innerText()));
  await page.getByRole("button", { name: "Scene", exact: true }).click();
  await page.getByTestId("remotion-stage").waitFor();
  await page.waitForTimeout(600);
  const underneath = await page.evaluate((key) => {
    const stage = document.querySelector("[data-testid=remotion-stage]");
    const layer = stage.querySelector(`[data-layer-key="${key}"]`);
    const diagram = stage.querySelector("[data-diagram-fit]");
    return Boolean(layer && diagram && layer.compareDocumentPosition(diagram) & Node.DOCUMENT_POSITION_FOLLOWING);
  }, sentBehind.key);
  check("The scene draws a layer that is behind the diagram under the diagram", underneath);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("button", { name: "Bring forward" }).click();
  await waitSaved(page);
  check("Bring forward brings it back in front", (await layersInDb()).find((item) => item.kind === "text").behind === undefined);
  await page.getByRole("button", { name: "Delete text" }).click();
  await waitSaved(page);
  check("Delete removes the layer", (await layersInDb()).length === 1 && (await page.getByTestId("media-chip").count()) === 1);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Undo/ }).first().click();
  await waitSaved(page);
  check("Undo brings the layer back", (await layersInDb()).length === 2);
  const fileStillThere = must(await service.from("recordings").select("id").eq("id", layers.find((item) => item.kind === "image").asset).single(), "file row");
  check("Removing a layer never deletes its stored file", Boolean(fileStillThere.id));

  // Drop a second picture on the stage ---------------------------------------------------------------------------
  await page.evaluate(async (bytes) => {
    const target = document.querySelector("[data-testid=studio-stage] .stage__viewport");
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array(bytes)], "blue-box.png", { type: "image/png" }));
    for (const type of ["dragenter", "dragover", "drop"]) target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer }));
  }, [...PNG_B]);
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=studio-stage] [data-kind=image]").length === 2, null, { timeout: 20000 });
  await waitSaved(page);
  check("Dropping a picture on the stage adds it", (await layersInDb()).filter((item) => item.kind === "image").length === 2);


  // Templates: a card scene with no diagram ------------------------------------------------------------------------
  await page.locator(".studio-left .scene-row").nth(2).locator(".scene-row__number").click();
  await page.getByText("This scene has no diagram yet.").waitFor();
  await page.getByLabel("Add a template").selectOption("end");
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=studio-stage] .layer[data-kind=text]").length === 3);
  await waitSaved(page);
  const closing = must(await service.from("tour_drafts").select("content").eq("id", draft.id).single(), "draft").content.scenes.find((item) => item.key === "scene-3");
  check("The End card template adds three text layers to the scene", closing.layers?.length === 3 && closing.layers.every((item) => item.kind === "text"));
  check("The title is centered and large", closing.layers[0].align === "center" && closing.layers[0].size === "large");
  check("The first layer is selected, ready to type over", (await page.getByRole("textbox", { name: "Text", exact: true }).inputValue()) === "Project name");
  check("The stage draws the text centered", (await stage.locator(".layer[data-kind=text]").first().getAttribute("data-align")) === "center");
  await page.getByRole("textbox", { name: "Text", exact: true }).fill("SNOW");
  await page.getByLabel("Text alignment").selectOption("right");
  await waitSaved(page);
  const edited2 = must(await service.from("tour_drafts").select("content").eq("id", draft.id).single(), "draft").content.scenes.find((item) => item.key === "scene-3").layers[0];
  check("A template's text can be changed like any other layer", edited2.text === "SNOW" && edited2.align === "right");
  await page.getByLabel("Text alignment").selectOption("left");
  await waitSaved(page);
  const leftAgain = must(await service.from("tour_drafts").select("content").eq("id", draft.id).single(), "draft").content.scenes.find((item) => item.key === "scene-3").layers[0];
  check("Left alignment stores nothing", leftAgain.align === undefined);
  await stage.screenshot({ path: process.env.SHOTS_DIR ? `${process.env.SHOTS_DIR}/end-card.png` : undefined }).catch(() => {});
  // Publish and look as a stranger -------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}?panel=publish`);
  check("A text card with no diagram gets no warning about a missing diagram", !/"Closing" has no diagram/.test(await page.locator("body").innerText()));
  await page.getByRole("button", { name: "Publish version 1" }).click();
  await page.getByTestId("publish-live").waitFor();
  const versions = must(await service.from("tour_versions").select("content").eq("tour_id", tour.id), "versions");
  const published = versions[0].content;
  const layersPublished = (published.tour.scenes[0].layers ?? []).length;
  check("The published version carries the layers", layersPublished === 3, `${layersPublished}`);
  check("The published version carries the picture facts", Object.values(published.recordings ?? {}).some((item) => item.kind === "image") || (published.recordings ?? []).some?.((item) => item.kind === "image"));

  const visitorContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const visit = await visitorContext.newPage();
  visit.on("pageerror", (error) => consoleErrors.push(error.message));
  await visit.goto(`${APP}/t/${tour.slug}?chapters=1`);
  await visit.getByTestId("layers").waitFor({ timeout: 20000 });
  await visit.waitForFunction(() => [...document.querySelectorAll("[data-testid=layers] img")].length >= 2 && [...document.querySelectorAll("[data-testid=layers] img")].every((img) => img.complete && img.naturalWidth > 0), null, { timeout: 20000 });
  check("A signed-out visitor sees the pictures", (await visit.locator("[data-testid=layers] img").count()) === 2);
  check("A signed-out visitor sees the text", (await visit.getByTestId("layers").innerText()).includes("One upload, five steps"));
  check("The visitor cannot drag or select layers", (await visit.getByTestId("layers").getAttribute("data-editable")) === "false");
  check("The visitor's picture has its description as alt text", (await visit.locator("[data-testid=layers] img").first().getAttribute("alt")) !== null);

  // Edit after publishing: the viewer keeps the version they were given ------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}`);
  await page.getByTestId("studio-stage").waitFor();
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=studio-stage] [data-kind=text]").length === 1);
  await page.locator("[data-testid=studio-stage] [data-kind=text]").first().click();
  await page.getByRole("button", { name: "Delete text" }).click();
  await waitSaved(page);
  await visit.reload();
  await visit.getByTestId("layers").waitFor({ timeout: 20000 });
  check("Deleting a layer in the draft does not change the published version", (await visit.getByTestId("layers").innerText()).includes("One upload, five steps"));

  // Phone ------------------------------------------------------------------------------------------------------------------
  const phone = await browser.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true });
  const mobile = await phone.newPage();
  mobile.on("pageerror", (error) => consoleErrors.push(error.message));
  await signIn(mobile, user);
  await mobile.goto(`${APP}/tours/${tour.id}`);
  await mobile.getByTestId("studio-stage").waitFor();
  await mobile.getByRole("button", { name: "Add text" }).waitFor();
  const small = [];
  for (const name of ["Add image", "Add text"]) {
    const b = await mobile.getByRole("button", { name }).boundingBox();
    if (!b || b.height < 43.5) small.push(`${name} ${b?.height}`);
  }
  check("On a phone the add buttons are at least 44 px tall", small.length === 0, small.join(", "));
  const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("On a phone the page does not scroll sideways", overflow <= 1, `${overflow}px`);
  await phone.close();
  await visitorContext.close();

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
