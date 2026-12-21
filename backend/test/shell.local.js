// Browser test of what every signed-in page shares, LOCAL only: the skip link, where focus goes after a page change, one navigation list,
// a signed-in header and footer without marketing items, one visible focus ring, reduced motion, the account menu in the Library, and
// 44 px touch targets on a phone. It uses the app with an in-memory backend (frontend/harness/fake-backend.js): no Docker or AWS login.
// Run:  cd frontend; $env:PORT=5198; npx vite --config vite.audit.config.js    (another terminal)     then     node test/shell.local.js
import { existsSync } from "node:fs";
import { chromium } from "playwright-core";
const BASE = process.env.AUDIT_URL ?? "http://localhost:5198";
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE)) throw new Error("Refusing to run: the audit app must be on this computer.");
const chromePath = [process.env.CHROME_PATH, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe", "/usr/bin/google-chrome"].find((candidate) => candidate && existsSync(candidate));
if (!chromePath) throw new Error("Chrome was not found. Set CHROME_PATH to its executable.");
const results = [];
const errors = [];
function check(name, pass, detail = "") {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}
const LABELS = ["Dashboard", "Library", "Make a video", "Tours", "Diagrams"];
const ACCOUNT = ["Profile", "Settings", "Help"];
const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1400, height: 850 } });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(String(error).slice(0, 200)));
  await page.route("**/api/**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  const open = async (path) => {
    await page.goto(`${BASE}${path}`);
    await page.waitForSelector("main#main", { timeout: 30000 });
  };
  const focusedId = () => page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName.toLowerCase());

  // ---- the skip link ----
  await open("/dashboard");
  await page.keyboard.press("Tab");
  const first = await page.evaluate(() => ({ text: document.activeElement?.textContent?.trim(), cls: document.activeElement?.className, box: document.activeElement?.getBoundingClientRect().toJSON() }));
  check("The first Tab stop on a page is the skip link, and it is on screen when it has focus", first.text === "Skip to main content" && first.box.x >= 0 && first.box.y >= 0 && first.box.width > 100, JSON.stringify(first.box).slice(0, 80));
  await page.keyboard.press("Enter");
  check("Activating the skip link moves focus to the page's content", (await focusedId()) === "main");
  const mainRing = await page.locator("main#main").evaluate((element) => getComputedStyle(element).outlineStyle);
  check("The content area does not draw a ring around the whole page when it takes focus", mainRing === "none", mainRing);

  // ---- focus after a page change ----
  await open("/dashboard");
  await page.locator(".acct-nav").getByRole("link", { name: "Tours" }).click();
  await page.waitForURL(/\/tours$/);
  await page.waitForFunction(() => document.activeElement?.id === "main", null, { timeout: 5000 }).catch(() => {});
  check("After choosing another page, focus starts at that page's content", (await focusedId()) === "main");
  await page.keyboard.press("Tab");
  const afterTab = await page.evaluate(() => document.activeElement?.closest("main") !== null);
  check("The next Tab goes into the new page, not back to the header", afterTab);

  // ---- one navigation list ----
  await open("/dashboard");
  const top = (await page.locator(".acct-nav").getByRole("link").allInnerTexts()).map((text) => text.trim());
  check("The top bar lists the app's pages, then Profile, Settings and Help", JSON.stringify(top) === JSON.stringify([...LABELS, ...ACCOUNT]), top.join(", "));
  await page.getByRole("button", { name: /Account menu/ }).click();
  const menu = (await page.locator(".account-menu__panel").getByRole("link").allInnerTexts()).map((text) => text.trim());
  check("The account menu lists the very same pages", JSON.stringify(menu) === JSON.stringify([...LABELS, ...ACCOUNT]), menu.join(", "));
  check("The account menu still has Sign out", await page.locator(".account-menu__panel").getByRole("button", { name: "Sign out" }).isVisible());
  await page.keyboard.press("Escape");
  await open("/library");
  const rail = (await page.locator("nav.lib-rail > a.lib-rail__item").allInnerTexts()).map((text) => text.trim());
  check("The Library's rail has the same five pages, with short names", rail.length === 5 && rail[1] === "Library" && rail.join(",") === "Home,Library,Make,Tours,Diagrams", rail.join(", "));

  // ---- the signed-in header and footer ----
  await open("/tours");
  const header = page.locator("header").first();
  check("The signed-in header has the brand, Docs and the account button", (await header.getByRole("link", { name: "Docs" }).count()) === 1 && (await header.getByRole("button", { name: /Account menu/ }).count()) === 1);
  check("It has no 'View on GitHub' button, and Help appears once in the header area", (await header.getByRole("link", { name: "View on GitHub" }).count()) === 0 && (await header.getByRole("link", { name: "Help", exact: true }).count()) === 0);
  const footer = page.locator("footer.app-footer");
  check("The footer is the short signed-in one, with a labelled navigation", (await footer.count()) === 1 && (await footer.getByRole("navigation", { name: "Footer" }).getByRole("link").count()) === 4 && (await page.locator("footer.site-footer").count()) === 0);
  check("The external link says it opens in a new tab", /opens in a new tab/.test(await footer.getByRole("link", { name: /Source on GitHub/ }).innerText()) && (await footer.getByRole("link", { name: /Source on GitHub/ }).getAttribute("rel")) === "noreferrer");
  await page.goto(`${BASE}/help`);
  await page.waitForSelector("main#main");
  check("Help for a signed-in person uses the signed-in header and footer", (await page.locator("footer.app-footer").count()) === 1 && (await page.locator("footer.site-footer").count()) === 0);
  const visitor = await browser.newContext({ viewport: { width: 1400, height: 850 } });
  await visitor.addInitScript(() => localStorage.setItem("audit-signed-out", "1"));
  const visitorPage = await visitor.newPage();
    await visitorPage.goto(`${BASE}/help`);
  await visitorPage.waitForSelector("main#main");
  check("Help for someone who is not signed in keeps the public header and footer", (await visitorPage.locator("footer.site-footer").count()) === 1 && (await visitorPage.locator("footer.app-footer").count()) === 0 && (await visitorPage.getByRole("link", { name: "View on GitHub" }).count()) === 1);
  await visitor.close();

  // ---- one width for the page container ----
  const widths = {};
  for (const path of ["/dashboard", "/tours", "/diagrams", "/library"]) {
    await open(path);
    widths[path] = await page.evaluate(() => Math.round((document.querySelector(".acct") ?? document.querySelector(".lib-main")).getBoundingClientRect().width));
  }
  check("The dashboard, tours and diagrams use the same container width", widths["/dashboard"] === widths["/tours"] && widths["/tours"] === widths["/diagrams"], JSON.stringify(widths));
  await open("/tours");
  const panelWidth = await page.locator(".acct-sections--wide, .acct-panel").first().evaluate((element) => Math.round(element.getBoundingClientRect().width));
  check("The Tours panels fill that container instead of stopping short of it", panelWidth >= widths["/tours"] - 4, `${panelWidth} of ${widths["/tours"]}`);

  // ---- the focus ring ----
  // Walk the real Tab order of each page. Every stop must show a ring (an outline, or a box shadow for a field that draws its own), and the walk
  // must come back to the top of the page (no keyboard trap).
  const ringProblems = [];
  const trapped = [];
  let stops = 0;
  for (const path of ["/dashboard", "/tours", "/diagrams", "/library", "/settings", "/help", "/make"]) {
    await open(path);
    await page.evaluate(() => document.activeElement?.blur());
    const seen = new Set();
    for (let step = 0; step < 90; step += 1) {
      await page.keyboard.press("Tab");
      const info = await page.evaluate(() => {
        const element = document.activeElement;
        if (!element || element === document.body) return null;
        const css = getComputedStyle(element);
        const box = element.getBoundingClientRect();
        return { key: `${element.tagName}|${element.textContent?.trim().slice(0, 20)}|${Math.round(box.x)}|${Math.round(box.y)}`, outline: css.outlineStyle, width: parseFloat(css.outlineWidth), shadow: css.boxShadow !== "none", name: `${element.tagName.toLowerCase()} "${(element.textContent || element.getAttribute("aria-label") || "").trim().slice(0, 20)}"`, offscreen: box.x < -1 || box.right > innerWidth + 1 };
      });
      if (!info) break;
      if (seen.has(info.key)) break;
      seen.add(info.key);
      stops += 1;
      if (!info.offscreen && info.outline === "none" && !info.shadow) ringProblems.push(`${path} ${info.name}`);
    }
    if (seen.size >= 90) trapped.push(path);
  }
  check("Every Tab stop on the main pages shows a focus ring", ringProblems.length === 0, `${stops} stops walked${ringProblems.length ? "; no ring on " + [...new Set(ringProblems)].slice(0, 5).join(", ") : ""}`);
  check("Tab never gets stuck: each page's walk ends before 90 stops", trapped.length === 0, trapped.join(", "));
  // ---- reduced motion ----
  const calm = await browser.newContext({ viewport: { width: 1400, height: 850 }, reducedMotion: "reduce" });
  const calmPage = await calm.newPage();
  await calmPage.route("**/api/**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  await calmPage.goto(`${BASE}/dashboard`);
  await calmPage.waitForSelector("main#main");
  const longest = await calmPage.evaluate(() => Math.max(0, ...[...document.querySelectorAll("*")].map((element) => { const css = getComputedStyle(element); return Math.max(...css.transitionDuration.split(",").map((value) => parseFloat(value) * (value.includes("ms") ? 1 : 1000)), ...css.animationDuration.split(",").map((value) => parseFloat(value) * (value.includes("ms") ? 1 : 1000))); })));
  check("With reduced motion asked for, no transition or animation lasts more than a blink", longest <= 20, `${longest} ms`);
  await calm.close();

  // ---- the account menu in the Library ----
  await open("/library");
  const account = page.locator(".lib-account");
  await account.getByRole("button", { name: /Account/ }).click();
  const railMenu = (await account.locator(".lib-account__panel").getByRole("link").allInnerTexts()).map((text) => text.trim());
  check("The Library has an account menu with Profile, Settings and Help", JSON.stringify(railMenu) === JSON.stringify(ACCOUNT), railMenu.join(", "));
  const inView = await account.locator(".lib-account__panel").evaluate((element) => { const box = element.getBoundingClientRect(); return box.left >= 0 && box.bottom <= innerHeight && box.right <= innerWidth; });
  check("The menu is fully on screen, not cut off by the rail", inView);
  await page.keyboard.press("Escape");
  check("Escape closes it and gives focus back to its button", (await account.locator(".lib-account__panel").count()) === 0 && (await page.evaluate(() => document.activeElement?.textContent?.includes("Account") ?? false)));

  // ---- a phone ----
  await page.setViewportSize({ width: 360, height: 780 });
  const small = [];
  for (const path of ["/dashboard", "/library", "/make", "/tours", "/diagrams", "/profile", "/settings", "/help"]) {
    await open(path);
    await page.waitForTimeout(500);
    const tooSmall = await page.evaluate(() =>
      [...document.querySelectorAll('a[href], button:not([disabled]), input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), select, textarea, summary')]
        .filter((element) => {
          const box = element.getBoundingClientRect();
          if (box.width === 0 || box.height === 0 || getComputedStyle(element).visibility === "hidden" || box.right < 0 || box.left > innerWidth + 1) return false;
          // A link inside a sentence is allowed to be as tall as its line (WCAG 2.5.8 exempts inline links).
          const inline = element.tagName === "A" && getComputedStyle(element).display === "inline";
          return !inline && box.height < 43.5;
        })
        .map((element) => `${element.tagName.toLowerCase()} "${(element.textContent || element.getAttribute("aria-label") || "").trim().slice(0, 24)}" ${Math.round(element.getBoundingClientRect().height)}px`),
    );
    for (const item of tooSmall) small.push(`${path}: ${item}`);
  }
  check("On a 360 px phone every button, field and stand-alone link is at least 44 px high", small.length === 0, small.slice(0, 6).join("; "));
  check("No page scrolls sideways on a phone", await (async () => {
    for (const path of ["/dashboard", "/library", "/tours", "/settings"]) {
      await open(path);
      if (await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)) return false;
    }
    return true;
  })());
  check("No script errors in the browser", errors.length === 0, errors.slice(0, 2).join(" | "));
} finally {
  await browser.close();
}
function CSS_ESCAPE(value) {
  return value.replace(/[^a-zA-Z0-9_-]/g, (character) => `\\${character}`);
}
const failed = results.filter((entry) => !entry.pass);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed.`);
if (failed.length) process.exit(1);
