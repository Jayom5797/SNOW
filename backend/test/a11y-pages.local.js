// Accessibility check (axe-core, WCAG 2.2 AA) of the REAL signed-in pages, in a real Chrome, with the in-memory backend of
// frontend/harness/fake-backend.js. No backend, Docker or AWS login is needed. LOCAL only.
//   cd frontend; $env:PORT=5198; npx vite --config vite.audit.config.js     (another terminal)      then      node test/a11y-pages.local.js
// Options: SHOTS_DIR=<folder> saves a screenshot of every page; ONLY=<text> checks only pages whose name contains it.
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { axeCheck, formatViolations } from "./lib/axe-check.js";
const BASE = process.env.AUDIT_URL ?? "http://localhost:5198";
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE)) throw new Error("Refusing to run: the audit app must be on this computer.");
const chromePath = [process.env.CHROME_PATH, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe", "/usr/bin/google-chrome"].find((candidate) => candidate && existsSync(candidate));
if (!chromePath) throw new Error("Chrome was not found. Set CHROME_PATH to its executable.");
const PAGES = [
  ["Dashboard", "/dashboard"],
  ["Library", "/library"],
  ["Library, narrowed", "/library?repo=r-api&type=tour&q=up"],
  ["Library, empty", "/library", "empty"],
  ["Library, load failed", "/library", "error"],
  ["Library, many rows", "/library", "many"],
  ["Tell my story", "/story"],
  ["Make a video", "/make"],
  ["Create a video", "/create"],
  ["From an idea", "/describe"],
  ["The director's plan", "/describe/dddddddd-dddd-4ddd-8ddd-dddddddddddd"],
  ["Tours", "/tours"],
  ["Diagrams", "/diagrams"],
  ["Profile", "/profile"],
  ["Settings", "/settings"],
  ["Help", "/help"],
  ["Privacy", "/privacy"],
  ["Repository", "/repositories/r-api"],
  ["Studio", "/tours/11111111-1111-4111-8111-111111111111"],
  ["Diagram editor", "/diagrams/33333333-3333-4333-8333-333333333333"],
  ["Tour preview", "/tours/11111111-1111-4111-8111-111111111111/preview"],
  // What a visitor sees at a shared link (signed out): a tour with a designed scene run in a sandbox, and one whose designed scene fails.
  ["Shared tour, designed scene", "/t/aaaaaaaaaaaa", "visitor"],
  ["Shared tour with a video file", "/t/cccccccccccc", "visitor"],
  ["Shared tour, designed scene fails", "/t/bbbbbbbbbbbb", "visitor"],
];
const SIZES = [["desktop", 1400, 850], ["phone", 360, 780]];
const only = process.env.ONLY?.toLowerCase();
const shots = process.env.SHOTS_DIR;
if (shots) mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ executablePath: chromePath, headless: true });
const report = [];
try {
  for (const [name, path, scenario] of PAGES) {
    if (only && !name.toLowerCase().includes(only)) continue;
    for (const [size, width, height] of SIZES) {
      const context = await browser.newContext({ viewport: { width, height } });
      if (scenario === "visitor") await context.addInitScript(() => { if (window.top !== window) { return; } localStorage.setItem("audit-signed-out", "1"); localStorage.setItem("snow.onboarding", JSON.stringify({ status: "dismissed", index: 0, offered: true })); });
      else if (scenario) await context.addInitScript((value) => localStorage.setItem("audit-scenario", value), scenario);
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(String(error).slice(0, 160)));
      // The audit server answers the public picture routes itself; every other call to the API gets an empty answer.
      await page.route("**/api/**", (route) => (/\/api\/public\/tours\//.test(route.request().url()) ? route.continue() : route.fulfill({ status: 200, contentType: "application/json", body: "{}" })));
      await page.goto(`${BASE}${path}`);
      // The page is ready when its <main> is there (a loading or not-found screen has none, and is reported as it is).
      await page.waitForSelector("main#main", { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(600);
      const mains = await page.locator("main").count();
      const h1 = await page.locator("h1").count();
      const violations = await axeCheck(page);
      const label = `${name} (${size})`;
      report.push({ label, violations, mains, h1, errors, url: page.url().replace(BASE, "") });
      console.log(`${violations.length === 0 && errors.length === 0 ? "PASS" : "FAIL"}  ${label}  [main ${mains}, h1 ${h1}]${page.url().replace(BASE, "") !== path && !path.includes("?") ? `  -> ended on ${page.url().replace(BASE, "")}` : ""}${errors.length ? `  page error: ${errors[0]}` : ""}`);
      if (violations.length) console.log(formatViolations(violations));
      if (shots) await page.screenshot({ path: join(shots, `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${size}.png`) });
      await context.close();
    }
  }
} finally {
  await browser.close();
}
const kinds = new Map();
for (const entry of report) for (const violation of entry.violations) kinds.set(violation.id, (kinds.get(violation.id) ?? 0) + 1);
console.log(`\n${report.filter((entry) => entry.violations.length === 0 && entry.errors.length === 0).length} of ${report.length} page views are clean.`);
if (kinds.size) console.log(`Violation kinds across pages: ${[...kinds].map(([id, count]) => `${id} (${count} views)`).join(", ")}`);
process.exit(report.every((entry) => entry.violations.length === 0 && entry.errors.length === 0) ? 0 : 1);
