// Browser test of designed scenes in the PLAYER, LOCAL only (task 50). A visitor opens a shared tour whose first scene has a designed version:
// it must play in a sandboxed iframe (never in the page), show the scene's picture, follow the playhead, fall back to the simple version when its
// code is broken or the viewer's tour is drawn for the export tool, and leave an ordinary scene alone. The audit server answers the public routes.
// Run:  cd frontend; $env:PORT=5198; npx vite --config vite.audit.config.js      (another terminal)      then      node test/designed-player.local.js
import { existsSync } from "node:fs";
import { chromium } from "playwright-core";
import { axeCheck } from "./lib/axe-check.js";
const BASE = process.env.AUDIT_URL ?? "http://localhost:5198";
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE)) throw new Error("Refusing to run: the audit server must be on this computer.");
const chromePath = [process.env.CHROME_PATH, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe", "/usr/bin/google-chrome"].find((candidate) => candidate && existsSync(candidate));
if (!chromePath) throw new Error("Chrome was not found. Set CHROME_PATH to its executable.");
const results = [];
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
function check(name, pass, detail = "") {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${pass || !detail ? "" : `  (${String(detail).slice(0, 300)})`}`);
}
const browser = await chromium.launch({ executablePath: chromePath, headless: true });
const errors = [];
const watch = (page) => {
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    // A scene that is broken on purpose logs its own error; that is the test, not a fault.
    if (message.type() === "error" && !/Failed to load resource|broken on purpose/.test(message.text())) errors.push(message.text());
  });
};
const frameOf = (page) => page.frames().find((frame) => frame.url().includes("/scene-sandbox/"));
const frameText = async (page) => ((await frameOf(page)?.evaluate(() => document.body.innerText).catch(() => "")) ?? "").replace(/\s+/g, " ");
async function visitor(path, { signedOut = true } = {}) {
  const context = await browser.newContext({ viewport: { width: 1300, height: 900 } });
  await context.addInitScript((out) => {
    if (window.top !== window) return;
    if (out) window.localStorage.setItem("audit-signed-out", "1");
    window.localStorage.setItem("snow.onboarding", JSON.stringify({ status: "dismissed", index: 0, offered: true }));
  }, signedOut);
  const page = await context.newPage();
  watch(page);
  await page.goto(`${BASE}${path}`);
  return { page, context };
}
try {
  // ---- a visitor with a designed scene ---------------------------------------------------------------------------------------------------------
  {
    const { page, context } = await visitor("/t/aaaaaaaaaaaa");
    await page.getByTestId("player").waitFor({ timeout: 30000 });
    await page.getByTestId("sandboxed-scene").waitFor({ timeout: 30000 });
    await page.waitForFunction(() => document.querySelector('[data-testid="sandboxed-scene"]')?.getAttribute("data-state") === "ready", null, { timeout: 30000 });
    await sleep(1500);
    check("A visitor's player runs the designed scene in an iframe that allows scripts and nothing else", (await page.locator('[data-testid="sandboxed-scene"] iframe').getAttribute("sandbox")) === "allow-scripts");
    const text = await frameText(page);
    check("The sandbox draws the designed scene's words", /Designed words/.test(text), text.slice(0, 160));
    check("It does not also draw the simple version underneath", (await page.getByText("SIMPLE VERSION").count()) === 0);
    check("A paused scene rests on its finished frame, not on an empty stage", /FRAME 1\d\d|FRAME 2\d\d/.test(text), text.slice(0, 120));
    const picture = await frameOf(page).evaluate(() => Array.from(document.images).some((image) => image.src.startsWith("data:image/") && image.complete && image.naturalWidth > 0));
    check("The scene's picture reaches the frame as a data address, through the public picture route", picture);
    check("The scene's own player controls are on the page, outside the frame", (await page.getByTestId("scene-announce").count()) === 1);
    check("The page has one main heading, the tour's name, as an h1", (await page.locator("h1").count()) === 1 && /A designed public tour/.test(await page.locator("h1").innerText()));
    const outside = await page.evaluate(() => performance.getEntriesByType("resource").map((entry) => entry.name).filter((name) => !name.startsWith(location.origin) && !name.startsWith("data:") && !name.startsWith("blob:")));
    check("Nothing outside this computer was requested", outside.length === 0, outside.join(" | "));
    // Playing moves the scene's clock.
    await page.getByTestId("player").focus();
    await page.keyboard.press("Space");
    await sleep(1800);
    const playing = await frameText(page);
    await page.keyboard.press("Space");
    const frameNow = Number(/FRAME (\d+)/.exec(playing)?.[1]);
    check("Playing moves the designed scene along with the player's clock", Number.isFinite(frameNow) && frameNow < 255 && frameNow > 5, playing.slice(0, 100));
    check("No script errors on the visitor's page", errors.length === 0, errors.slice(0, 2).join(" | "));
    const violations = await axeCheck(page);
    check("The visitor's page has no accessibility violations", violations.length === 0, violations.map((violation) => `${violation.id} (${violation.count}): ${violation.places[0]?.target}`).join(" | "));
    await context.close();
  }
  // ---- a scene whose code throws ---------------------------------------------------------------------------------------------------------------------
  {
    const { page, context } = await visitor("/t/bbbbbbbbbbbb");
    await page.getByTestId("player").waitFor({ timeout: 30000 });
    await page.getByText("SIMPLE VERSION").waitFor({ timeout: 30000 });
    check("A designed scene that throws is replaced by the scene's simple version, for the visitor", (await page.getByText("SIMPLE VERSION").count()) >= 1);
    check("...and the player itself keeps working", await page.getByTestId("scene-announce").isVisible());
    await context.close();
  }
  // ---- the export tool's page --------------------------------------------------------------------------------------------------------------------------
  {
    const { page, context } = await visitor("/t/aaaaaaaaaaaa?render=1");
    await page.getByTestId("player").waitFor({ timeout: 30000 });
    await sleep(1500);
    check("The export tool's page shows the simple version and never starts a sandbox (it takes exact frames)", (await page.getByTestId("sandboxed-scene").count()) === 0 && (await page.getByText("SIMPLE VERSION").count()) >= 1);
    await context.close();
  }
  // ---- another scene of the same tour is left alone -------------------------------------------------------------------------------------------------------
  {
    const { page, context } = await visitor("/t/aaaaaaaaaaaa?chapters=1");
    await page.getByTestId("player").waitFor({ timeout: 30000 });
    await page.getByTestId("sandboxed-scene").waitFor({ timeout: 30000 });
    await page.getByTestId("player").focus();
    await page.keyboard.press("n");
    await page.getByText("Plain second scene").waitFor({ timeout: 15000 });
    check("The next, ordinary scene is drawn as before, and the sandbox is gone from the page", (await page.getByTestId("sandboxed-scene").count()) === 0);
    await page.getByTestId("player").focus();
    await page.keyboard.press("p");
    await page.getByTestId("sandboxed-scene").waitFor({ timeout: 15000 });
    check("Going back to the designed scene brings the sandbox back", true);
    await context.close();
  }
} finally {
  await browser.close();
}
const failed = results.filter((result) => !result.pass).length;
console.log(`\n${results.length - failed} of ${results.length} checks passed.`);
process.exit(failed ? 1 : 0);
