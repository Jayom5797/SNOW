// Browser test of the Library page, LOCAL only: the REAL page, in the same frame as the Dashboard and Tours, against the in-memory backend of
// frontend/harness/fake-backend.js (no Docker or AWS login). It checks the page behaves (repository, kinds, tags, search, show more, empty,
// error), and that it LOOKS like the other signed-in pages (the same title, panel, row and link styles), on a desktop and a 360 px phone.
// Run:  cd frontend; $env:PORT=5198; npx vite --config vite.audit.config.js    (another terminal)     then     node test/library.local.js
import { existsSync } from "node:fs";
import { chromium } from "playwright-core";
const BASE = process.env.AUDIT_URL ?? "http://localhost:5198";
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE)) throw new Error("Refusing to run: the audit app must be on this computer.");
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
  const newPage = async (scenario = "", viewport = { width: 1400, height: 850 }) => {
    const context = await browser.newContext({ viewport });
    if (scenario) await context.addInitScript((value) => localStorage.setItem("audit-scenario", value), scenario);
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(String(error).slice(0, 200)));
    await page.route("**/api/**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
    return page;
  };
  const open = async (page, path = "/library") => {
    await page.goto(`${BASE}${path}`);
    await page.waitForSelector("main#main h1", { timeout: 30000 });
    await page.waitForTimeout(300);
  };
  const settled = async (page) => {
    let last = "";
    let stable = 0;
    for (let tries = 0; tries < 60 && stable < 150; tries += 1) {
      const now = await page.evaluate(() => `${document.querySelectorAll("ul.tour-list > li").length}|${document.querySelector(".acct-panel__count")?.textContent}|${location.search}|${document.querySelector(".acct-empty")?.textContent ?? ""}`);
      stable = now === last ? stable + 30 : 0;
      last = now;
      await page.waitForTimeout(30);
    }
  };
  const rows = (page) => page.locator("ul.tour-list > li.tour-row");
  const names = (page) => rows(page).locator(".tour-row__main > :first-child").allInnerTexts();
  const url = (page) => new URL(page.url());

  const page = await newPage();
  await open(page);

  // ---- the same frame as the other pages ----
  check("It is in the same frame: site header with the account menu, the top bar with Library current, one h1, the short footer", (await page.getByRole("button", { name: /Account menu/ }).count()) === 1 && (await page.locator(".acct-nav a[aria-current='page']").innerText()) === "Library" && (await page.locator("h1").innerText()) === "Library" && (await page.locator("footer.app-footer").count()) === 1);
  check("It has no rail, sidebar or full-window shell of its own", (await page.locator(".lib-app, .lib-rail, .lib-side").count()) === 0);
  const container = await page.locator("main.acct").evaluate((element) => Math.round(element.getBoundingClientRect().width));
  check("Its container is the same 1080 px wide as the Dashboard's", container === 1080, `${container}`);
  const sig = (selector, props) => page.locator(selector).first().evaluate((element, list) => { const css = getComputedStyle(element); return list.map((name) => css[name]).join("|"); }, props);
  const mine = { h1: await sig("h1.acct__title", ["fontSize", "fontWeight", "letterSpacing", "color"]), panel: await sig(".acct-panel", ["backgroundColor", "borderTopColor", "borderRadius", "paddingTop"]), head: await sig(".acct-panel__head h2", ["fontSize", "fontWeight", "color"]), row: await sig("li.tour-row", ["borderTopColor", "paddingTop", "display"]), link: await sig(".tour-row__main a", ["color", "fontSize", "fontWeight"]), field: await sig(".auth-field input", ["backgroundColor", "borderTopColor", "borderRadius", "minHeight"]) };
  await open(page, "/tours");
  const tours = { h1: await sig("h1.acct__title", ["fontSize", "fontWeight", "letterSpacing", "color"]), panel: await sig(".acct-panel", ["backgroundColor", "borderTopColor", "borderRadius", "paddingTop"]), head: await sig(".acct-panel__head h2", ["fontSize", "fontWeight", "color"]), row: await sig("li.tour-row", ["borderTopColor", "paddingTop", "display"]), link: await sig(".tour-row__main a", ["color", "fontSize", "fontWeight"]), field: await sig(".auth-field input", ["backgroundColor", "borderTopColor", "borderRadius", "minHeight"]) };
  for (const part of Object.keys(mine)) check(`The ${part === "h1" ? "page title" : part === "head" ? "panel heading" : part === "row" ? "list row" : part === "link" ? "row name link" : part === "field" ? "input field" : "panel"} looks exactly like the one on the Tours page`, mine[part] === tours[part], mine[part] === tours[part] ? "" : `${mine[part]}  vs  ${tours[part]}`);
  await open(page);

  // ---- what it shows ----
  check("It counts everything the person has: 5 items", /5 items/.test(await page.locator(".acct-panel__count").first().innerText()));
  const kinds = await page.locator(".lib-kinds").innerText();
  check("The four kinds are cards with their counts", /Tours\s+2 items/.test(kinds) && /Diagrams\s+1 item\b/.test(kinds) && /Pictures\s+1 item\b/.test(kinds) && /Recordings\s+1 item\b/.test(kinds));
  check("The list is newest first and each row says what it is, where it is from and how long ago", JSON.stringify(await names(page)) === JSON.stringify(["How an upload is billed", "Invoice pipeline", "Web app walk-through", "Voice of scene-2 in How an upload is billed", "Picture in Web app walk-through"]) && /^Tour, acme\/billing-api, 5 scenes, 3 with narration/.test(await rows(page).first().locator(".tour-row__main span").innerText()) && /minutes? ago|Just now/.test(await rows(page).first().locator("time").innerText()));
  const hrefs = await page.locator("ul.tour-list a").evaluateAll((links) => links.map((link) => link.getAttribute("href")));
  check("Each name links to its page and carries a way back to the library", hrefs.length === 5 && hrefs.every((href) => /[?&]from=%2Flibrary/.test(href)) && hrefs.some((href) => href.startsWith("/diagrams/")) && hrefs.some((href) => href.startsWith("/tours/")), hrefs[0]);

  // ---- repository ----
  const options = await page.getByLabel("Repository").locator("option").allInnerTexts();
  check("The repository menu lists every repository with its count", JSON.stringify(options) === JSON.stringify(["All repositories (5)", "acme/billing-api (3)", "acme/web-app (2)"]), options.join(" | "));
  await page.getByLabel("Repository").selectOption({ label: "acme/web-app (2)" });
  await settled(page);
  check("Choosing a repository narrows the list, the counts and the address", (await rows(page).count()) === 2 && /2 matches/.test(await page.locator(".acct-panel__count").first().innerText()) && url(page).searchParams.get("repo") === "r-web" && /Tours\s+1 item\b/.test(await page.locator(".lib-kinds").innerText()));
  check("A kind with nothing in this repository cannot be chosen", (await page.locator(".lib-kind", { hasText: "Diagrams" }).isDisabled()) && (await page.locator(".lib-kind", { hasText: "Recordings" }).isDisabled()) && (await page.locator(".lib-kind", { hasText: "Tours" }).isEnabled()));

  // ---- kinds ----
  await page.locator(".lib-kind", { hasText: "Pictures" }).click();
  await settled(page);
  check("Choosing a kind filters the list and marks the card as pressed", (await rows(page).count()) === 1 && (await page.locator(".lib-kind", { hasText: "Pictures" }).getAttribute("aria-pressed")) === "true" && /Pictures, newest first/.test(await page.locator("#lib-recent").innerText()) && url(page).searchParams.get("type") === "picture");
  await page.locator(".lib-kind", { hasText: "Pictures" }).click();
  await settled(page);
  check("Pressing it again clears the kind", (await rows(page).count()) === 2 && !url(page).searchParams.get("type"));
  await page.getByRole("button", { name: "Clear the filters" }).click();
  await settled(page);
  check("Clear the filters brings everything back and empties the address", (await rows(page).count()) === 5 && url(page).search === "" && (await page.getByLabel("Repository").inputValue()) === "");

  // ---- tags ----
  const chips = (await page.locator(".lib-chip").allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim());
  check("The tags in use are chips with counts", chips.includes("Public 1") && chips.includes("Has narration 1") && chips.includes("Private 1") && chips.includes("Voice only 1"), chips.join(" | "));
  await page.locator(".lib-chip", { hasText: "Has narration" }).click();
  await settled(page);
  check("Choosing a tag lists only what carries it", (await rows(page).count()) === 1 && (await names(page))[0] === "How an upload is billed" && (await page.locator(".lib-chip", { hasText: "Has narration" }).getAttribute("aria-pressed")) === "true");
  await page.locator(".lib-chip", { hasText: "Has narration" }).click();
  await settled(page);
  check("Choosing it again clears it", (await rows(page).count()) === 5);

  // ---- search ----
  await page.getByLabel("Search").fill("INVOICE");
  await settled(page);
  check("Search ignores case and matches names", (await rows(page).count()) === 1 && (await names(page))[0] === "Invoice pipeline");
  await page.getByLabel("Search").fill("web-app");
  await settled(page);
  check("Search also matches the repository", (await rows(page).count()) === 2);
  await page.getByLabel("Search").fill("zzzz nothing");
  await settled(page);
  check("A search with no result says so in words and offers a way out", (await rows(page).count()) === 0 && /Nothing matches these filters/.test(await page.locator(".acct-empty").innerText()));
  await page.getByRole("button", { name: "Show everything" }).click();
  await settled(page);
  check("Show everything empties the search and brings the rows back", (await page.getByLabel("Search").inputValue()) === "" && (await rows(page).count()) === 5);

  // ---- an address that is shared ----
  await open(page, "/library?repo=r-api&type=tour");
  check("An address with a repository and a kind opens that view, with the controls in step", (await rows(page).count()) === 1 && (await page.getByLabel("Repository").inputValue()) === "r-api" && (await page.locator(".lib-kind", { hasText: "Tours" }).getAttribute("aria-pressed")) === "true");
  await open(page, "/library?repo=not-a-repository&type=nonsense");
  check("An address with values that mean nothing falls back to everything", (await rows(page).count()) === 5 && (await page.getByLabel("Repository").inputValue()) === "");

  // ---- the keyboard ----
  await open(page);
  await page.getByLabel("Search").focus();
  await page.keyboard.press("Tab");
  check("Tab goes from the search box to the repository menu", await page.getByLabel("Repository").evaluate((element) => element === document.activeElement));
  await page.keyboard.press("ArrowDown");
  await settled(page);
  check("The arrow keys change the repository, and the list follows", (await rows(page).count()) === 3);
  await page.locator(".lib-chip").first().focus();
  await page.keyboard.press("Space");
  await settled(page);
  check("A tag is chosen with Space", (await page.locator(".lib-chip[aria-pressed='true']").count()) === 1);
  const ring = await page.locator(".lib-chip").first().evaluate((element) => getComputedStyle(element).outlineStyle);
  check("A focused chip shows a focus ring", ring === "solid" || ring === "auto", ring);

  // ---- the states ----
  const many = await newPage("many");
  await open(many);
  check("Twelve rows are shown at first, with how many there are", (await rows(many).count()) === 12 && /Showing 12 of 35/.test(await many.locator(".lib-more").innerText()));
  await many.getByRole("button", { name: "Show more" }).click();
  check("Show more adds rows until everything is shown", (await rows(many).count()) === 35 && (await many.getByRole("button", { name: "Show more" }).count()) === 0);
  await many.context().close();
  const empty = await newPage("empty");
  await open(empty);
  check("With nothing at all it says so and links to the dashboard", /Nothing here yet/.test(await empty.locator("main").innerText()) && (await empty.getByRole("link", { name: /Import a repository/ }).getAttribute("href")) === "/dashboard" && (await empty.locator("ul.tour-list").count()) === 0);
  await empty.context().close();
  const failed = await newPage("error");
  await open(failed);
  check("A failed load shows an alert with Try again, and no counts", /could not be loaded/.test(await failed.locator('[role="alert"]').innerText()) && (await failed.getByRole("button", { name: "Try again" }).count()) === 1 && (await failed.locator(".lib-kinds").count()) === 0);
  await failed.getByRole("button", { name: "Try again" }).click();
  await failed.waitForTimeout(400);
  check("Try again asks again and, while the problem lasts, still says so", (await failed.locator('[role="alert"]').count()) === 1);
  await failed.context().close();

  // ---- a phone ----
  const phone = await newPage("", { width: 360, height: 780 });
  await open(phone);
  check("At 360 px nothing scrolls sideways", !(await phone.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)));
  const small = await phone.evaluate(() =>
    [...document.querySelectorAll('main a[href], main button, main input, main select')]
      .filter((element) => { const box = element.getBoundingClientRect(); return box.width > 0 && box.height > 0 && box.height < 43.5 && !(element.tagName === "A" && getComputedStyle(element).display === "inline"); })
      .map((element) => `${element.tagName.toLowerCase()} "${(element.textContent || "").trim().slice(0, 20)}" ${Math.round(element.getBoundingClientRect().height)}px`),
  );
  check("Every field, button, chip and link on a phone is at least 44 px high", small.length === 0, small.slice(0, 5).join("; "));
  check("On a phone the kinds stack in one column and the fields stack too", (await phone.locator(".lib-kind").evaluateAll((cards) => new Set(cards.map((card) => Math.round(card.getBoundingClientRect().left))).size)) === 1 && (await phone.locator(".lib-filters .auth-field").evaluateAll((fields) => new Set(fields.map((field) => Math.round(field.getBoundingClientRect().left))).size)) === 1);
  await phone.context().close();
  await page.context().close();

  check("No script errors in the browser", errors.length === 0, errors.slice(0, 2).join(" | "));
} finally {
  await browser.close();
}
const failedChecks = results.filter((entry) => !entry.pass);
console.log(`\n${results.length - failedChecks.length} passed, ${failedChecks.length} failed.`);
if (failedChecks.length) process.exit(1);
