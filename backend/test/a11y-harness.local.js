// Accessibility check (axe-core, WCAG 2.2 AA) of the pages that can be drawn without the backend, in a real Chrome. LOCAL only.
//   cd frontend; $env:PORT=5199; npx vite     (another terminal)      then      node test/a11y-harness.local.js
import { existsSync } from "node:fs";
import { chromium } from "playwright-core";
import { axeCheck, formatViolations } from "./lib/axe-check.js";
const BASE = process.env.HARNESS_URL ?? "http://localhost:5199/harness";
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(BASE)) throw new Error("Refusing to run: the harness must be on this computer.");
const chromePath = [process.env.CHROME_PATH, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe", "/usr/bin/google-chrome"].find((candidate) => candidate && existsSync(candidate));
if (!chromePath) throw new Error("Chrome was not found. Set CHROME_PATH to its executable.");
const PAGES = [
  ["Library, everything", "/library.html", 1500, 850],
  ["Library, a folder and a kind", "/library.html?repo=r-api&type=tour", 1500, 850],
  ["Library, tags", "/library.html?view=tags", 1500, 850],
  ["Library, empty", "/library.html?state=empty", 1500, 850],
  ["Library, load failed", "/library.html?state=error", 1500, 850],
  ["Library, phone", "/library.html?repo=r-api", 360, 780],
];
const browser = await chromium.launch({ executablePath: chromePath, headless: true });
let total = 0;
try {
  for (const [name, path, width, height] of PAGES) {
    const page = await browser.newPage({ viewport: { width, height } });
    await page.goto(`${BASE}${path}`);
    await page.waitForSelector(".lib-app", { timeout: 30000 });
    await page.waitForTimeout(400);
    const violations = await axeCheck(page);
    total += violations.length;
    console.log(`${violations.length === 0 ? "PASS" : "FAIL"}  ${name}${violations.length ? `: ${violations.length} problem kinds` : ""}`);
    if (violations.length) console.log(formatViolations(violations));
    await page.close();
  }
} finally {
  await browser.close();
}
console.log(`\n${total === 0 ? "No accessibility violations found." : `${total} kinds of violation found.`}`);
process.exit(total === 0 ? 0 : 1);
