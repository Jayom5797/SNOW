// Browser test of the sign-in and sign-up layout (form beside a picture panel), LOCAL app only.
// Run with the local stack up:  node test/auth-ui.local.js
import { existsSync } from "node:fs";
import { chromium } from "playwright-core";

const APP = "http://localhost:3000";
const chromePath = [process.env.CHROME_PATH, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe", "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((candidate) => candidate && existsSync(candidate));
if (!chromePath) throw new Error("Chrome was not found. Set CHROME_PATH to its executable.");
const results = [];
const errors = [];
function check(name, pass, detail = "") {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}
const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  const wide = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  wide.on("pageerror", (error) => errors.push(error.message));
  wide.on("console", (message) => message.type() === "error" && !/Failed to load resource/.test(message.text()) && errors.push(message.text()));
  for (const path of ["/signin", "/signup"]) {
    await wide.goto(`${APP}${path}`);
    await wide.getByRole("complementary", { name: "What CodeTrail does" }).waitFor();
    const visible = await wide.locator("[data-testid=auth-slide]:not([hidden])").count();
    check(`${path}: the picture panel shows one slide of three`, visible === 1 && (await wide.locator("[data-testid=auth-slide]").count()) === 3);
    const form = await wide.locator(".auth-card").boundingBox();
    const panel = await wide.locator(".auth-showcase").boundingBox();
    check(`${path}: the form is on the left and the panel on the right`, form.x + form.width < panel.x && panel.width > 400, `${Math.round(form.x + form.width)} < ${Math.round(panel.x)}`);
    check(`${path}: no sideways scrolling`, (await wide.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0);
  }
  await wide.goto(`${APP}/signin`);
  const before = await wide.locator("[data-testid=auth-slide]:not([hidden]) strong").innerText();
  await wide.getByRole("button", { name: /Show slide 2/ }).click();
  const after = await wide.locator("[data-testid=auth-slide]:not([hidden]) strong").innerText();
  check("A dot turns the slide", before !== after && /real lines/.test(after), `${before} -> ${after}`);
  check("The current dot is marked for assistive technology", (await wide.getByRole("button", { name: /Show slide 2/ }).getAttribute("aria-current")) === "true");
  const dots = await wide.locator(".auth-showcase__dots button").evaluateAll((els) => els.map((el) => Math.round(Math.min(el.getBoundingClientRect().width, el.getBoundingClientRect().height))));
  check("The dots are at least 44px to touch", dots.every((size) => size >= 44), dots.join(","));
  await wide.keyboard.press("Tab");
  const link = await wide.getByRole("link", { name: "Forgot your password?" }).boundingBox();
  const field = await wide.locator(".auth-form").boundingBox();
  check("Forgot password sits at the right edge of the form", Math.abs(link.x + link.width - (field.x + field.width)) < 4, `${Math.round(link.x + link.width)} vs ${Math.round(field.x + field.width)}`);
  const phone = await browser.newPage({ viewport: { width: 360, height: 740 } });
  await phone.goto(`${APP}/signin`);
  await phone.locator(".auth-card").waitFor();
  check("On a phone the picture panel is not shown", !(await phone.locator(".auth-showcase").isVisible()));
  check("On a phone there is no sideways scrolling", (await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0);
  const small = await phone.evaluate(() => [...document.querySelectorAll(".auth-card button, .auth-card a.auth-button, .auth-card input")].filter((el) => el.offsetParent !== null).map((el) => ({ name: (el.textContent || el.type).trim().slice(0, 20), h: Math.round(el.getBoundingClientRect().height) })).filter((item) => item.h < 44));
  check("Form controls are at least 44px tall on a phone", small.length === 0, small.map((s) => `${s.name}:${s.h}`).join(", "));
  const unavailable = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await unavailable.goto(`${APP}/forgot-password`);
  await unavailable.getByRole("complementary", { name: "What CodeTrail does" }).waitFor();
  check("The other account pages share the layout", true);
  check("The browser console showed no errors", errors.length === 0, errors.slice(0, 2).join(" | "));
} catch (error) {
  check("Auth layout test completed", false, String(error.message).split("\n").slice(0, 3).join(" ").slice(0, 300));
} finally {
  await browser.close();
  const failed = results.filter((result) => !result.pass).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed.`);
  process.exitCode = failed ? 1 : 0;
}
