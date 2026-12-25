// Dev tool: drives "Design this scene" on the DEPLOYED preview site in a real browser, the way a creator would (task 50). It makes a temporary
// user with a tour that has one built scene and a picture the user owns, signs in, opens the studio, presses Design this scene, waits for the
// real worker (Kimi and the checker Lambda), looks at the designed scene in the sandboxed iframe, reloads the page to prove the tour saved
// through the data API's firewall, switches back to the simple version, and opens the player. Then it deletes the user.
// A run costs a few cents of credit-covered Bedrock plus a minute of checker time.
//   AWS_PROFILE=snow node worker/scripts/try-design-browser.mjs <site-url> <backend-url> <bucket> [out-dir]
import { existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";
import { createDataClient, must } from "../src/data.js";

const [site, backendUrl, bucket, outArg = "../video/spike/runs/design-browser"] = process.argv.slice(2);
if (!site?.startsWith("https://") || !backendUrl?.startsWith("https://") || !bucket) throw new Error("Usage: node worker/scripts/try-design-browser.mjs <site url> <backend url> <bucket> [out dir]");
if (new URL(site).hostname === "snow.amplify.app" && process.env.ALLOW_PRODUCTION !== "1") throw new Error("Refusing to run against production. Set ALLOW_PRODUCTION=1 to run it (one real model call, a temporary user that is deleted).");
process.env.AWS_REGION ??= "us-east-1";
const { chromium } = createRequire(import.meta.url)("playwright-core");
const { PNG } = await import("../../exporter/node_modules/pngjs/lib/png.js");
const out = resolve(outArg);
mkdirSync(out, { recursive: true });
const chromePath = [process.env.CHROME_PATH, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe", "/usr/bin/google-chrome"].find((candidate) => candidate && existsSync(candidate));
if (!chromePath) throw new Error("Chrome was not found. Set CHROME_PATH to its executable.");
const admin = createServerAdmin({ baseUrl: `${backendUrl}/auth`, awsCredentialsProvider: fromNodeProviderChain() });
const client = createDataClient(backendUrl);
const s3 = new S3Client({ region: "us-east-1" });
const started = Date.now();
const since = () => `${((Date.now() - started) / 1000).toFixed(0).padStart(4)} s`;
const results = [];
const check = (name, pass, detail = "") => {
  results.push({ name, pass });
  console.log(`${since()}  ${pass ? "PASS" : "FAIL"}  ${name}${detail && !pass ? `  (${String(detail).slice(0, 300)})` : ""}`);
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const text = (t, y, extra = {}) => ({ key: `t${y}`, kind: "text", text: t, x: 1000, y, w: 6000, size: "medium", style: "plain", ...extra });
let userId;
let browser;
try {
  const email = `design-browser-${Date.now()}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const created = await admin.createUser({ email, password, name: "Design browser", data: { emailVerified: true } });
  if (created.error) throw new Error(`createUser: ${created.error.message}`);
  userId = (created.data.user ?? created.data).id;
  // A picture the user owns, a repository, a snapshot and a tour with one built scene and one plain scene.
  const picture = new PNG({ width: 354, height: 442 });
  for (let i = 0; i < picture.data.length; i += 4) [picture.data[i], picture.data[i + 1], picture.data[i + 2], picture.data[i + 3]] = [200, 40, 160, 255];
  const bytes = PNG.sync.write(picture);
  const assetId = randomUUID();
  await s3.send(new PutObjectCommand({ Bucket: bucket, Key: `recordings/${userId}/${assetId}`, Body: bytes, ContentType: "image/png" }));
  const repo = must(await client.from("repositories").insert({ owner_id: userId, github_owner: "trial", github_name: `design-${Date.now()}` }).select("id").single(), "repo");
  const snap = must(await client.from("snapshots").insert({ repository_id: repo.id, owner_id: userId, commit_sha: "d".repeat(40), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const tour = must(await client.from("tours").insert({ owner_id: userId, repository_id: repo.id, title: "Design browser trial" }).select("id").single(), "tour");
  must(await client.from("recordings").insert({ id: assetId, owner_id: userId, tour_id: tour.id, scene_key: "scene-1", kind: "image", mime: "image/png", status: "ready", size_bytes: bytes.length, duration_ms: 0 }), "picture row");
  const built = {
    key: "scene-1",
    title: "A brain MRI answer",
    notes: "The module answers with Glioma and says how sure it is.",
    recording: null,
    diagram_id: null,
    highlights: [],
    duration_ms: 10000,
    layers: [
      text("Glioma, 99.08% sure", 500, { size: "large" }),
      { key: "p1", kind: "image", asset: assetId, alt: "A sample brain MRI from the repository", x: 600, y: 2000, w: 3400 },
      { key: "r1", kind: "result", x: 4400, y: 2000, w: 5000, heading: "Glioma", badge: "confident", rows: [{ label: "DenseNet-121", value: 96.06, text: "96.06%" }, { label: "Stacking ensemble", value: 96.75, text: "96.75%" }] },
      text("Test accuracy of each model, not scores for this scan", 8650, { size: "small" }),
    ],
  };
  const plain = { key: "scene-2", title: "Plain scene", notes: "", recording: null, diagram_id: null, highlights: [], duration_ms: 3000, layers: [text("Just a line", 4000, { size: "large" })] };
  must(await client.from("tour_drafts").insert({ tour_id: tour.id, owner_id: userId, snapshot_id: snap.id, content: { schema: 2, scenes: [built, plain] } }), "draft");

  browser = await chromium.launch({ executablePath: chromePath, headless: true });
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  // An init script runs in EVERY frame, including the sandboxed one, which correctly refuses storage. Only the top page gets these settings.
  await context.addInitScript(() => {
    if (window.top !== window) return;
    window.localStorage.setItem("snow.onboarding", JSON.stringify({ status: "dismissed", index: 0, offered: true }));
    window.localStorage.setItem("snow.studio.monitor", "scene");
  });
  const page = await context.newPage();
  const errors = [];
  let phase = "start";
  // Each error is recorded with where it came from (the page or frame address and the line), so a stray one can be traced.
  page.on("pageerror", (error) => errors.push(`${error.message} [phase ${phase}, uncaught, ${String(error.stack ?? "").split("\n").slice(1, 3).join(" ").trim().slice(0, 200)}]`));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) errors.push(`${message.text()} [phase ${phase}, console @ ${message.location().url}:${message.location().lineNumber}:${message.location().columnNumber}]`);
  });
  const blocked = [];
  page.on("response", (response) => {
    if (response.status() === 403) blocked.push(response.url());
  });
  const frameText = async () => {
    const frame = page.frames().find((candidate) => candidate.url().includes("/scene-sandbox/"));
    return frame ? ((await frame.evaluate(() => document.body.innerText).catch(() => "")) ?? "").replace(/\s+/g, " ") : "";
  };
  const shot = (name) => page.screenshot({ path: join(out, `${name}.png`) }).catch(() => {});

  await page.goto(`${site}/signin`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard");
  await page.goto(`${site}/tours/${tour.id}?scene=scene-1`);
  await page.getByTestId("studio-stage").waitFor({ timeout: 60000 });
  await page.getByTestId("remotion-stage").waitFor({ timeout: 60000 });
  await shot("1-before");
  check("The studio opens on the built scene's simple version (drawn by Remotion in the page)", (await page.getByTestId("sandboxed-scene").count()) === 0);

  phase = "studio-before-design";
  const button = page.getByTestId("design-button");
  await button.waitFor({ timeout: 30000 });
  check("The Design this scene button is offered and enabled for a built scene", await button.isEnabled());
  check("The other scene's panel explains nothing is wrong: no 'blocked' note on a built scene", (await page.getByTestId("design-blocked").count()) === 0);
  phase = "designing";
  await button.click();
  check("Pressing it shows a working state", await page.getByRole("button", { name: /Designing the scene/ }).waitFor({ timeout: 15000 }).then(() => true).catch(() => false));
  await shot("2-working");
  await page.getByText("The designed version is on this scene").waitFor({ timeout: 300000 });
  check("The designed version arrives and is put on the scene", true);
  phase = "designed-shown";
  await page.getByTestId("sandboxed-scene").waitFor({ timeout: 30000 });
  await page.waitForFunction(() => document.querySelector('[data-testid="sandboxed-scene"]')?.getAttribute("data-state") === "ready", null, { timeout: 60000 });
  await sleep(1500);
  const iframe = page.locator('[data-testid="sandboxed-scene"] iframe');
  check("The designed scene runs in an iframe that allows scripts and nothing else", (await iframe.getAttribute("sandbox")) === "allow-scripts");
  const drawn = await frameText();
  check("The sandbox shows the scene's own words", /Glioma/.test(drawn) && /DenseNet-121/.test(drawn), drawn.slice(0, 200));
  check("It shows no figure the scene did not have", !/\b(9[0-9]\.\d\d|8\d\.\d\d)%/.test(drawn.replace(/99\.08%|96\.06%|96\.75%/g, "")), drawn.slice(0, 300));
  const frame = page.frames().find((candidate) => candidate.url().includes("/scene-sandbox/"));
  check("The user's own picture reaches the frame as a data address", await frame.evaluate(() => Array.from(document.images).some((image) => image.src.startsWith("data:image/") && image.complete && image.naturalWidth > 0)));
  await shot("3-designed");
  // What a person sees: the stage must not be empty. Count bright and coloured pixels inside the frame's own box (the headline, the figure, the bars, the picture).
  const box = await iframe.boundingBox();
  const png = PNG.sync.read(await page.screenshot({ clip: box }));
  let lit = 0;
  let magenta = 0;
  for (let i = 0; i < png.data.length; i += 4) {
    const [r, g, b] = [png.data[i], png.data[i + 1], png.data[i + 2]];
    if (r > 150 && g > 150 && b > 150) lit += 1;
    if (r > 150 && g < 90 && b > 110) magenta += 1;
  }
  const pixels = png.width * png.height;
  check("The stage is not empty when the scene is paused at its start: words are drawn", lit / pixels > 0.004, `${((lit / pixels) * 100).toFixed(2)}% bright`);
  check("The user's own picture is visible on the stage (not a grey placeholder)", magenta / pixels > 0.02, `${((magenta / pixels) * 100).toFixed(2)}% picture colour`);
  check("The designed scene panel now offers the way back", await page.getByTestId("design-undo").isVisible());

  // Ask for a change: the same pipeline changes the designed scene from its own stored facts, and Undo takes the change back.
  phase = "change";
  const { decodeCode } = await import("../../shared/code-text.js");
  const before = must(await client.from("tour_drafts").select("content").eq("tour_id", tour.id).single(), "draft before the change").content.scenes[0].composition;
  await page.getByLabel("Ask for a change").fill("Make the headline larger and give the picture a clear caption in the same label style.");
  check("The change button is enabled for a usable request", await page.getByTestId("design-change-button").isEnabled());
  await page.getByTestId("design-change-button").click();
  await page.getByText("The change is on this scene").waitFor({ timeout: 300000 });
  check("The change arrives and is put on the scene", true);
  await page.waitForFunction(() => document.querySelector('[data-testid="sandboxed-scene"]')?.getAttribute("data-state") === "ready", null, { timeout: 60000 });
  await sleep(1500);
  const changedText = await frameText();
  check("The changed scene still shows the scene's own words", /Glioma/.test(changedText) && /DenseNet-121/.test(changedText), changedText.slice(0, 200));
  check("It shows no figure the scene did not have", !/\b(9[0-9]\.\d\d|8\d\.\d\d)%/.test(changedText.replace(/99\.08%|96\.06%|96\.75%/g, "")), changedText.slice(0, 300));
  await sleep(2500);
  const changed = must(await client.from("tour_drafts").select("content").eq("tour_id", tour.id).single(), "draft after the change").content.scenes[0].composition;
  check("The code is different from before the change", changed.source !== before.source, "same code");
  check("The facts it was made from are exactly the same", JSON.stringify(changed.facts) === JSON.stringify(before.facts));
  check("The change is stored as base64 and still decodes", /^[A-Za-z0-9+/]+={0,2}$/.test(changed.source) && decodeCode(changed.source).length > 200);
  await shot("3b-changed");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await sleep(3500);
  const undone = must(await client.from("tour_drafts").select("content").eq("tour_id", tour.id).single(), "draft after undo").content.scenes[0].composition;
  check("Undo brings back the version from before the change, as one step", undone?.source === before.source, "the change was not undone");
  phase = "designed-shown";
  // Publish it, and open the share link as a signed-out viewer: the designed scene must reach them too.
  phase = "publish";
  await page.goto(`${site}/tours/${tour.id}?panel=publish`);
  await page.getByRole("button", { name: /^Publish version/ }).waitFor({ timeout: 60000 });
  await page.getByRole("button", { name: /^Publish version/ }).click();
  await page.getByTestId("publish-live").waitFor({ timeout: 60000 });
  const shareLink = await page.getByTestId("publish-live").getByRole("link").first().getAttribute("href").catch(() => null);
  const link = shareLink?.startsWith("http") ? shareLink : `${site}${shareLink ?? ""}`;
  check("The tour is published and has a share link", /\/t\/[0-9a-f]{12}$/.test(link), link);
  const published = must(await client.from("tour_versions").select("content").eq("tour_id", tour.id).order("version", { ascending: false }).limit(1).single(), "published version").content;
  check("The published version carries the designed scene, as base64", Boolean(published.tour.scenes[0].composition?.js) && /^[A-Za-z0-9+/]+={0,2}$/.test(published.tour.scenes[0].composition.js));
  check("...and the picture it uses is published with it, so a viewer can load it", Boolean(published.recordings[published.tour.scenes[0].composition.pictures.picture.asset]));
  const viewerContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await viewerContext.addInitScript(() => {
    if (window.top !== window) return;
    window.localStorage.setItem("snow.onboarding", JSON.stringify({ status: "dismissed", index: 0, offered: true }));
  });
  const viewer = await viewerContext.newPage();
  const viewerErrors = [];
  viewer.on("pageerror", (error) => viewerErrors.push(error.message));
  viewer.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) viewerErrors.push(message.text());
  });
  await viewer.goto(link);
  await viewer.getByTestId("player").waitFor({ timeout: 60000 });
  await viewer.getByTestId("sandboxed-scene").waitFor({ timeout: 60000 });
  await viewer.waitForFunction(() => document.querySelector('[data-testid="sandboxed-scene"]')?.getAttribute("data-state") === "ready", null, { timeout: 60000 });
  await sleep(2500);
  const viewerFrame = viewer.frames().find((candidate) => candidate.url().includes("/scene-sandbox/"));
  const viewerText = ((await viewerFrame?.evaluate(() => document.body.innerText).catch(() => "")) ?? "").replace(/\s+/g, " ");
  check("A signed-out viewer sees the designed scene, in the sandbox", /Glioma/.test(viewerText) && /DenseNet-121/.test(viewerText), viewerText.slice(0, 200));
  check("...with the creator's picture, loaded from real storage through the public route", await viewerFrame.evaluate(() => Array.from(document.images).some((image) => image.src.startsWith("data:image/") && image.complete && image.naturalWidth > 0)));
  check("The viewer's page has one main heading, the tour's name", (await viewer.locator("h1").count()) === 1);
  await viewer.screenshot({ path: join(out, "5-viewer.png") }).catch(() => {});
  const viewerBox = await viewer.locator('[data-testid="sandboxed-scene"] iframe').boundingBox();
  const viewerPng = PNG.sync.read(await viewer.screenshot({ clip: viewerBox }));
  let viewerMagenta = 0;
  for (let i = 0; i < viewerPng.data.length; i += 4) if (viewerPng.data[i] > 150 && viewerPng.data[i + 1] < 90 && viewerPng.data[i + 2] > 110) viewerMagenta += 1;
  check("The viewer sees the creator's picture drawn, not a placeholder", viewerMagenta / (viewerPng.width * viewerPng.height) > 0.02, `${((viewerMagenta / (viewerPng.width * viewerPng.height)) * 100).toFixed(2)}%`);
  check("The viewer's browser showed no errors", viewerErrors.length === 0, viewerErrors.slice(0, 2).join(" | "));
  await viewerContext.close();
  // Stop sharing, so nothing public is left behind.
  await page.getByRole("button", { name: /Stop sharing/ }).click().catch(() => {});
  await page.getByRole("button", { name: /^(Yes|Stop sharing|Confirm)/ }).last().click().catch(() => {});
  phase = "designed-shown";
  await page.goto(`${site}/tours/${tour.id}?scene=scene-1`);
  await page.getByTestId("sandboxed-scene").waitFor({ timeout: 60000 });
  await page.waitForFunction(() => document.querySelector('[data-testid="sandboxed-scene"]')?.getAttribute("data-state") === "ready", null, { timeout: 60000 });
  // The tour saved through the data API's firewall: reload and it is still there.
  await page.locator(".save-status", { hasText: "All changes saved" }).first().waitFor({ timeout: 30000 }).catch(() => {});
  await sleep(2500);
  const row = must(await client.from("tour_drafts").select("content,revision").eq("tour_id", tour.id).single(), "draft after");
  const stored = row.content.scenes[0].composition;
  check("The draft in the database holds the designed scene", Boolean(stored?.js), JSON.stringify(Object.keys(row.content.scenes[0])));
  check("Its code is stored as base64, never as plain code", stored && /^[A-Za-z0-9+/]+={0,2}$/.test(stored.source) && /^[A-Za-z0-9+/]+={0,2}$/.test(stored.js));
  check("The simple version is still in the draft beside it", Array.isArray(row.content.scenes[0].layers) && row.content.scenes[0].layers.length === 4);
  check("No request was refused by the firewall (403)", blocked.length === 0, blocked.join(" | "));
  phase = "reload";
  await page.reload();
  await page.getByTestId("sandboxed-scene").waitFor({ timeout: 60000 });
  await page.waitForFunction(() => document.querySelector('[data-testid="sandboxed-scene"]')?.getAttribute("data-state") === "ready", null, { timeout: 60000 });
  await sleep(1200);
  check("After a reload the designed scene is drawn again", /Glioma/.test(await frameText()));
  await shot("4-after-reload");

  // The owner's own preview plays the designed scene too, in the sandbox.
  phase = "owner-preview";
  await page.goto(`${site}/tours/${tour.id}/preview?chapters=1`);
  await page.getByTestId("player").waitFor({ timeout: 60000 });
  await page.getByTestId("sandboxed-scene").waitFor({ timeout: 60000 });
  await page.waitForFunction(() => document.querySelector('[data-testid="sandboxed-scene"]')?.getAttribute("data-state") === "ready", null, { timeout: 60000 });
  await sleep(1500);
  check("The owner's preview plays the designed scene in the sandbox", /Glioma/.test(await frameText()));
  await page.goto(`${site}/tours/${tour.id}?scene=scene-1`);
  await page.getByTestId("sandboxed-scene").waitFor({ timeout: 60000 });
  phase = "designed-shown";

  // The other scene and the way back.
  phase = "undo";
  await page.getByTestId("design-undo").click();
  await page.getByTestId("remotion-stage").waitFor({ timeout: 30000 });
  check("Use the simple version brings back the simple scene", (await page.getByTestId("sandboxed-scene").count()) === 0);
  await sleep(2500);
  const after = must(await client.from("tour_drafts").select("content").eq("tour_id", tour.id).single(), "draft undo");
  check("...and the draft no longer holds the designed scene, but keeps its layers", after.content.scenes[0].composition === undefined && after.content.scenes[0].layers.length === 4);

  // The player never runs the code: it shows the simple version.
  phase = "player";
  await page.goto(`${site}/tours/${tour.id}/preview?chapters=1`);
  await page.getByTestId("player").waitFor({ timeout: 60000 });
  check("Once the scene is switched back, the owner's preview runs no sandbox", (await page.locator("iframe").count()) === 0);
  check("The browser showed no script errors", errors.length === 0, errors.slice(0, 2).join(" | "));
} finally {
  await browser?.close();
  if (userId) await admin.deleteUser({ userId });
  console.log("cleaned up the temporary user");
}
const failed = results.filter((result) => !result.pass).length;
console.log(`\n${results.length - failed} of ${results.length} checks passed. Screenshots are in ${out}`);
process.exit(failed ? 1 : 0);
