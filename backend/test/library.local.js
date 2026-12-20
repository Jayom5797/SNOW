// Browser test of the Library view, LOCAL only. It mounts the real LibraryView from frontend/harness/library.html (sample rows; it needs only
// the frontend dev server, not the backend) and drives it in a real Chrome: the folders and their counts, the kinds, the table, the tags,
// the search, "show more", the empty, loading and error states, the keyboard, and a 360 px phone.
// Run:  cd frontend; $env:PORT=5199; npx vite      (in another terminal)      then      node test/library.local.js
import { existsSync } from "node:fs";
import { chromium } from "playwright-core";
const BASE = process.env.HARNESS_URL ?? "http://localhost:5199/harness/library.html";
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(BASE)) throw new Error("Refusing to run: the harness must be on this computer.");
const chromePath = [process.env.CHROME_PATH, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe", "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((candidate) => candidate && existsSync(candidate));
if (!chromePath) throw new Error("Chrome was not found. Set CHROME_PATH to its executable.");
const results = [];
const consoleErrors = [];
function check(name, pass, detail = "") {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}
const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1500, height: 850 } });
  const page = await context.newPage();
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(String(error)));
  const open = async (query = "") => {
    await page.goto(`${BASE}${query}`);
    await page.waitForSelector(".lib-app", { timeout: 30000 });
  };
  const rows = () => page.locator(".lib-table tbody tr");
  const names = () => page.locator(".lib-table tbody tr th a, .lib-table tbody tr th span.lib-item > span").allInnerTexts();
  const scopeNow = () => page.evaluate(() => window.__scope);

  // ---- everything ----
  await open();
  check("The page has a rail, a sidebar, a main area and one h1", (await page.locator("nav.lib-rail").count()) === 1 && (await page.locator("aside.lib-side").count()) === 1 && (await page.locator("main.lib-main").count()) === 1 && (await page.locator("h1").count()) === 1);
  check("The rail links go to the real pages, and Library is the current one", (await page.locator('.lib-rail a[aria-current="page"]').innerText()).includes("Library") && (await page.locator('.lib-rail a[href="/tours"]').count()) === 1 && (await page.locator('.lib-rail a[href="/diagrams"]').count()) === 1 && (await page.locator('.lib-rail a[href="/make"]').count()) === 1);
  check("Everything is 8 items, and each repository folder shows its own count", (await page.locator(".lib-tree__row", { hasText: "Everything" }).locator(".lib-count").innerText()) === "8" && (await page.locator(".lib-tree__row", { hasText: "acme/billing-api" }).locator(".lib-count").innerText()) === "5" && (await page.locator(".lib-tree__row", { hasText: "acme/web-app" }).locator(".lib-count").innerText()) === "3" && (await page.locator(".lib-tree__row", { hasText: "acme/fresh-import" }).locator(".lib-count").innerText()) === "0", "a folder with nothing in it is still listed");
  const cardText = await page.locator(".lib-cards").innerText();
  check("The four kinds are cards with their counts", /Tours\s+3 items/.test(cardText) && /Diagrams\s+2 items/.test(cardText) && /Pictures\s+1 item\b/.test(cardText) && /Recordings\s+2 items/.test(cardText));
  check("The table lists the newest first", (await rows().count()) === 8 && (await names())[0] === "How an upload is billed" && /minutes? ago|Just now/.test(await rows().first().locator("time").innerText()));
  const hrefs = await page.locator(".lib-table tbody a").evaluateAll((links) => links.map((link) => link.getAttribute("href")));
  check("Each name links to its page and carries a way back to the library", hrefs.length === 8 && hrefs.every((href) => /[?&]from=%2Flibrary/.test(href)) && hrefs.some((href) => href.startsWith("/diagrams/d1")) && hrefs.some((href) => href.startsWith("/tours/t1")), hrefs[0]);
  check("Make a video and New tour are links", (await page.getByRole("link", { name: "Make a video" }).getAttribute("href")) === "/make" && (await page.getByRole("link", { name: "New tour" }).getAttribute("href")) === "/tours");

  // ---- a folder, then a kind ----
  await page.locator(".lib-tree__row", { hasText: "acme/billing-api" }).click();
  check("Choosing a folder narrows the page to it and opens its kinds with counts", (await page.locator(".lib-head h2").innerText()) === "acme/billing-api" && (await rows().count()) === 5 && (await page.locator(".lib-tree__children .lib-tree__row").count()) === 4 && (await page.locator(".lib-tree__children .lib-tree__row", { hasText: "Tours" }).locator(".lib-count").innerText()) === "2");
  check("The Make a video button now carries the repository", (await page.getByRole("link", { name: "Make a video" }).getAttribute("href")) === "/make?repository=r-api");
  await page.locator(".lib-card", { hasText: "Diagrams" }).click();
  check("Choosing a kind card filters the table and marks the card as pressed", (await rows().count()) === 1 && (await page.locator(".lib-card", { hasText: "Diagrams" }).getAttribute("aria-pressed")) === "true" && /Diagrams, newest first/.test(await page.locator("#lib-recent").innerText()));
  check("The scope is kept in a value the address can hold", (await scopeNow()).repositoryId === "r-api" && (await scopeNow()).type === "diagram" && (await page.evaluate(() => window.__scopeAddress)) === "repo=r-api&type=diagram");
  const backHref = await page.locator(".lib-table tbody a").first().getAttribute("href");
  check("A page opened from here returns to this very view", /from=%2Flibrary%3Frepo%3Dr-api%26type%3Ddiagram/.test(backHref), backHref);
  await page.locator(".lib-card", { hasText: "Diagrams" }).click();
  check("Pressing the card again clears the kind", (await rows().count()) === 5 && !(await scopeNow()).type);
  check("A kind that has something in this folder can be chosen", await page.locator(".lib-tree__children .lib-tree__row", { hasText: "Tours" }).isEnabled());

  // ---- an empty folder ----
  await page.locator(".lib-tree__row", { hasText: "acme/fresh-import" }).click();
  check("A folder with nothing in it says so and offers a way out", (await rows().count()) === 0 && /Nothing to show yet|Nothing matches/.test(await page.locator('[role="status"]').first().innerText()) && (await page.locator(".lib-card:disabled").count()) === 4);
  check("In that empty folder none of the four kinds can be chosen", (await page.locator(".lib-tree__children .lib-tree__row:disabled").count()) === 4 && (await page.locator(".lib-tree__children .lib-tree__row:enabled").count()) === 0);

  // ---- search ----
  await page.locator(".lib-tree__row", { hasText: "Everything" }).click();
  await page.getByLabel("Search the library").fill("INVOICE");
  check("Search ignores case and matches names", (await rows().count()) === 2 && (await names()).every((name) => /invoice/i.test(name)), (await names()).join(" | "));
  await page.getByLabel("Search the library").fill("web-app");
  check("Search also matches the repository", (await rows().count()) === 3);
  await page.getByLabel("Search the library").fill("zzzz nothing");
  check("A search with no result says so, in words, and can be cleared", (await rows().count()) === 0 && /Nothing matches/.test(await page.locator(".lib-note", { hasText: "Nothing matches" }).innerText()));
  await page.getByRole("button", { name: "Show everything in this folder" }).click();
  check("The clear button empties the search and brings the rows back", (await page.getByLabel("Search the library").inputValue()) === "" && (await rows().count()) === 8);

  // ---- tags ----
  await page.getByRole("tab", { name: "Tags" }).click();
  check("The Tags tab lists the tags in use with counts", (await page.getByRole("tab", { name: "Tags" }).getAttribute("aria-selected")) === "true" && (await page.locator('.lib-tree[aria-label="Tags"] .lib-tree__row').count()) === 9 && (await page.locator(".lib-tree__row", { hasText: "Linked to code" }).locator(".lib-count").innerText()) === "1");
  await page.locator(".lib-tree__row", { hasText: "Has narration" }).click();
  check("Choosing a tag lists only what carries it and names the view", (await rows().count()) === 1 && (await page.locator(".lib-head h2").innerText()) === "Tag: Has narration");
  await page.locator(".lib-tree__row", { hasText: "Has narration" }).click();
  check("Choosing the tag again clears it", (await rows().count()) === 8);
  await page.getByRole("tab", { name: "Folders" }).click();

  // ---- keyboard ----
  await page.locator(".lib-tree__row", { hasText: "acme/web-app" }).focus();
  await page.keyboard.press("Enter");
  check("A folder can be chosen with the keyboard", (await scopeNow()).repositoryId === "r-web" && (await rows().count()) === 3);
  const ring = await page.locator(".lib-tree__row", { hasText: "acme/web-app" }).evaluate((element) => getComputedStyle(element).outlineStyle);
  check("A focused control shows a ring", ring === "solid" || ring === "auto", ring);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  check("Space chooses a kind in the tree too", (await scopeNow()).type === "tour");

  // ---- show more ----
  await open("?state=many");
  check("Twelve rows are shown at first, with how many there are", (await rows().count()) === 12 && /Showing 12 of 35/.test(await page.locator(".lib-foot").innerText()));
  await page.getByRole("button", { name: "Show more" }).click();
  check("Show more adds rows, and stops when everything is shown", (await rows().count()) === 35 && /^35 items$/.test((await page.locator(".lib-foot").innerText()).trim()));
  await open("?state=truncated");
  check("A cap on what was loaded is said out loud", /older ones are not shown/.test(await page.locator(".lib-foot").innerText()));

  // ---- states ----
  await open("?state=empty");
  check("With nothing at all, an empty state explains what fills the library and links to the dashboard", /Nothing here yet/.test(await page.locator(".lib-empty").innerText()) && (await page.getByRole("link", { name: "Import a repository" }).getAttribute("href")) === "/dashboard" && (await page.locator(".lib-table").count()) === 0);
  await open("?state=loading");
  check("While loading it says so and shows no counts", /Loading your library/.test(await page.locator('[role="status"]').first().innerText()) && (await page.locator(".lib-cards").count()) === 0);
  await open("?state=error");
  check("A failed load shows an alert with a working Try again", /could not be loaded/.test(await page.locator('[role="alert"]').innerText()));
  await page.getByRole("button", { name: "Try again" }).click();
  check("Try again asks for the data again", (await page.evaluate(() => window.__reloaded)) === 1);

  // ---- a phone ----
  await page.setViewportSize({ width: 360, height: 780 });
  await open("?repo=r-api");
  const wide = await page.evaluate(() => document.querySelector(".lib-app").scrollWidth > document.querySelector(".lib-app").clientWidth + 1);
  check("At 360 px nothing scrolls sideways", !wide);
  check("On a phone the rail is a row at the top and the table is stacked rows", (await page.locator(".lib-rail").evaluate((element) => getComputedStyle(element).flexDirection)) === "row" && (await page.locator(".lib-table thead").evaluate((element) => element.getBoundingClientRect().width)) <= 2);
  const small = await page.evaluate(() => [...document.querySelectorAll(".lib-btn, .lib-tabs button, .lib-side__toggle, .lib-rail__item")].filter((element) => element.getBoundingClientRect().width > 0 && element.getBoundingClientRect().height < 43).map((element) => element.textContent.trim().slice(0, 20)));
  check("Every button and link on a phone is at least 44 px high", small.length === 0, small.join(", "));
  check("The folders start folded, and the toggle names the current folder", (await page.locator(".lib-side__body").isHidden()) && /acme\/billing-api/.test(await page.locator(".lib-side__toggle").innerText()));
  await page.locator(".lib-side__toggle").click();
  check("The toggle opens the folders", await page.locator(".lib-side__body").isVisible());
  const treeSmall = await page.evaluate(() => [...document.querySelectorAll(".lib-tree__row, .lib-search input")].filter((element) => element.getBoundingClientRect().width > 0 && element.getBoundingClientRect().height < 43).length);
  check("Folder rows and the search box are 44 px high too", treeSmall === 0);

  check("No script errors in the browser", consoleErrors.length === 0, consoleErrors.slice(0, 2).join(" | ").slice(0, 200));
} finally {
  await browser.close();
}
const failed = results.filter((entry) => !entry.pass);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed.`);
if (failed.length) process.exit(1);
