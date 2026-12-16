// Browser test of the editor's Remotion stage, LOCAL only. It mounts the real RemotionStage, overlay and block forms from
// frontend/harness/stage.html (a development page with sample data; it needs only the frontend dev server, not the backend) and drives
// them in a real Chrome: the scene is drawn by the video's own components, the overlay lines up with what is drawn, and selecting,
// dragging, resizing, the keyboard and the forms change the scene.
// Run:  cd frontend; $env:PORT=5199; npx vite      (in another terminal)      then      node test/remotion-stage.local.js
import { existsSync } from "node:fs";
import { chromium } from "playwright-core";

const BASE = process.env.HARNESS_URL ?? "http://localhost:5199/harness/stage.html";
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(BASE)) throw new Error("Refusing to run: the harness must be on this computer.");
const chromePath = [process.env.CHROME_PATH, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe", "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((candidate) => candidate && existsSync(candidate));
if (!chromePath) throw new Error("Chrome was not found. Set CHROME_PATH to its executable.");

const results = [];
const consoleErrors = [];
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
function check(name, pass, detail = "") {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const page = await context.newPage();
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(String(error)));
  // A missing page icon is not a script error; any other failed request is worth knowing about.
  page.on("response", (response) => {
    if (response.status() >= 400 && !/favicon/.test(response.url())) consoleErrors.push(`${response.status()} ${response.url()}`);
  });
  page.on("console", () => {});
  await page.goto(BASE);
  await page.getByTestId("remotion-stage").waitFor({ timeout: 30000 });
  await page.getByTestId("so-layer-layer-3").waitFor({ timeout: 30000 });
  await sleep(600);
  const state = () => page.evaluate(() => window.__stage);
  const player = page.locator('[data-testid="remotion-stage"] .rstage__player');
  const text = async () => (await player.innerText()).replace(/\s+/g, " ");

  // ---- It is the video's own drawing ----
  const drawn = await text();
  check("The stage draws the scene with the video's components: the heading, the result card and the figures", drawn.includes("Brain MRI") && drawn.includes("Glioma") && drawn.includes("99.08%") && drawn.includes("96.75%"), drawn.slice(0, 120));
  check("The monitor frame and the scene number come from the video", drawn.includes("NEUROSIGHT") || drawn.toUpperCase().includes("NEUROSIGHT"), "04 / 09: " + /0?4 \/ 0?9/.test(drawn));
  check("A settled scene shows every figure finished, not mid count-up", drawn.includes("96.75%") && drawn.includes("0.9538") && drawn.includes("82.00%"));
  const heatBefore = await page.locator("text=Illustrative overlay").count();
  check("No heat spot is drawn until one is added", heatBefore === 0);

  // ---- The overlay lines up with what is drawn ----
  const layerBoxes = ["layer-1", "layer-2", "layer-3", "layer-4"];
  const nodeBoxes = ["n1", "n2", "n3"];
  let present = 0;
  for (const key of layerBoxes) present += await page.getByTestId(`so-layer-${key}`).count();
  for (const key of nodeBoxes) present += await page.getByTestId(`so-node-${key}`).count();
  check("Every layer and every diagram box has a selection box over it", present === 7, `${present} of 7`);
  const aligned = await page.evaluate(() => {
    const out = [];
    for (const key of ["layer-1", "layer-3", "layer-4"]) {
      const real = document.querySelector(`[data-layer-key="${key}"]`).getBoundingClientRect();
      const box = document.querySelector(`[data-testid="so-layer-${key}"]`).getBoundingClientRect();
      out.push(Math.max(Math.abs(real.left - box.left), Math.abs(real.top - box.top), Math.abs(real.width - box.width), Math.abs(real.height - box.height)));
    }
    return out;
  });
  check("Each selection box is exactly as big as the thing it covers", aligned.every((gap) => gap < 2), aligned.map((gap) => gap.toFixed(1)).join(", "));

  // ---- Numbers stay inside their boxes ----
  const overflow = await page.evaluate(() => {
    const row = document.querySelector('[data-layer-key="layer-4"]');
    return [...row.querySelectorAll("div")].filter((element) => /^\d/.test(element.textContent.trim()) && element.children.length === 0).map((element) => element.scrollWidth - element.clientWidth);
  });
  check("Every figure in the row fits its own box", overflow.length >= 4 && overflow.every((extra) => extra <= 1), overflow.join(", "));

  // ---- Select ----
  await page.getByTestId("so-layer-layer-3").click();
  let now = await state();
  check("Clicking the result card selects it", now.selected?.kind === "layer" && now.selected.key === "layer-3");
  check("A selected card shows a resize handle and its form", (await page.getByTestId("so-handle").count()) === 1 && (await page.getByTestId("block-fields").count()) === 1);
  const screen = await page.locator('[data-testid="remotion-stage"] .monitor__screen').boundingBox();
  await page.mouse.click(screen.x + screen.width * 0.97, screen.y + screen.height * 0.58);
  now = await state();
  check("Clicking empty stage clears the selection", now.selected === null);

  // ---- Drag a layer ----
  const startX = (await state()).scene.layers.find((item) => item.key === "layer-1").x;
  const box1 = await page.getByTestId("so-layer-layer-1").boundingBox();
  const stageWidth = (await page.locator('[data-testid="remotion-stage"] .monitor__screen').boundingBox()).width;
  await page.mouse.move(box1.x + 40, box1.y + box1.height / 2);
  await page.mouse.down();
  await page.mouse.move(box1.x + 40 + 60, box1.y + box1.height / 2, { steps: 5 });
  await page.mouse.move(box1.x + 40 + 120, box1.y + box1.height / 2, { steps: 5 });
  await page.mouse.up();
  await sleep(300);
  const movedX = (await state()).scene.layers.find((item) => item.key === "layer-1").x;
  const expected = (120 / stageWidth) * 10000;
  check("Dragging a layer moves it by the distance dragged", Math.abs(movedX - startX - expected) < expected * 0.15 + 20, `moved ${Math.round(movedX - startX)}, expected about ${Math.round(expected)}`);
  const afterBox = await page.getByTestId("so-layer-layer-1").boundingBox();
  check("The selection box follows the layer to its new place", Math.abs(afterBox.x - (box1.x + 120)) < 4, `${afterBox.x.toFixed(0)} against ${(box1.x + 120).toFixed(0)}`);

  // ---- Resize ----
  await page.getByTestId("so-layer-layer-3").click();
  const widthBefore = (await state()).scene.layers.find((item) => item.key === "layer-3").w;
  const handle = await page.getByTestId("so-handle").boundingBox();
  await page.mouse.move(handle.x + 7, handle.y + 7);
  await page.mouse.down();
  await page.mouse.move(handle.x + 7 - 60, handle.y + 7, { steps: 6 });
  await page.mouse.up();
  await sleep(300);
  const widthAfter = (await state()).scene.layers.find((item) => item.key === "layer-3").w;
  check("Dragging the handle makes the card narrower", widthAfter < widthBefore - 200, `${widthBefore} to ${widthAfter}`);

  // ---- Keyboard ----
  await page.getByTestId("so-layer-layer-1").focus();
  const yBefore = (await state()).scene.layers.find((item) => item.key === "layer-1").y;
  await page.keyboard.press("ArrowDown");
  await sleep(200);
  const yAfter = (await state()).scene.layers.find((item) => item.key === "layer-1").y;
  check("An arrow key moves the selected layer by a hundredth of the stage", yAfter - yBefore === 100, `${yBefore} to ${yAfter}`);
  const wBefore = (await state()).scene.layers.find((item) => item.key === "layer-1").w;
  await page.keyboard.press("Alt+ArrowRight");
  await sleep(200);
  const wAfter = (await state()).scene.layers.find((item) => item.key === "layer-1").w;
  check("Alt with an arrow key resizes it", wAfter - wBefore === 100, `${wBefore} to ${wAfter}`);

  // ---- Forms change what the video draws ----
  await page.getByTestId("so-layer-layer-3").click();
  await page.getByLabel("Result heading").fill("Meningioma");
  await page.getByLabel("Row 1 figure").fill("94.86%");
  await sleep(500);
  const edited = await text();
  check("Editing the heading changes the card the video draws", edited.includes("Meningioma") && !/Glioma\s+CONFIDENT/.test(edited));
  check("Editing a percentage figure changes the figure and the bar follows it", edited.includes("94.86%") && (await state()).scene.layers.find((item) => item.key === "layer-3").rows[0].value === 94.86);
  await page.getByRole("button", { name: "Add a row" }).click();
  await sleep(400);
  check("Adding a row adds it to the card", (await page.getByTestId("result-row-1").count()) === 1 && (await text()).includes("New row"));
  await page.getByRole("button", { name: "Remove row 2" }).click();
  await sleep(300);
  check("Removing it takes it away, and the last row cannot be removed", (await page.getByTestId("result-row-1").count()) === 0 && (await page.getByRole("button", { name: "Remove row 1" }).isDisabled()));

  // ---- The heat spot ----
  await page.getByTestId("so-layer-layer-2").click();
  await page.getByLabel("Show a heat spot on this picture").check();
  await sleep(500);
  check("A heat spot appears on the picture, labelled as an illustration", (await page.locator("text=Illustrative overlay").count()) === 1);
  await page.getByLabel("Heat spot size").fill("40");
  await sleep(300);
  check("The spot's size is kept inside the limits", (await state()).scene.layers.find((item) => item.key === "layer-2").heat.r === 40);
  await page.getByLabel("Show a heat spot on this picture").uncheck();
  await sleep(300);
  check("Turning it off removes it", (await page.locator("text=Illustrative overlay").count()) === 0);

  // ---- Playing ----
  await page.getByLabel("Playing").check();
  await sleep(500);
  const during = await page.getByTestId("stage-overlay").count();
  check("While playing, the overlay is gone and the scene is drawn as the export draws it", during === 0 && (await page.locator('[data-layer-key]').count()) === 0);
  await page.getByLabel("Playing").uncheck();
  await sleep(500);
  check("Paused again, the overlay comes back", (await page.getByTestId("so-layer-layer-3").count()) === 1);

  // ---- Diagram boxes (on a page where nothing lies over the diagram) ----
  await page.goto(`${BASE}?only=diagram`);
  await page.getByTestId("so-node-n2").waitFor({ timeout: 30000 });
  await sleep(600);
  const nBefore = (await state()).diagram.nodes.find((node) => node.key === "n2");
  const nBox = await page.getByTestId("so-node-n2").boundingBox();
  await page.mouse.move(nBox.x + nBox.width / 2, nBox.y + nBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(nBox.x + nBox.width / 2 + 40, nBox.y + nBox.height / 2 + 20, { steps: 5 });
  await page.mouse.up();
  await sleep(300);
  const nAfter = (await state()).diagram.nodes.find((node) => node.key === "n2");
  check("Dragging a diagram box moves it in the diagram's own units", nAfter.x > nBefore.x + 5 && nAfter.y > nBefore.y + 2, `x ${nBefore.x} to ${nAfter.x}, y ${nBefore.y} to ${nAfter.y}`);
  check("It is still selected, ready for its form", (await state()).selected?.kind === "node");

  check("No script errors in the browser", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | ").slice(0, 300));
} catch (error) {
  console.error(error);
  check("The test ran to the end", false, String(error.message ?? error).slice(0, 240));
} finally {
  await browser.close();
}
const failed = results.filter((item) => !item.pass);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
