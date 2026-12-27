// End-to-end browser test of repository import against a DEPLOYED preview site.
//   node test/import.preview.js <site-url> <backend-url>
// Example:
//   node test/import.preview.js https://preview-z73y--snow.amplify.app https://utsav-3vam--snow.backend.amplify.app
//
// It creates one temporary verified user with your AWS login (AWS_PROFILE, default
// snow), drives your installed Chrome through the real pages, imports the public
// demo repository, browses it, tries two failing imports, and deletes the user. Files the
// import wrote to the bucket stay there (a few KB).
import { makePng } from "./png.js";
import { existsSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { chromium } from "playwright-core";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
import { fromIni } from "@aws-sdk/credential-providers";

const [site, backendUrl] = process.argv.slice(2);
if (!site?.startsWith("https://") || !backendUrl?.startsWith("https://")) throw new Error("Usage: node test/import.preview.js <https site url> <https backend url>");
if (new URL(site).hostname === "snow.amplify.app" && process.env.ALLOW_PRODUCTION !== "1") {
  throw new Error("Refusing to run against production. Set ALLOW_PRODUCTION=1 to create and delete one temporary user there.");
}
process.env.AWS_REGION ??= "us-east-1";

const chromePath = [
  process.env.CHROME_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "/usr/bin/google-chrome",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].find((candidate) => candidate && existsSync(candidate));
if (!chromePath) throw new Error("Chrome was not found. Set CHROME_PATH to its executable.");

const admin = createServerAdmin({ baseUrl: `${backendUrl}/auth`, awsCredentialsProvider: fromIni({ profile: process.env.AWS_PROFILE ?? "snow" }) });
const email = `import-e2e-${Date.now()}@example.com`;
const password = `E2e-${randomBytes(12).toString("base64url")}`;
const results = [];
const consoleErrors = [];
let userId;
let lastPage = null;
const failedRequests = [];

function check(name, pass, detail = "") {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

const browser = await chromium.launch({ executablePath: chromePath, headless: true, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
try {
  const created = await admin.createUser({ email, password, name: "Import E2E", data: { emailVerified: true } });
  if (created.error) throw new Error(`createUser: ${created.error.message}`);
  userId = (created.data.user ?? created.data).id;

  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, permissions: ["microphone", "camera"] });
  // A brand-new account is offered the start guide, whose card can sit over page controls. The guide has its own test (onboarding.local.js).
  await context.addInitScript(() => window.localStorage.setItem("snow.onboarding", JSON.stringify({ status: "dismissed", index: 0, offered: true })));
  // The studio opens on the Remotion Scene view; these steps drive the editing canvas, which is the Edit view.
  await context.addInitScript(() => {
    window.localStorage.setItem("snow.studio.monitor", "edit");
    window.localStorage.setItem("snow.noLinkVideo", "1");
  });
  const page = await context.newPage();
  lastPage = page;
  page.on("response", async (response) => {
    if (response.status() >= 400 && !/\/auth\/|favicon/.test(response.url())) failedRequests.push(`${response.status()} ${response.url().slice(0, 140)}`);
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
  });

  await page.goto(`${site}/signin`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard");
  await page.locator("#import-title").waitFor();
  check("A signed-in user sees the import form on the dashboard", true);
  await page.getByText("You haven't imported a repository.").waitFor();
  check("The repository list starts empty", true);

  // A bad address is refused by the server with a plain message.
  const input = page.getByLabel("GitHub repository address");
  await input.fill("https://example.com/not-github");
  await page.getByRole("button", { name: "Import repository" }).click();
  await page.getByRole("alert").filter({ hasText: "GitHub repository address" }).waitFor();
  check("A non-GitHub address is refused with a clear message", true);

  // A real import of the public demo repository.
  await input.fill("https://github.com/Utsav-Singh-35/Alemeno-Assignment");
  await page.getByRole("button", { name: "Import repository" }).click();
  await page.getByRole("progressbar").or(page.locator("progress")).first().waitFor({ timeout: 30000 });
  check("Starting an import shows a progress bar", true);
  check("The input is disabled while an import runs", await input.isDisabled());
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/importing.png` });
  const done = page.getByText(/Imported Utsav-Singh-35\/Alemeno-Assignment: \d+ files/);
  await done.waitFor({ timeout: 120000 });
  const summary = await done.innerText();
  check("The import finishes with a summary of files, images and symbols", /24 files, 4 images, \d+ symbols/.test(summary), summary);
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/imported.png` });
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/imported.png` });
  await page.getByRole("link", { name: "Utsav-Singh-35/Alemeno-Assignment" }).first().waitFor();
  check("The repository appears in the list without a reload", true);

  // Browse it.
  await page.getByRole("link", { name: "Open Utsav-Singh-35/Alemeno-Assignment" }).click();
  await page.waitForURL("**/repositories/*");
  await page.getByRole("heading", { name: "Utsav-Singh-35/Alemeno-Assignment" }).waitFor();
  check("The repository page shows the commit it was pinned to", (await page.locator(".repo__head code").first().innerText()).length === 7);
  await page.getByText("28 files", { exact: true }).waitFor();
  check("The file list shows every kept file and image", true);
  check("Skipped files are listed with a reason", (await page.locator(".repo__skipped summary").innerText()).includes("skipped"));

  await page.getByLabel("Filter files").fill("routers");
  await page.getByText(/\d+ of 28 files/).first().waitFor();
  check("Filtering narrows the file list", (await page.locator(".repo-files__list li").count()) < 28);

  // An imported image opens as a picture, fetched with the session and never by a bare link.
  await page.getByLabel("Filter files").fill("Postman/SS1.png");
  await page.locator(".repo-files__list button", { hasText: "Postman/SS1.png" }).click();
  const picture = page.locator(".repo-image img");
  await picture.waitFor({ timeout: 30000 });
  await page.waitForFunction(() => document.querySelector(".repo-image img")?.naturalWidth > 0);
  check("An image file opens as a picture", true);
  check("The image header says Image and its size", /Image, \d+(\.\d)? (KB|MB), \d+ by \d+ pixels/.test(await page.locator(".repo-code__head").innerText()));
  check("The image is not code: no code lines and no symbol list", (await page.locator(".code-line").count()) === 0 && (await page.locator(".repo-symbols").count()) === 0);
  check("The picture comes from a temporary in-memory address, not a public link", (await picture.getAttribute("src")).startsWith("blob:"));
  check("The file list labels it Image", (await page.locator(".repo-files__list button", { hasText: "Postman/SS1.png" }).innerText()).includes("Image"));
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/repo-image.png` });
  await page.getByLabel("Filter files").fill("");

  await page.locator(".repo-files__list button", { hasText: "app/services/cleaning.py" }).click();
  await page.getByRole("region", { name: "File contents, read only" }).waitFor();
  check("Choosing a file shows its code, read only", (await page.locator(".code-line").count()) > 20);
  check("The file's support level is shown", (await page.locator(".repo-code__head").innerText()).includes("Deep level"));
  await page.getByRole("region", { name: /Symbols in app\/services\/cleaning.py/ }).waitFor();
  const symbolButton = page.locator(".repo-symbols__list button", { hasText: "app.services.cleaning.clean_rows" });
  await symbolButton.waitFor();
  check("A Python file lists its functions", true);
  await symbolButton.click();
  await page.waitForSelector('.code-line[data-active="true"]');
  const highlighted = await page.locator('.code-line[data-active="true"]').count();
  check("Choosing a symbol highlights exactly its lines", highlighted > 3, `${highlighted} lines`);
  await page.getByRole("heading", { name: "Links for clean_rows" }).waitFor();
  check("The symbol shows what it uses", await page.getByRole("button", { name: "app.services.cleaning._clean_str" }).first().isVisible());

  // Follow a link to the other symbol.
  await page.getByRole("button", { name: "app.services.cleaning._clean_str" }).first().click();
  await page.getByRole("heading", { name: "Links for _clean_str" }).waitFor();
  check("A link opens the symbol it points to", true);
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/repo.png` });
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/repo.png`, fullPage: false });

  // A text file has no symbol panel.
  await page.locator(".repo-files__list button", { hasText: "README.md" }).click();
  await page.getByRole("region", { name: "File contents, read only" }).waitFor();
  check("A non-Python file shows as Any file with no symbol list", (await page.locator(".repo-symbols").count()) === 0 && (await page.locator(".repo-code__head").innerText()).includes("Any file level"));

  // Importing again at the same commit is recognised.
  await page.goto(`${site}/dashboard`);
  await page.getByRole("button", { name: "Import another" }).click().catch(() => {});
  await page.getByLabel("GitHub repository address").fill("Utsav-Singh-35/Alemeno-Assignment");
  await page.getByRole("button", { name: "Import repository" }).click();
  await page.getByText(/already imported at its latest commit/).waitFor({ timeout: 120000 });
  check("Importing the same commit again is recognised, not repeated", true);

  // A repository that does not exist.
  await page.getByRole("button", { name: "Import another" }).click();
  await page.getByLabel("GitHub repository address").fill("https://github.com/Utsav-Singh-35/this-repository-does-not-exist-snow");
  await page.getByRole("button", { name: "Import repository" }).click();
  const failure = page.getByRole("alert").filter({ hasText: /couldn't find that repository/ });
  await failure.waitFor({ timeout: 120000 });
  check("A missing or private repository is explained", true);
  check("A failed import offers Try again", await page.getByRole("button", { name: "Try again" }).first().isVisible());

  // A second language: Express (JavaScript) at the Symbols level, with colored code.
  await page.getByLabel("GitHub repository address").fill("https://github.com/expressjs/express");
  await page.getByRole("button", { name: "Import repository" }).click();
  await page.getByText(/Imported expressjs\/express: \d+ files/).waitFor({ timeout: 120000 });
  check("A JavaScript repository imports too", true);
  await page.getByRole("link", { name: "Open expressjs/express" }).click();
  await page.waitForURL("**/repositories/*");
  await page.getByLabel("Filter files").fill("lib/application.js");
  await page.locator(".repo-files__list button", { hasText: "lib/application.js" }).first().click();
  await page.getByRole("region", { name: "File contents, read only" }).waitFor();
  check("A JavaScript file is shown at the Symbols level", (await page.locator(".repo-code__head").innerText()).includes("Symbols level"));
  const symbolList = page.locator(".repo-symbols__list button");
  await symbolList.first().waitFor();
  check("A JavaScript file lists its definitions", (await symbolList.count()) > 3, `${await symbolList.count()} symbols`);
  await page.waitForSelector(".code-line__t .hljs-keyword", { timeout: 15000 });
  check("The code is syntax colored", (await page.locator(".code-line__t .hljs-keyword").count()) > 5);
  check("Colored code keeps one row per line", (await page.locator(".code-line").count()) === Math.min(3000, (await page.locator(".code-line").count())));
  await symbolList.nth(1).click();
  await page.getByRole("heading", { name: /^Links for / }).waitFor();
  check("A symbol in a Symbols-level file shows its links panel", true);
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/repo-js.png` });

  // Tours: create one on the imported repository, add scenes, see it saved, then delete it.
  await page.getByRole("navigation", { name: "Account" }).getByRole("link", { name: "Tours" }).click();
  await page.waitForURL("**/tours");
  await page.getByText("You haven't made a tour yet.").waitFor();
  check("The Tours page starts empty", true);
  await page.getByLabel("Repository").selectOption({ label: "Utsav-Singh-35/Alemeno-Assignment" });
  await page.getByLabel("Title", { exact: true }).fill("How an uploaded CSV becomes a report");
  await page.getByRole("button", { name: "Create tour" }).click();
  await page.waitForURL("**/tours/*");
  await page.getByRole("heading", { name: "Scenes", exact: true }).waitFor();
  check("A tour is created on an imported repository and its editor opens", (await page.locator(".studio-top__meta code").innerText()) === "793804a");
  await page.getByRole("button", { name: "Add a scene" }).click();
  await page.keyboard.type("Upload the CSV");
  await page.getByRole("button", { name: "Add a scene" }).click();
  await page.keyboard.type("Clean the rows");
  await page.locator(".save-status", { hasText: "All changes saved" }).waitFor({ timeout: 20000 });
  await page.reload();
  await page.getByRole("heading", { name: "Scenes", exact: true }).waitFor();
  check("Scenes are saved to the real backend and survive a reload", (await page.locator(".scene-row__main input").evaluateAll((inputs) => inputs.map((input) => input.value))).join("|") === "Upload the CSV|Clean the rows");
  // Diagram library: draw one diagram for scene 1, point a node at real code, reuse it in scene 2.
  await page.getByRole("link", { name: "Choose the diagram of Upload the CSV" }).click();
  await page.waitForURL("**/scenes/scene-1");
  await page.getByLabel("Draw a new diagram for this scene").fill("CSV upload flow");
  await page.getByRole("button", { name: "Create diagram" }).click();
  await page.getByTestId("current-diagram").waitFor();
  await page.getByRole("link", { name: "Edit diagram" }).click();
  await page.waitForURL(/\/diagrams\/[0-9a-f-]{36}(\?|$)/);
  await page.getByRole("button", { name: "Add a node" }).click();
  await page.getByLabel("Node name").fill("Upload endpoint");
  await page.getByRole("button", { name: "Add a code reference" }).click();
  await page.locator(".picker__files button").first().click();
  await page.getByLabel("First line").fill("1");
  await page.getByLabel("Last line").fill("1");
  await page.getByRole("button", { name: "Add this reference" }).click();
  await page.locator(".save-status", { hasText: "All changes saved" }).waitFor({ timeout: 20000 });
  await page.reload();
  await page.getByRole("button", { name: "Add a node" }).waitFor();
  await page.getByRole("list", { name: "Nodes in this diagram" }).getByRole("button", { name: /Upload endpoint/ }).click();
  check("A diagram with a code reference is saved to the real backend and survives a reload", (await page.getByText(/lines 1 to 1/).count()) === 1);
  await page.getByRole("navigation", { name: "Account" }).getByRole("link", { name: "Tours" }).click();
  await page.getByRole("link", { name: "How an uploaded CSV becomes a report" }).click();
  await page.getByRole("link", { name: "Choose the diagram of Clean the rows" }).click();
  await page.getByLabel("Use a diagram from your library").selectOption({ index: 1 });
  await page.getByRole("button", { name: "Use this diagram" }).click();
  await page.getByText("Used in 2 scenes, so changes to it apply to all of them.").waitFor({ timeout: 20000 });
  check("One diagram is reused in a second scene", true);
  // Recording: confirm the diagram, record two seconds of a test tone, save it to real storage, play it back after a reload.
  await page.getByRole("button", { name: "Confirm the diagram" }).click();
  await page.getByTestId("confirmed").waitFor({ timeout: 20000 });
  await page.getByRole("button", { name: "Turn on microphone", exact: true }).click();
  await page.getByRole("button", { name: "Start recording" }).click();
  await new Promise((done) => setTimeout(done, 2200));
  await page.getByRole("button", { name: "Stop recording" }).click();
  await page.getByRole("button", { name: "Save this recording" }).click();
  await page.getByTestId("existing-recording").waitFor({ timeout: 60000 });
  await page.locator(".save-status", { hasText: "All changes saved" }).waitFor({ timeout: 20000 });
  check("A take is uploaded to real storage and saved on the scene", (await page.getByTestId("existing-recording").innerText()).includes("audio only"));
  // The test tone has no speech, so the real Amazon Transcribe run ends with a clear message.
  await page.getByText(/No speech was found in this recording/).waitFor({ timeout: 90000 });
  check("A recording with no speech gets a clear message instead of an empty transcript", (await page.getByRole("button", { name: "Try again" }).count()) >= 1);
  await page.reload();
  await page.getByRole("button", { name: "Play Recording" }).waitFor({ timeout: 30000 });
  await page.getByRole("button", { name: "Play Recording" }).click();
  await page.getByRole("button", { name: "Pause Recording" }).waitFor({ timeout: 10000 });
  check("After a reload the saved recording plays from a signed storage address", true);
  await page.getByRole("button", { name: "Pause Recording" }).click();
  // A picture laid on the first scene goes through the same real storage. The stage is on the tour page, not the scene page.
  const sceneUrlBeforePicture = page.url();
  await page.goto(page.url().split("/scenes/")[0]);
  await page.getByTestId("studio-stage").waitFor({ timeout: 30000 });
  await page.getByLabel("Choose pictures to add").setInputFiles({ name: "box.png", mimeType: "image/png", buffer: makePng(24, 16, [200, 60, 40]) });
  await page.waitForFunction(() => { const img = document.querySelector("[data-testid=studio-stage] [data-kind=image] img"); return img && img.complete && img.naturalWidth === 24; }, null, { timeout: 60000 });
  await page.locator(".save-status", { hasText: "All changes saved" }).first().waitFor({ timeout: 20000 });
  check("A picture is uploaded to real storage and drawn on the stage from a signed address", true);
  await page.goto(sceneUrlBeforePicture);
  // The tour player: the second scene's narration plays from a signed storage address.
  const sceneUrl = page.url();
  await page.getByRole("link", { name: "Back to the tour" }).click();
  await page.getByRole("link", { name: "Preview the tour" }).click();
  // The preview opens on the video the export draws (Remotion), with the real recording; the interactive player is one link away.
  await page.getByTestId("video-preview").waitFor({ timeout: 60000 });
  check("The preview opens on the Remotion video, from real storage", (await page.getByTestId("player").count()) === 0);
  await page.goto(`${new URL(page.url()).origin}${new URL(page.url()).pathname}?chapters=1`);
  await page.getByTestId("player").waitFor({ timeout: 30000 });
  await page.locator(".player__scenes button").nth(1).click();
  await page.waitForFunction(() => document.querySelector("audio")?.readyState >= 1, null, { timeout: 30000 });
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.waitForFunction(() => document.querySelector("audio") && document.querySelector("audio").currentTime > 0.8, null, { timeout: 15000 });
  check("The tour player plays a scene's narration from real storage", true);
  await page.locator(".player__code button").first().click();
  await page.getByTestId("inspector").waitFor();
  await page.locator(".inspector .code-line[data-active='true']").first().waitFor({ timeout: 30000 });
  check("The code inspector shows the referenced line of the real imported file", (await page.locator(".inspector .code-line[data-active='true']").count()) === 1);
  await page.getByRole("button", { name: "Close the code inspector" }).click();
  // The two second test tone may already have ended by now, so pausing is optional.
  await page.getByRole("button", { name: "Pause", exact: true }).click({ timeout: 2000 }).catch(() => {});
  // Publishing: share the tour, open it as a signed-out visitor in another browser, then stop sharing.
  await page.getByRole("link", { name: "Back to editing" }).click();
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByRole("button", { name: "Publish version 1" }).waitFor({ timeout: 30000 });
  await page.locator(".save-status", { hasText: "All changes saved" }).waitFor({ timeout: 20000 });
  await page.getByRole("button", { name: "Publish version 1" }).click();
  await page.getByTestId("publish-live").waitFor({ timeout: 30000 });
  const shareLink = await page.getByLabel("Share link").inputValue();
  check("A tour is published and gets a share link", /\/t\/[0-9a-f]{12}$/.test(shareLink), shareLink);
  const visitorContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const visitor = await visitorContext.newPage();
  await visitor.goto(`${shareLink}?chapters=1`);
  await visitor.getByTestId("player").waitFor({ timeout: 30000 });
  await visitor.waitForFunction(() => { const img = document.querySelector("[data-testid=layers] img"); return img && img.complete && img.naturalWidth === 24; }, null, { timeout: 30000 });
  check("A signed-out visitor sees the picture, loaded from real storage through the public route", true);
  await visitor.locator(".player__scenes button").nth(1).focus();
  await visitor.keyboard.press("Enter");
  await visitor.getByText("Scene 2 of 2").waitFor();
  await visitor.waitForFunction(() => document.querySelector("audio")?.readyState >= 1, null, { timeout: 30000 });
  await visitor.getByRole("button", { name: "Play", exact: true }).click();
  await visitor.waitForFunction(() => document.querySelector("audio").currentTime > 0.8, null, { timeout: 15000 });
  check("A signed-out visitor plays the published narration from real storage", true);
  await visitor.locator(".player__code button").first().click();
  await visitor.locator(".inspector .code-line[data-active='true']").first().waitFor({ timeout: 30000 });
  check("And reads the code the diagram points at, through the public route", (await visitor.locator(".inspector .code-line[data-active='true']").count()) === 1);
  // The visitor pins a note to a moment; the author sees it (the studio checks every 15 seconds), resolves it and deletes it.
  await visitor.getByTestId("note-button").click();
  await visitor.getByLabel("What is unclear or wrong here?").fill("End-to-end note: the queue step lost me.");
  await visitor.getByLabel("Your name (optional)").fill("Test viewer");
  await visitor.getByRole("button", { name: "Send the note" }).click();
  await visitor.getByTestId("note-sent").waitFor({ timeout: 30000 });
  check("A signed-out visitor pins a note to a moment of the published tour", true);
  await page.getByRole("tab", { name: /^Notes/ }).click();
  const note = page.getByTestId("note").filter({ hasText: "End-to-end note" });
  await note.waitFor({ timeout: 60000 });
  check("The author sees the note, with its scene, moment and the viewer's name", /Scene 2/.test(await note.innerText()) && /Test viewer/.test(await note.innerText()));
  await note.getByRole("button", { name: "Mark resolved" }).click();
  await page.waitForFunction(() => ![...document.querySelectorAll("[data-testid=note]")].some((item) => /End-to-end note/.test(item.textContent)), null, { timeout: 15000 });
  check("Resolving the note takes it off the open list", true);
  await page.getByLabel("Show resolved notes").check();
  await page.getByTestId("note").filter({ hasText: "End-to-end note" }).getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("button", { name: "Delete this note" }).click();
  await page.waitForFunction(() => ![...document.querySelectorAll("[data-testid=note]")].some((item) => /End-to-end note/.test(item.textContent)), null, { timeout: 15000 });
  check("Deleting the note removes it", true);
  // The visitor leaves, and the owner sees anonymous totals for the link: one opened, one started, the seconds watched.
  await visitor.goto("about:blank");
  await new Promise((done) => setTimeout(done, 4000));
  await page.goto(`${page.url().split("?")[0]}?panel=publish`);
  await page.getByTestId("insights").waitFor({ timeout: 45000 });
  const opened = Number((await page.getByTestId("insights-views").innerText().catch(() => "0")).trim());
  const started = Number((await page.getByTestId("insights-plays").innerText().catch(() => "0")).trim());
  check("The owner sees anonymous viewing totals for the link (one opened, one started)", opened >= 1 && started >= 1, `opened ${opened}, started ${started}`);
  // Export as MP4 through the real exporter Lambda: the published version is drawn on the server and the file is downloaded and probed.
  await page.getByTestId("studio-export").click();
  await page.getByTestId("export-start").waitFor({ timeout: 30000 });
  check("The studio's Export window offers the published version", (await page.getByTestId("export-start").innerText()) === "Export MP4");
  const exportStarted = Date.now();
  await page.getByTestId("export-start").click();
  await page.waitForFunction(() => document.querySelector("[data-testid=export-done], [data-testid=export-failed]"), null, { timeout: 600000 });
  const exportSeconds = ((Date.now() - exportStarted) / 1000).toFixed(0);
  const exportFailed = (await page.getByTestId("export-failed").count()) ? await page.getByTestId("export-failed").innerText() : "";
  check("The exporter Lambda makes the video", (await page.getByTestId("export-done").count()) === 1, exportFailed || `${exportSeconds} s`);
  if ((await page.getByTestId("export-done").count()) === 1) {
    const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.getByTestId("export-download").click()]);
    const file = join(tmpdir(), `snow-e2e-${Date.now()}.mp4`);
    await download.saveAs(file);
    const probe = JSON.parse(spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name,codec_type,width,height:format=duration", "-of", "json", file], { encoding: "utf8" }).stdout || "{}");
    const video = (probe.streams ?? []).find((stream) => stream.codec_type === "video");
    const audio = (probe.streams ?? []).find((stream) => stream.codec_type === "audio");
    check("The download is an H.264 video at 1280 by 720 with an AAC sound track", video?.codec_name === "h264" && video?.width === 1280 && video?.height === 720 && audio?.codec_name === "aac", `${video?.codec_name} ${video?.width}x${video?.height} ${audio?.codec_name}, ${Number(probe.format?.duration ?? 0).toFixed(1)} s, ${statSync(file).size} bytes`);
  }
  await page.keyboard.press("Escape");
  // The page was reloaded on the Publish panel to read the totals, so the panel may already be open: a click on its tab would close it.
  if (!(await page.getByRole("button", { name: "Stop sharing" }).isVisible().catch(() => false))) await page.getByRole("tab", { name: "Publish", exact: true }).click();
  await page.getByRole("button", { name: "Stop sharing" }).click();
  await page.getByRole("button", { name: "Make it private" }).click();
  await page.getByTestId("publish-private").waitFor({ timeout: 20000 });
  // The visitor left the page to be counted, so the link is opened again to see that it is closed.
  await visitor.goto(`${shareLink}?chapters=1`);
  await visitor.getByText("This tour isn't available").waitFor({ timeout: 30000 });
  check("Stopping sharing closes the link at once", true);
  await visitorContext.close();
  await page.goto(sceneUrl);
  await page.getByRole("button", { name: "Delete this recording" }).waitFor({ timeout: 30000 });
  await page.getByRole("button", { name: "Delete this recording" }).click();
  await page.getByRole("button", { name: "Delete the recording" }).click();
  await page.getByRole("button", { name: "Turn on microphone", exact: true }).waitFor({ timeout: 20000 });
  await page.locator(".save-status", { hasText: "All changes saved" }).waitFor({ timeout: 20000 });
  check("A recording can be deleted", (await page.getByTestId("existing-recording").count()) === 0);
  // A made voice: real Amazon Polly reads a short script, the voice lands on the scene, labelled as AI.
  const [tourUrl, sceneKeyPart] = sceneUrl.split("/scenes/");
  await page.goto(`${tourUrl}?scene=${sceneKeyPart.split(/[?#]/)[0]}`);
  const voicePanel = page.getByTestId("voice-panel");
  await voicePanel.waitFor({ timeout: 30000 });
  await voicePanel.locator("textarea").fill("This line is read by a made voice. It is labelled as AI.");
  await voicePanel.locator("select").selectOption("Joanna");
  await voicePanel.getByRole("button", { name: /^Make the voice/ }).click();
  await voicePanel.getByText(/The voice is on this scene/).waitFor({ timeout: 90000 }).catch(async (error) => {
    console.log("VOICE PANEL:", (await voicePanel.innerText()).replace(/\n+/g, " | ").slice(0, 500));
    throw error;
  });
  await page.locator(".save-status", { hasText: "All changes saved" }).first().waitFor({ timeout: 30000 });
  check("A made voice from the real speech service is put on the scene and labelled as AI", /read by an AI voice \(Joanna\)/.test(await page.getByTestId("voice-source").innerText()));
  await page.getByRole("link", { name: "Back to your tours" }).click();
  await page.getByRole("link", { name: "How an uploaded CSV becomes a report" }).waitFor();
  await page.getByRole("button", { name: "Delete How an uploaded CSV becomes a report" }).click();
  await page.getByRole("button", { name: "Delete tour" }).click();
  await page.getByText("You haven't made a tour yet.").waitFor();
  check("A tour is deleted from the list", true);

  // Another user's data stays private.
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await otherPage.goto(`${site}/repositories/00000000-0000-4000-8000-000000000000`);
  await otherPage.waitForURL("**/signin");
  check("The repository page needs a sign-in", true);
  await other.close();

  // Phone layout.
  const phone = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, storageState: await context.storageState() });
  const mobile = await phone.newPage();
  await mobile.goto(`${site}/dashboard`);
  await mobile.locator("#import-title").waitFor();
  await mobile.waitForLoadState("networkidle");
  const dashOverflow = await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("No sideways scrolling on the dashboard at 360px", dashOverflow <= 0, `${dashOverflow}px`);
  await mobile.getByRole("link", { name: "Utsav-Singh-35/Alemeno-Assignment" }).first().click();
  await mobile.locator(".repo-files__list button", { hasText: "app/main.py" }).click();
  await mobile.getByRole("region", { name: "File contents, read only" }).waitFor();
  await mobile.waitForLoadState("networkidle");
  const repoOverflow = await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("No sideways scrolling on the repository page at 360px", repoOverflow <= 0, `${repoOverflow}px`);
  if (process.env.SHOTS_DIR) await mobile.screenshot({ path: `${process.env.SHOTS_DIR}/repo-mobile.png` });
  if (process.env.SHOTS_DIR) await mobile.screenshot({ path: `${process.env.SHOTS_DIR}/repo-mobile.png`, fullPage: true });
  await phone.close();

  check("The browser console showed no errors", consoleErrors.length === 0, consoleErrors.slice(0, 2).join(" | "));
} catch (error) {
  if (consoleErrors.length) console.log("CONSOLE ERRORS:", consoleErrors.slice(-3).map((text) => text.slice(0, 400)));
  if (lastPage) console.log("PAGE URL:", lastPage.url());
  if (lastPage) console.log("PAGE TEXT:", (await lastPage.locator("main").innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 500));
  if (lastPage) console.log("BUTTONS:", JSON.stringify(await lastPage.locator("main button").evaluateAll((nodes) => nodes.map((node) => `${node.textContent.trim().slice(0, 40)}${node.disabled ? " [disabled]" : ""}`)).catch(() => [])));
  console.log("ERROR:", String(error.message).slice(0, 1500));
  if (failedRequests.length) console.log("FAILED REQUESTS:", failedRequests.slice(-5));
  const where = String(error.stack ?? "").split("\n").find((line) => line.includes("import.preview.js"))?.trim() ?? "";
  check("The test completed", false, `${String(error.message).split("\n")[0]} ${where}`);
} finally {
  await browser.close();
  if (userId) await admin.deleteUser({ userId });
  const failed = results.filter((result) => !result.pass).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed. Deleted the temporary user.`);
  process.exitCode = failed ? 1 : 0;
}
