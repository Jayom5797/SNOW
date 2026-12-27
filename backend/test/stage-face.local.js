// Browser test of the presenter's camera on the editor's Remotion stage, LOCAL only. It mounts the real RemotionStage and overlay from
// frontend/harness/stage.html?face=1 (a development page; it needs only the frontend dev server, not the backend) and drives them in a
// real Chrome: the camera is drawn inside the video's own frame, it can be selected, dragged, nudged with the keys, resized, and put
// back in its corner, and the layout it makes is the one the export draws.
// Run:  cd frontend; $env:PORT=5199; npx vite      (in another terminal)      then      node test/stage-face.local.js
import { existsSync } from "node:fs";
import { chromium } from "playwright-core";
const BASE = process.env.HARNESS_URL ?? "http://localhost:5199/harness/stage.html?face=1&only=diagram";
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(BASE)) throw new Error("Refusing to run: the harness must be on this computer.");
const chromePath = [process.env.CHROME_PATH, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe", "/usr/bin/google-chrome"].find((path) => path && existsSync(path));
if (!chromePath) throw new Error("Chrome was not found. Set CHROME_PATH to its executable.");
const results = [];
const errors = [];
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
function check(name, pass, detail = "") {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}
const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) errors.push(message.text());
  });
  await page.goto(BASE);
  await page.getByTestId("remotion-stage").waitFor({ timeout: 30000 });
  await page.getByTestId("so-face-camera").waitFor({ timeout: 30000 });
  await sleep(500);
  const layout = () => page.evaluate(() => window.__stage.faceLayout);
  const stage = () => page.locator('[data-testid="remotion-stage"] .rstage__player').boundingBox();
  const face = () => page.locator("[data-face]").boundingBox();
  const overlay = () => page.getByTestId("so-face-camera").boundingBox();
  // ---- drawn inside the video's frame ---------------------------------------------------------------------------------------------------------
  check("The camera picture is drawn inside the stage's own frame", (await page.locator('[data-testid="remotion-stage"] [data-face] [data-testid="face-picture"]').count()) === 1);
  const s0 = await stage();
  const f0 = await face();
  check("It sits in the bottom right corner, a quarter of the width, as a circle", f0.x > s0.x + s0.width * 0.7 && f0.y > s0.y + s0.height * 0.5 && Math.abs(f0.width / s0.width - 0.24) < 0.02 && Math.abs(f0.width - f0.height) < 3, JSON.stringify(f0));
  const o0 = await overlay();
  check("The selection box lines up with the picture", Math.abs(o0.x - f0.x) < 3 && Math.abs(o0.y - f0.y) < 3 && Math.abs(o0.width - f0.width) < 3, `${JSON.stringify(o0)} vs ${JSON.stringify(f0)}`);
  check("Nothing is selected yet, and the layout is a preset (no x, y or w)", (await layout()).x === undefined);
  // ---- drag ----------------------------------------------------------------------------------------------------------------------------------
  await page.mouse.move(o0.x + o0.width / 2, o0.y + o0.height / 2);
  await page.mouse.down();
  await page.mouse.move(o0.x + o0.width / 2 - 200, o0.y + o0.height / 2 - 150, { steps: 8 });
  await page.mouse.up();
  await sleep(300);
  const dragged = await layout();
  check("Dragging selects the camera and places it by hand (x, y and w are stored)", Number.isInteger(dragged.x) && Number.isInteger(dragged.y) && Number.isInteger(dragged.w) && (await page.evaluate(() => window.__stage.selected?.kind)) === "face", JSON.stringify(dragged));
  const f1 = await face();
  check("It moved up and to the left by the distance of the drag", Math.abs(f1.x - (f0.x - 200)) < 6 && Math.abs(f1.y - (f0.y - 150)) < 6, `${f1.x - f0.x}, ${f1.y - f0.y}`);
  check("Its size did not change", Math.abs(f1.width - f0.width) < 3);
  check("The picture, the shape and the mirror are kept", dragged.shape === "round" && dragged.mirror === true && dragged.size === "medium");
  // ---- keyboard ------------------------------------------------------------------------------------------------------------------------------
  await page.getByTestId("so-face-camera").focus();
  const before = await layout();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  await sleep(200);
  const nudged = await layout();
  check("The arrow keys nudge it by one percent of the stage", nudged.x === before.x + 100 && nudged.y === before.y + 100, `${before.x},${before.y} -> ${nudged.x},${nudged.y}`);
  await page.keyboard.press("Alt+ArrowRight");
  await sleep(200);
  check("Alt with an arrow key makes it bigger", (await layout()).w > nudged.w, `${nudged.w} -> ${(await layout()).w}`);
  // ---- resize by the handle ------------------------------------------------------------------------------------------------------------------
  await page.getByTestId("so-handle").waitFor({ timeout: 5000 });
  const handle = await page.getByTestId("so-handle").boundingBox();
  const wBefore = (await layout()).w;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2 + 60, handle.y + handle.height / 2 + 60, { steps: 6 });
  await page.mouse.up();
  await sleep(300);
  check("Dragging its corner handle resizes it", (await layout()).w > wBefore, `${wBefore} -> ${(await layout()).w}`);
  // ---- back to the corner --------------------------------------------------------------------------------------------------------------------
  await page.getByTestId("so-face-camera").focus();
  await page.keyboard.press("Home");
  await sleep(300);
  const home = await layout();
  check("Home puts it back in its corner, keeping roughly its size", home.x === undefined && ["small", "medium", "large"].includes(home.size));
  // ---- stays inside the stage ----------------------------------------------------------------------------------------------------------------
  const o1 = await overlay();
  await page.mouse.move(o1.x + o1.width / 2, o1.y + o1.height / 2);
  await page.mouse.down();
  await page.mouse.move(o1.x + o1.width / 2 + 900, o1.y + o1.height / 2 + 900, { steps: 8 });
  await page.mouse.up();
  await sleep(300);
  const s1 = await stage();
  const f2 = await face();
  check("It can't be dragged out of the stage", f2.x + f2.width <= s1.x + s1.width + 2 && f2.y + f2.height <= s1.y + s1.height + 2);
  check("The diagram and the heading are still there", (await page.locator("[data-node-key]").count()) === 3);
  check("No script errors", errors.length === 0, errors.slice(0, 3).join(" | "));
} finally {
  await browser.close();
}
const failed = results.filter((result) => !result.pass).length;
console.log(`\n${results.length - failed} passed, ${failed} failed.`);
process.exit(failed ? 1 : 0);
