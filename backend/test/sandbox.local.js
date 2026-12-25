// Browser test of the designed-scene sandbox in the editor, LOCAL only (task 50). It mounts the real SandboxedScene from
// frontend/harness/sandbox.html in a real Chrome: the scene runs in a sandboxed iframe, is drawn by the video's own kit, follows the
// playhead, cannot reach the parent page, and a broken scene falls back to the simple version.
// Run:  node video/scripts/build-sandbox.mjs; cd frontend; $env:PORT=5199; npx vite      (another terminal)      then      node test/sandbox.local.js
import { existsSync } from "node:fs";
import { chromium } from "playwright-core";
const ORIGIN = process.env.HARNESS_ORIGIN ?? "http://localhost:5199";
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(ORIGIN)) throw new Error("Refusing to run: the harness must be on this computer.");
const chromePath = [process.env.CHROME_PATH, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe", "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((candidate) => candidate && existsSync(candidate));
if (!chromePath) throw new Error("Chrome was not found. Set CHROME_PATH to its executable.");
const results = [];
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
function check(name, pass, detail = "") {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${pass || !detail ? "" : `  (${String(detail).slice(0, 300)})`}`);
}
const browser = await chromium.launch({ executablePath: chromePath, headless: true });
const errors = [];
async function open(scene) {
  const context = await browser.newContext({ viewport: { width: 1100, height: 700 } });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(String(error)));
  // Errors logged inside the frame count too: a sandboxed frame has no storage, and a library that reads it would log an error here.
  page.on("console", (message) => { // The isolation probe below deliberately tries to navigate the top page from a sandboxed frame; Chrome logging that refusal is the sandbox working.
    if (message.type() === "error" && !/Failed to load resource|Unsafe attempt to initiate navigation|Blocked opening|this scene is broken on purpose/.test(message.text())) errors.push(message.text()); });
  const requests = [];
  page.on("request", (request) => requests.push(request.url()));
  await page.goto(`${ORIGIN}/harness/sandbox.html?scene=${scene}`);
  return { page, context, requests };
}
const frameOf = (page) => page.frames().find((frame) => frame.url().includes("/scene-sandbox/"));
const frameText = async (page) => ((await frameOf(page)?.evaluate(() => document.body.innerText).catch(() => "")) ?? "").replace(/\s+/g, " ");
try {
  // ---- a good scene ---------------------------------------------------------------------------------------------------------------------
  {
    const { page, context, requests } = await open("good");
    await page.waitForFunction(() => window.__status?.state === "ready", null, { timeout: 30000 });
    await sleep(800);
    // A scene paused at its start rests on its finished frame (all entrances done), not on frame 0 where nothing has come in yet.
    const visible = await frameOf(page).evaluate(() => Array.from(document.querySelectorAll("*")).filter((el) => el.childElementCount === 0 && (el.textContent ?? "").trim() && getComputedStyle(el).opacity !== "0" && Number(getComputedStyle(el).opacity) > 0.9).map((el) => el.textContent.trim()));
    check("Paused at its start the scene shows its words fully drawn, not an empty stage", visible.some((word) => /Glioma/.test(word)) && visible.length >= 3, visible.slice(0, 5).join(" | "));
    const iframe = page.locator("iframe");
    check("The scene runs in an iframe that allows scripts and nothing else", (await iframe.getAttribute("sandbox")) === "allow-scripts");
    check("The iframe has no allow-same-origin, so it has no cookies, no storage and no way into this page", !/same-origin/.test((await iframe.getAttribute("sandbox")) ?? ""));
    check("The frame is the sandbox page", Boolean(frameOf(page)));
    const text = await frameText(page);
    check("The kit draws the scene's own facts in the frame", /Glioma/.test(text) && /\d+\.\d\d%/.test(text), text.slice(0, 160));
    check("The frame shows the finished frame when paused at the start (frame 255 of 300)", /FRAME 255/.test(text), text.slice(0, 120));
    await page.evaluate(() => window.__setMs(2000));
    await page.waitForFunction(() => true);
    await sleep(500);
    check("Moving the playhead to 2 s draws frame 60", /FRAME 60/.test(await frameText(page)), (await frameText(page)).slice(0, 120));
    await page.evaluate(() => window.__setMs(9999));
    await sleep(500);
    check("The count-up reaches the real figure by the end", /99\.08%/.test(await frameText(page)), (await frameText(page)).slice(0, 120));
    check("The last moment of a 10 s scene is frame 299", /FRAME 299/.test(await frameText(page)));
    await page.evaluate(() => window.__setMs(99999));
    await sleep(500);
    check("A playhead past the end stays on the last frame", /FRAME 299/.test(await frameText(page)));
    const hasImage = await frameOf(page).evaluate(() => Array.from(document.images).some((image) => image.src.startsWith("data:image/") && image.complete));
    check("The picture reaches the frame as a data address", hasImage);
    const outside = requests.filter((url) => !/^(http:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(url));
    check("Nothing outside this computer was requested", outside.length === 0, outside.join(" | "));
    const fromFrame = requests.filter((url) => url.includes("/scene-sandbox/")).map((url) => new URL(url).pathname);
    check("The frame loaded only its own page and script", fromFrame.every((path) => /^\/scene-sandbox\/(index\.html|scene-sandbox\.js)$/.test(path)), fromFrame.join(" | "));
    await context.close();
  }
  // ---- the frame cannot reach this page ---------------------------------------------------------------------------------------------------
  {
    const { page, context } = await open("good");
    await page.waitForFunction(() => typeof window.__probeIsolation === "function");
    const probe = await page.evaluate(() => window.__probeIsolation());
    check("A frame with the editor's attributes cannot read this page's cookie", probe.ownCookie === "blocked" || !String(probe.ownCookie).includes("parent_secret"), JSON.stringify(probe));
    check("It cannot read this page's storage", probe.ownStorage === "blocked", JSON.stringify(probe));
    check("It cannot read this page's document", probe.parentTitle === "blocked", JSON.stringify(probe));
    check("It cannot read where this page is", probe.topLocation === "blocked", JSON.stringify(probe));
    check("It has an opaque origin", probe.origin === "null", JSON.stringify(probe));
    check("It cannot send this page somewhere else", probe.navigated === "blocked", JSON.stringify(probe));
    check("It cannot open a window", probe.popup === "blocked" || probe.popup === "null", JSON.stringify(probe));
    check("This page still has its cookie and storage, untouched", await page.evaluate(() => document.cookie.includes("parent_secret=1") && localStorage.getItem("parent_secret") === "1"));
    await context.close();
  }
  // ---- a scene that reaches for the page's secrets by name -----------------------------------------------------------------------------------
  {
    const { page, context } = await open("hostile");
    await page.waitForFunction(() => window.__status?.state === "ready", null, { timeout: 30000 });
    await sleep(800);
    const text = await frameText(page);
    check("A scene that reads the cookie, the parent or storage by name finds nothing", /cookie-blocked/.test(text) && /parent-blocked/.test(text) && /storage-blocked/.test(text), text.slice(0, 200));
    await context.close();
  }
  // ---- a broken scene --------------------------------------------------------------------------------------------------------------------
  {
    const { page, context } = await open("broken");
    await page.getByTestId("fallback").waitFor({ timeout: 30000 });
    check("A scene that throws is replaced by the simple version", /simple version/.test(await page.getByTestId("fallback").innerText()));
    check("The editor itself does not crash", (await page.evaluate(() => window.__status?.state)) === "failed");
    await context.close();
  }
} finally {
  await browser.close();
}
check("No script errors in the editor's page", errors.length === 0, errors.slice(0, 2).join(" | "));
const failed = results.filter((result) => !result.pass).length;
console.log(`\n${results.length - failed} of ${results.length} checks passed.`);
process.exit(failed ? 1 : 0);
