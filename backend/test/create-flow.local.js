// Browser test of the outline editor and the build board, LOCAL only. It mounts the real components from frontend/harness/create.html (a
// development page with sample data; it needs only the frontend dev server, not the backend) and drives them in a real Chrome: the
// outline can be read and changed, a change that breaks a rule says so and stops the button, and the build board shows each scene's state.
// Run:  cd frontend; $env:PORT=5199; npx vite      (in another terminal)      then      node test/create-flow.local.js
import { existsSync } from "node:fs";
import { chromium } from "playwright-core";

const BASE = process.env.HARNESS_URL ?? "http://localhost:5199/harness/create.html";
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(BASE)) throw new Error("Refusing to run: the harness must be on this computer.");
const chromePath = [process.env.CHROME_PATH, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe", "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((candidate) => candidate && existsSync(candidate));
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
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  const page = await context.newPage();
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(BASE);
  await page.getByTestId("outline-editor").waitFor({ timeout: 30000 });
  const state = () => page.evaluate(() => window.__create);

  // ---- Reading the outline ----
  check("Every scene of the outline is a row, with its number, layout, length and purpose", (await page.locator('[data-testid^="outline-scene-"]').count()) === 5 && (await page.getByLabel("Scene 3 layout").inputValue()) === "diagram" && (await page.getByLabel("Scene 3 length in seconds").inputValue()) === "8");
  check("The purpose is a sentence the creator can read and edit", (await page.getByLabel("Scene 2: what it is for").inputValue()).startsWith("Say what a bare classifier"));
  check("It says how many scenes and seconds there are", (await page.getByTestId("outline-total").innerText()).includes("5 scenes, 27 seconds"));
  check("A scene that uses a picture says which", (await page.getByTestId("outline-picture-3").innerText()).includes("glioma_sample.jpg"));
  check("A good outline can be built", await page.getByTestId("outline-confirm").isEnabled());
  check("No problems are shown for a good outline", (await page.getByTestId("outline-problems").count()) === 0);

  // ---- Changing it ----
  await page.getByLabel("Scene 2: what it is for").fill("Say that the answer needs a confidence and a reason");
  check("Editing a purpose changes the outline", (await state()).outline.scenes[1].purpose === "Say that the answer needs a confidence and a reason");
  await page.getByLabel("Scene 2 layout").selectOption("steps");
  check("Changing a layout changes the outline", (await state()).outline.scenes[1].layout === "steps");
  await page.getByLabel("Scene 2 length in seconds").fill("9");
  check("Changing a length changes the outline and the total", (await state()).outline.scenes[1].seconds === 9 && (await page.getByTestId("outline-total").innerText()).includes("31 seconds"));
  await page.getByLabel("Name of the video").fill("NeuroSight explained");
  await page.getByLabel("How it moves").selectOption("punchy");
  check("The name and the look can be changed", (await state()).outline.title === "NeuroSight explained" && (await state()).outline.look === "punchy");

  // ---- Order ----
  await page.getByRole("button", { name: "Move scene 2 down" }).click();
  check("Move down puts a scene after the next one", (await state()).outline.scenes.map((scene) => scene.layout).join(",") === "title,diagram,steps,result,end");
  await page.getByRole("button", { name: "Move scene 3 up" }).click();
  check("Move up puts it back", (await state()).outline.scenes[1].layout === "steps");
  check("The first scene cannot move up and the last cannot move down", (await page.getByRole("button", { name: "Move scene 1 up" }).isDisabled()) && (await page.getByRole("button", { name: "Move scene 5 down" }).isDisabled()));

  // ---- Adding and removing ----
  await page.getByLabel("Add a scene").selectOption("stats");
  const layouts = (await state()).outline.scenes.map((scene) => scene.layout);
  check("A new scene goes in before the end card", layouts.length === 6 && layouts[4] === "stats" && layouts[5] === "end", layouts.join(","));
  await page.getByRole("button", { name: "Remove scene 5" }).click();
  check("Remove takes a scene out", (await state()).outline.scenes.length === 5);

  // ---- A change that breaks a rule is said in words and stops the button ----
  await page.getByLabel("Scene 3: what it is for").fill("short");
  await page.getByTestId("outline-problems").waitFor();
  const said = await page.getByTestId("outline-problems").innerText();
  check("A purpose that is too short is named, with its scene", /scene 3: say in a sentence/.test(said), said.slice(0, 90));
  check("The build button waits until it is fixed", await page.getByTestId("outline-confirm").isDisabled());
  await page.getByLabel("Scene 3: what it is for").fill("Show how the models feed one meta learner");
  check("Fixing it brings the button back", (await page.getByTestId("outline-confirm").isEnabled()) && (await page.getByTestId("outline-problems").count()) === 0);
  await page.getByRole("button", { name: "Move scene 1 down" }).click();
  check("A title scene that is not first is refused in words", /title scene can only be the first/.test(await page.getByTestId("outline-problems").innerText()));
  await page.getByRole("button", { name: "Move scene 2 up" }).click();

  // ---- Confirming ----
  await page.getByTestId("outline-confirm").click();
  check("Pressing the button confirms once", (await state()).confirmed === 1);

  // ---- Keyboard ----
  await page.getByLabel("Scene 2 length in seconds").focus();
  await page.keyboard.press("Tab");
  check("The controls are reachable with the keyboard, in order", await page.evaluate(() => document.activeElement?.tagName === "TEXTAREA"));

  // ---- Phone ----
  const phone = await browser.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true });
  const mobile = await phone.newPage();
  await mobile.goto(BASE);
  await mobile.getByTestId("outline-editor").waitFor();
  const sideways = await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("No sideways scrolling on a phone", sideways <= 1, `${sideways}px`);
  const small = await mobile.evaluate(() => [...document.querySelectorAll(".outline button, .outline select, .outline input, .outline textarea")].filter((el) => el.getBoundingClientRect().height < 40 && el.getBoundingClientRect().height > 0).length);
  check("Every control on a phone is at least 40 pixels tall", small === 0, `${small} smaller`);
  await phone.close();

  // ---- The build board ----
  await page.goto(`${BASE}?view=build`);
  await page.getByTestId("build-board").waitFor();
  const row = (i) => page.getByTestId(`build-state-${i}`).innerText();
  check("Each scene shows its own state", (await row(0)) === "Ready" && (await row(2)) === "Building" && (await row(3)) === "Could not be built" && (await row(4)) === "Waiting");
  check("The heading counts what is ready", (await page.getByTestId("build-status").innerText()).includes("2 of 5"));
  check("A scene that is ready has a link into the editor at that scene", (await page.getByTestId("build-open-0").getAttribute("href")) === "/tours/tour-1?scene=scene-1");
  check("A scene that failed says why and offers to build it again", (await page.getByTestId("build-scene-3").innerText()).includes("stopped before it built") && (await page.getByTestId("build-retry-3").isVisible()));
  check("A warning about a picture is shown with its scene", (await page.getByTestId("build-scene-1").innerText()).includes("That picture is too big"));
  await page.getByTestId("build-retry-3").click();
  check("Building a scene again asks for that scene only", JSON.stringify((await state()).retried) === "[3]");
  check("The editor can be opened before everything is built, and the page says to keep it open", (await page.getByTestId("build-editor").innerText()).includes("Open the editor now") && (await page.getByTestId("build-editor").getAttribute("href")) === "/tours/tour-1");
  check("Only a scene that is building shows the moving mark", (await page.getByTestId("build-scene-2").locator('[data-testid="orb"]').count()) === 1 && (await page.getByTestId("build-scene-0").locator('[data-testid="orb"]').count()) === 0);

  check("No script errors in the browser", errors.length === 0, errors.slice(0, 3).join(" | ").slice(0, 300));
} catch (error) {
  console.error(error);
  check("The test ran to the end", false, String(error.message ?? error).slice(0, 240));
} finally {
  await browser.close();
}
const failed = results.filter((item) => !item.pass);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
