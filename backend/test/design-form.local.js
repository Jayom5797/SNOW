// Browser test of the "Ask for a change" form on a designed scene, LOCAL only (task 50). It opens the studio on the audit harness (frontend/vite.audit.config.js,
// a fake backend with one designed scene) and checks what a creator sees and can do with the form: it is offered only for a designed scene, its button
// is disabled until the request is usable, the counter and the rules are explained in words, and the whole thing can be used from the keyboard.
// Run:  cd frontend; $env:PORT=5198; npx vite --config vite.audit.config.js      (another terminal)      then      node test/design-form.local.js
import { existsSync } from "node:fs";
import { chromium } from "playwright-core";
import { axeCheck } from "./lib/axe-check.js";
const BASE = process.env.AUDIT_URL ?? "http://localhost:5198";
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE)) throw new Error("Refusing to run: the audit server must be on this computer.");
const chromePath = [process.env.CHROME_PATH, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe", "/usr/bin/google-chrome"].find((candidate) => candidate && existsSync(candidate));
if (!chromePath) throw new Error("Chrome was not found. Set CHROME_PATH to its executable.");
const results = [];
function check(name, pass, detail = "") {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${pass || !detail ? "" : `  (${String(detail).slice(0, 300)})`}`);
}
const TOUR = "11111111-1111-4111-8111-111111111111";
const browser = await chromium.launch({ executablePath: chromePath, headless: true });
const errors = [];
try {
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  await context.addInitScript(() => {
    if (window.top !== window) return;
    window.localStorage.setItem("snow.onboarding", JSON.stringify({ status: "dismissed", index: 0, offered: true }));
    window.localStorage.setItem("snow.studio.monitor", "scene");
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) errors.push(message.text());
  });
  await page.goto(`${BASE}/tours/${TOUR}?scene=scene-1`);
  await page.getByTestId("design-panel").waitFor({ timeout: 30000 });
  const form = page.getByTestId("design-change");
  check("A designed scene offers the change form", await form.isVisible());
  check("The form has a visible label, so a screen reader names the box", (await page.getByLabel("Ask for a change").count()) === 1);
  const send = page.getByTestId("design-change-button");
  check("With nothing typed the button is disabled", await send.isDisabled());
  check("The rules are written next to the box: what a change can and cannot do", /cannot add a figure or a name/.test(await form.innerText()));
  check("A counter shows how much of the limit is used", /0 of 300 characters/.test(await form.innerText()));
  const box = page.getByLabel("Ask for a change");
  const wish = "put the picture on the right and make the bars thicker";
  await box.fill(wish);
  check("A usable request enables the button", await send.isEnabled());
  check("The counter follows what is typed", new RegExp(`${wish.length} of 300 characters`).test(await form.innerText()), await form.innerText());
  await box.fill("   ");
  check("Only spaces keep it disabled", await send.isDisabled());
  await box.fill("z".repeat(320));
  check("A request over the limit turns the counter red and disables the button", (await send.isDisabled()) && (await page.locator('.design-panel .acct-note[data-count="over"]').count()) === 1);
  await box.fill("make it bigger");
  // Keyboard: the box, then the button, then Enter inside a form submits.
  await box.focus();
  await page.keyboard.press("Tab");
  check("Tab goes from the box straight to the button", await send.evaluate((element) => element === document.activeElement));
  const heights = await page.evaluate(() => Array.from(document.querySelectorAll(".design-panel button")).map((button) => Math.round(button.getBoundingClientRect().height)));
  check("The buttons are tall enough to press", heights.every((height) => height >= 28), heights.join(","));
  const violations = await axeCheck(page, { include: ".design-panel" });
  check("The Designed version panel, including the form, has no accessibility violations", violations.length === 0, violations.map((violation) => `${violation.id} (${violation.count}): ${violation.places[0]?.target} ${violation.places[0]?.summary}`).join(" | "));
  // A scene with no designed version does not get the form.
  await page.goto(`${BASE}/tours/${TOUR}?scene=scene-2`);
  await page.getByTestId("design-panel").waitFor({ timeout: 30000 });
  check("A scene without a designed version has no change form", (await page.getByTestId("design-change").count()) === 0);
  // The phone.
  const phone = await browser.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true });
  await phone.addInitScript(() => {
    if (window.top !== window) return;
    window.localStorage.setItem("snow.onboarding", JSON.stringify({ status: "dismissed", index: 0, offered: true }));
  });
  const small = await phone.newPage();
  await small.goto(`${BASE}/tours/${TOUR}?scene=scene-1`);
  await small.getByRole("button", { name: /Next steps|Suggestions|Show suggestions|Open/i }).first().click({ timeout: 8000 }).catch(() => {});
  await small.getByTestId("design-panel").waitFor({ timeout: 15000 }).catch(() => {});
  if (await small.getByTestId("design-change-button").count()) {
    const tall = await small.getByTestId("design-change-button").evaluate((element) => Math.round(element.getBoundingClientRect().height));
    check("On a phone the change button is at least 44 px tall", tall >= 44, `${tall}px`);
  } else console.log("NOTE  the phone's suggestions drawer was not opened by the test, so the phone size of the button was not checked");
  check("No script errors", errors.length === 0, errors.slice(0, 2).join(" | "));
} finally {
  await browser.close();
}
const failed = results.filter((result) => !result.pass).length;
console.log(`\n${results.length - failed} of ${results.length} checks passed.`);
process.exit(failed ? 1 : 0);
