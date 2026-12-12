import { randomBytes } from "node:crypto";
// Browser test of publishing and the public tour page, LOCAL app only.
// Run with the local stack up (`aws amplifygen3 local run`):  npm run test:publish -w backend
//
// The owner records a scene, publishes, and shares the link. A signed-out visitor opens it in a
// separate browser and plays it, reads the code behind a node, and is refused everything the
// tour doesn't point at. Edits after publishing don't reach viewers until the next version, a
// replaced recording keeps playing for the published version, and stopping sharing closes the
// link. Everything the test made is deleted at the end.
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
  const email = `publish-${label}-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Publish ${label}`, data: { emailVerified: true } });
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
const get = async (path) => {
  const response = await fetch(`${APP}${path}`);
  return { status: response.status, headers: response.headers, text: await response.text() };
};

const browser = await chromium.launch({ executablePath: chromePath, headless: true, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
try {
  const user = await makeUser("a");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "publish", github_name: `demo-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "c".repeat(40), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const MAIN_PY = ["import os", "", "def upload(path):", "    data = open(path).read()", "    return clean(data)", "", "class Cleaner:", "    def run(self, rows):", "        return rows", ""].join("\n");
  const SECRET_PY = ["INTERNAL_NOTE = 'not for viewers'", ""].join("\n");
  const fileRows = must(await service.from("snapshot_files").insert([{ snapshot_id: snap.id, owner_id: user.id, path: "app/main.py", language: "python", support_level: "deep", size_bytes: MAIN_PY.length, line_count: 10 }, { snapshot_id: snap.id, owner_id: user.id, path: "app/secret.py", language: "python", support_level: "deep", size_bytes: SECRET_PY.length, line_count: 2 }]).select("id,path"), "files");
  must(await service.from("symbols").insert({ snapshot_id: snap.id, file_id: fileRows.find((row) => row.path === "app/main.py").id, owner_id: user.id, name: "upload", qualified_name: "app.main.upload", kind: "function", start_line: 3, end_line: 5 }), "symbol");
  for (const [path, text] of [["app/main.py", MAIN_PY], ["app/secret.py", SECRET_PY]]) {
    const full = resolve(storageRoot, "snapshots", snap.id, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, text);
  }
  const content = { nodes: [{ key: "node-1", label: "Upload API", x: 0, y: 0, references: [{ path: "app/main.py", start_line: 3, end_line: 5 }] }, { key: "node-2", label: "Cleaner", x: 260, y: 0, references: [{ path: "app/main.py", start_line: 6, end_line: 6 }, { path: "app/main.py", start_line: 3, end_line: 9, symbol: "app.main.upload" }] }], edges: [{ key: "edge-1", from: "node-1", to: "node-2" }] };
  const diagram = must(await service.from("diagrams").insert({ owner_id: user.id, repository_id: repo.id, snapshot_id: snap.id, name: "Upload flow", content }).select("id").single(), "diagram");
  const tour = must(await service.from("tours").insert({ owner_id: user.id, repository_id: repo.id, title: "Shared tour" }).select("id,slug").single(), "tour");
  const scene = (key, title, diagram_id) => ({ key, title, notes: "", recording: null, diagram_id, highlights: [] });
  const draft = must(
    await service.from("tour_drafts").insert({ tour_id: tour.id, owner_id: user.id, snapshot_id: snap.id, content: { schema: 2, scenes: [scene("scene-1", "Upload", diagram.id), scene("scene-2", "Broken scene", "00000000-0000-4000-8000-000000000000")] } }).select("id").single(),
    "draft",
  );
  const setScenes = async (scenes) => must(await service.from("tour_drafts").update({ content: { schema: 2, scenes } }).eq("id", draft.id).select("content").single(), "set scenes");
  const scenesInDb = async () => must(await service.from("tour_drafts").select("content").eq("id", draft.id).single(), "draft").content.scenes;
  const versionsInDb = async () => must(await service.from("tour_versions").select("version,title,content").eq("tour_id", tour.id).order("version"), "versions");
  const fileFor = (row) => resolve(storageRoot, "recordings", row.owner_id, row.id);
  const recordings = async () => must(await service.from("recordings").select("id,owner_id").eq("tour_id", tour.id), "recordings");

  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, permissions: ["microphone", "camera"] });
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

  // Checks before publishing -------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}?panel=publish`);
  await page.getByTestId("checks-errors").waitFor();
  check("A scene pointing at a missing diagram is listed as something to fix", (await page.getByTestId("checks-errors").innerText()).includes(`"Broken scene" points at a diagram that no longer exists`));
  check("While there is an error, Publish is disabled", await page.getByRole("button", { name: /^Publish version/ }).isDisabled());
  await setScenes([scene("scene-1", "Upload", diagram.id), scene("scene-2", "Second", null)]);
  await page.reload();
  await page.getByTestId("checks-warnings").waitFor();
  const warnings = await page.getByTestId("checks-warnings").innerText();
  check("Unfinished things are warnings, and publishing stays possible", warnings.includes("is not confirmed") && warnings.includes('"Second" has no diagram') && warnings.includes('"Upload" has no recording') && (await page.getByRole("button", { name: "Publish version 1" }).isEnabled()));
  check("A reference at blank lines is warned about, naming the node and the file", warnings.includes('"Cleaner" in "Upload flow" (app/main.py, lines 6 to 6) points at blank lines.'));
  check("A reference labelled with a symbol that sits elsewhere is warned about", warnings.includes("is labelled app.main.upload, but that is at lines 3 to 5."));
  check("A tour nobody has published says so, and shows no link", (await page.getByText("This tour hasn't been published.").count()) === 1 && (await page.getByTestId("publish-live").count()) === 0);

  // Record scene 1 so there is something to hear ----------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}/scenes/scene-1`);
  await page.getByRole("button", { name: "Confirm the diagram" }).click();
  await page.getByTestId("confirmed").waitFor();
  await page.getByRole("button", { name: "Turn on microphone", exact: true }).click();
  await page.getByRole("button", { name: "Start recording" }).click();
  await sleep(3500);
  await page.getByRole("button", { name: "Stop recording" }).click();
  await page.getByRole("button", { name: "Save this recording" }).click();
  await page.getByTestId("existing-recording").waitFor({ timeout: 30000 });
  await waitSaved(page);
  await page.locator("[data-testid=transcript] textarea").first().waitFor({ timeout: 30000 });
  const firstRecording = (await recordings())[0];

  // Publishing ------------------------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}?panel=publish`);
  await page.getByRole("button", { name: "Publish version 1" }).waitFor();
  await waitSaved(page);
  const afterRecord = await page.getByTestId("checks-warnings").innerText();
  check("After recording, that warning is gone, and the diagram counts as confirmed", !afterRecord.includes('"Upload" has no recording') && !afterRecord.includes("not confirmed"));
  check("The two ways to share are explained honestly", (await page.getByText("A public list of tours is not built yet").count()) === 1);
  await page.getByRole("button", { name: "Publish version 1" }).click();
  await page.getByTestId("publish-live").waitFor();
  const link = await page.getByLabel("Share link").inputValue();
  check("Publishing shows a share link made from the tour's random slug", link === `${APP}/t/${tour.slug}`, link);
  check("The panel says which version is live and to whom", (await page.getByTestId("publish-live").innerText()).includes("Unlisted: version 1 is live"));
  const versions = await versionsInDb();
  check("Version 1 is stored with the scenes, diagram, recording and transcript copied in", versions.length === 1 && versions[0].content.tour.scenes.length === 2 && Object.keys(versions[0].content.diagrams).length === 1 && Object.keys(versions[0].content.recordings).length === 1 && Object.keys(versions[0].content.transcripts).length === 1);
  check("The tour is now unlisted", must(await service.from("tours").select("visibility").eq("id", tour.id).single(), "tour").visibility === "unlisted");

  // A visitor with no account -------------------------------------------------------------------------------------------------------
  const visitor = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  const visit = await visitor.newPage();
  watch(visit);
  await visit.goto(link);
  await visit.getByTestId("player").waitFor();
  check("A signed-out visitor opens the link and sees the tour", (await visit.getByRole("heading", { name: "Shared tour" }).count()) === 1 && (await visit.getByTestId("scene-announce").innerText()) === "Scene 1 of 2: Upload");
  check("The page says which version and where it was made", (await visit.locator(".public-tour__meta").innerText()).includes("Version 1"));
  await visit.waitForFunction(() => document.querySelector("audio")?.readyState >= 1, null, { timeout: 15000 });
  await visit.getByRole("button", { name: "Play", exact: true }).click();
  await visit.waitForFunction(() => document.querySelector("audio").currentTime > 0.8, null, { timeout: 8000 });
  check("The narration plays for the visitor", true);
  check("The transcript is shown with it", (await visit.locator(".player__transcript button").count()) >= 2);
  await visit.locator(".player__code button").first().click();
  await visit.getByText("def upload(path):").first().waitFor();
  check("The visitor can open the code behind a node, with the referenced lines marked", (await visit.locator(".inspector .code-line[data-active='true']").count()) === 3);
  await visit.keyboard.press("Escape");
  check("The shared link plays as one video: no chapter list, no scene buttons, no edit links for a visitor", (await visit.locator(".player__scenes").count()) === 0 && (await visit.getByRole("button", { name: "Next scene" }).count()) === 0 && (await visit.getByTestId("player-edit").count()) === 0 && (await visit.getByTestId("player-back").count()) === 0);
  await visit.goto(`${link}?chapters=1`);
  await visit.getByTestId("player").waitFor();
  await visit.locator(".player__scenes button").nth(1).focus();
  await visit.keyboard.press("Enter");
  await visit.getByText("This scene has no narration.").first().waitFor();
  check("A scene without narration says so", true);
  check("Nothing here asks the visitor to sign in", (await visit.getByRole("link", { name: "Sign in" }).count()) <= 1 && !visit.url().includes("signin"));

  // What a visitor may fetch ------------------------------------------------------------------------------------------------------------
  const slug = tour.slug;
  const main = await get(`/api/public/tours/${slug}/file?path=app/main.py`);
  check("A file the diagram points at can be read", main.status === 200 && JSON.parse(main.text).content.includes("def upload"));
  const secret = await get(`/api/public/tours/${slug}/file?path=app/secret.py`);
  check("A file in the same commit that no diagram points at is refused", secret.status === 404 && !secret.text.includes("not for viewers"));
  const traversal = await get(`/api/public/tours/${slug}/file?path=${encodeURIComponent("../../../etc/hosts")}`);
  check("A path that climbs out of the commit is refused", traversal.status === 404);
  const media = await get(`/api/public/tours/${slug}/recordings/${firstRecording.id}/url`);
  check("The published recording has a play address", media.status === 200 && JSON.parse(media.text).kind === "audio");
  const strange = await get(`/api/public/tours/${slug}/recordings/00000000-0000-4000-8000-000000000000/url`);
  check("A recording that isn't part of the tour is refused", strange.status === 404);
  const wrongSlug = await get(`/api/public/tours/${"0".repeat(12)}/recordings/${firstRecording.id}/url`);
  check("The same recording under another tour's address is refused", wrongSlug.status === 404);
  const bytes = await fetch(`${APP}/api/public/tours/${slug}/recordings/${firstRecording.id}/media`, { headers: { Range: "bytes=0-99" } });
  check("The recording streams with byte ranges, and the right type", bytes.status === 206 && bytes.headers.get("content-type") === "audio/webm" && bytes.headers.get("x-content-type-options") === "nosniff");

  // The draft moves on, the version doesn't --------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}?panel=publish`);
  await page.getByLabel("Title of scene 1").fill("Upload, renamed");
  await waitSaved(page);
  await page.reload();
  await page.getByTestId("publish-live").waitFor();
  check("The panel says the draft has changes viewers can't see", (await page.getByTestId("publish-live").innerText()).includes("The draft has changes that viewers can't see yet."));
  await visit.reload();
  await visit.getByTestId("player").waitFor();
  check("The public page still shows the published version", (await visit.getByTestId("scene-announce").innerText()) === "Scene 1 of 2: Upload");
  await page.getByRole("button", { name: "Publish version 2" }).click();
  await page.getByText("Version 2, published").waitFor();
  await visit.reload();
  await visit.getByTestId("player").waitFor();
  check("After publishing again, viewers get version 2", (await visit.getByTestId("scene-announce").innerText()) === "Scene 1 of 2: Upload, renamed" && (await visit.locator(".public-tour__meta").innerText()).includes("Version 2"));
  check("The panel lists both versions", (await page.locator(".publish__versions li").count()) === 2);

  // Replacing a recording must not break the published tour -----------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}/scenes/scene-1`);
  await page.getByTestId("existing-recording").waitFor();
  await page.getByRole("button", { name: "Turn on microphone", exact: true }).click();
  await page.getByRole("button", { name: "Start recording" }).click();
  await sleep(2500);
  await page.getByRole("button", { name: "Stop recording" }).click();
  await page.getByRole("button", { name: "Save this recording" }).click();
  await page.getByRole("button", { name: "Play Recording" }).waitFor({ timeout: 30000 });
  await waitSaved(page);
  await sleep(800);
  const after = await recordings();
  check("The scene has a new recording", after.some((row) => row.id !== firstRecording.id));
  check("The old recording's file is kept, because a published version uses it", existsSync(fileFor(firstRecording)));
  const stillPlays = await fetch(`${APP}/api/public/tours/${slug}/recordings/${firstRecording.id}/media`, { headers: { Range: "bytes=0-99" } });
  check("The published tour still plays its original narration", stillPlays.status === 206);
  const unused = after.find((row) => row.id !== firstRecording.id);
  const sceneNow = (await scenesInDb()).find((item) => item.key === "scene-1");
  check("The draft points at the new one", sceneNow.recording?.id === unused.id);

  // Stop sharing ----------------------------------------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}?panel=publish`);
  await page.getByRole("button", { name: "Stop sharing" }).click();
  check("Stopping needs a confirmation that says what happens", (await page.getByText("The link will stop working at once.").count()) === 1);
  await page.getByRole("button", { name: "Keep it shared" }).click();
  check("Keep it shared cancels", must(await service.from("tours").select("visibility").eq("id", tour.id).single(), "tour").visibility === "unlisted");
  await page.getByRole("button", { name: "Stop sharing" }).click();
  await page.getByRole("button", { name: "Make it private" }).click();
  await page.getByTestId("publish-private").waitFor();
  check("The panel says the tour is private and the versions are kept", (await page.getByTestId("publish-private").innerText()).includes("version 2) is kept"));
  await visit.reload();
  await visit.getByText("This tour isn't available").waitFor();
  const missingText = await visit.locator(".public-tour").innerText();
  await visit.goto(`${APP}/t/${"f".repeat(12)}`);
  await visit.getByText("This tour isn't available").waitFor();
  check("A private tour looks exactly like a link that never existed", (await visit.locator(".public-tour").innerText()) === missingText);
  check("The public routes refuse a private tour's file and recording", (await get(`/api/public/tours/${slug}/file?path=app/main.py`)).status === 404 && (await get(`/api/public/tours/${slug}/recordings/${firstRecording.id}/url`)).status === 404);

  // Phone ---------------------------------------------------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}?panel=publish`);
  await page.getByRole("button", { name: "Publish version 3" }).click();
  await page.getByTestId("publish-live").waitFor();
  const phone = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  const mobile = await phone.newPage();
  watch(mobile);
  await mobile.goto(`${APP}/t/${slug}?chapters=1`);
  await mobile.getByTestId("player").waitFor();
  await mobile.locator(".player__transcript button").first().waitFor();
  await mobile.waitForTimeout(500);
  check("No sideways scrolling on a 360px phone", (await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0);
  const small = await mobile.evaluate(() =>
    [...document.querySelectorAll(".player button, .player select, .player label.player__check, .player input:not([type=hidden]):not([type=checkbox]):not([type=radio])")]
      .filter((el) => el.offsetParent !== null && !el.closest(".visually-hidden") && !el.closest(".react-flow"))
      .map((el) => ({ name: (el.textContent?.trim() || el.getAttribute("aria-label") || el.id).slice(0, 24), height: Math.round(el.getBoundingClientRect().height) }))
      .filter((item) => item.height < 44),
  );
  check("Controls are at least 44px tall on a phone", small.length === 0, small.map((s) => `${s.name}:${s.height}`).join(", "));
  await phone.close();
  await visitor.close();

  check("The browser console showed no errors", consoleErrors.length === 0, consoleErrors.slice(0, 2).join(" | "));
} catch (error) {
  check("Publish test completed", false, String(error.message).split("\n").slice(0, 3).join(" ").slice(0, 300));
  if (globalThis.__page && process.env.SHOTS_DIR) await globalThis.__page.screenshot({ path: `${process.env.SHOTS_DIR}/publish-failure.png`, fullPage: true }).catch(() => {});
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
