import { randomBytes } from "node:crypto";
// Browser test of the dashboard, profile, settings, help and docs pages against the
// LOCAL app. Run with the local stack up (`aws amplifygen3 local run`):
//   npm run test:account
//
// It creates temporary verified users, drives your installed Chrome through every
// control on those pages, checks a 360px phone layout, and deletes what it created.
import { existsSync, readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";

const state = JSON.parse(readFileSync(new URL("../../amplify.local.json", import.meta.url), "utf8")).local;
const url = state?.endpoint;
const APP = "http://localhost:3000";
const KEY = "hpk_v1.local";
const isLocal = (value) => /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(value ?? "");
if (!isLocal(url)) throw new Error("Refusing to run: the backend is not local.");

const chromePath = [
  process.env.CHROME_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "/usr/bin/google-chrome",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].find((candidate) => candidate && existsSync(candidate));
if (!chromePath) throw new Error("Chrome was not found. Set CHROME_PATH to its executable.");

process.env.AWS_REGION ??= "us-east-1";
const admin = createServerAdmin({ baseUrl: `${url}/auth` });
const run = Date.now();
const results = [];
const createdEmails = [];
const consoleErrors = [];
let repoClient = null;
let repoId = null;

function check(name, pass, detail = "") {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

async function makeUser(label) {
  const email = `acct-${label}-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  createdEmails.push(email);
  const { error } = await admin.createUser({ email, password, name: `Account ${label}`, data: { emailVerified: true } });
  if (error) throw new Error(`createUser ${label}: ${error.message}`);
  return { email, password };
}

async function signInThroughForm(page, user) {
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(user.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

const menuButton = (page) => page.getByRole("button", { name: /Account menu/ });
const overflowOf = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const browser = await chromium.launch({ executablePath: chromePath, headless: true });

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const watch = (target) => {
    target.on("pageerror", (error) => consoleErrors.push(error.message));
    target.on("console", (message) => {
      if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
    });
  };
  watch(page);

  const user = await makeUser("a");

  // Signed-out access -------------------------------------------------------------------------
  for (const path of ["/dashboard", "/profile", "/settings"]) {
    await page.goto(`${APP}${path}`);
    await page.waitForURL("**/signin");
    check(`${path} sends a signed-out visitor to sign in`, true);
  }
  await page.goto(`${APP}/settings`);
  await page.waitForURL("**/signin");
  await signInThroughForm(page, user);
  await page.waitForURL(`${APP}/settings`);
  check("After sign-in the visitor lands on the page they asked for", true);

  // Dashboard ---------------------------------------------------------------------------------------
  await page.getByRole("navigation", { name: "Account" }).getByRole("link", { name: "Dashboard" }).click();
  await page.waitForURL("**/dashboard");
  await page.getByRole("heading", { name: "Dashboard", level: 1 }).waitFor();
  await page.getByText("You haven't imported a repository.").waitFor();
  check("The dashboard shows an honest empty state", true);
  const navBox = await page.getByRole("navigation", { name: "Account" }).boundingBox();
  const titleBox = await page.locator(".acct__title").boundingBox();
  check("The account navigation is a bar across the top, above the page title, not a column at the side", navBox.width > 700 && navBox.height < 70 && navBox.y < titleBox.y && navBox.x <= titleBox.x + 1, `${Math.round(navBox.width)} by ${Math.round(navBox.height)}`);
  check("Profile, Settings and Help sit at the right end of the bar", (await page.locator(".acct-nav__link--secondary").first().boundingBox()).x > navBox.x + navBox.width / 2);
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/account-nav.png` });
  check("The dashboard leads with the next step: import a repository", (await page.locator(".home-next").getByRole("heading", { level: 2 }).innerText()) === "Import a repository");
  check("Email and Verified are on the profile page, not the dashboard", (await page.locator(".acct-facts").count()) === 0);
  check("The page title names the page", (await page.title()) === "Dashboard | CodeTrail");

  // A real repository row appears in the list ---------------------------------------------------
  repoClient = createClient(url, KEY);
  const signedIn = await repoClient.auth.signIn.email({ email: user.email, password: user.password });
  if (signedIn.error) throw new Error(signedIn.error.message);
  const inserted = await repoClient.from("repositories").insert({ github_owner: "Utsav-Singh-35", github_name: "Alemeno-Assignment" }).select().single();
  if (inserted.error) throw new Error(inserted.error.message);
  repoId = inserted.data.id;
  await page.reload();
  const repoLink = page.getByRole("link", { name: "Utsav-Singh-35/Alemeno-Assignment" });
  await repoLink.waitFor();
  check("An imported repository is listed with a link to its page", (await repoLink.getAttribute("href")) === `/repositories/${repoId}`);
  check("It also links to GitHub", (await page.locator(".acct-repos").getByRole("link", { name: "on GitHub" }).getAttribute("href")) === "https://github.com/Utsav-Singh-35/Alemeno-Assignment");
  check("The repository count says 1 imported", await page.getByText("1 imported").isVisible());

  // Account menu -------------------------------------------------------------------------------------------
  await menuButton(page).click();
  check("The account menu opens", await menuButton(page).getAttribute("aria-expanded") === "true");
  const panel = page.locator(".account-menu__panel");
  for (const label of ["Dashboard", "Profile", "Settings", "Help"]) {
    check(`The account menu has a ${label} link`, await panel.getByRole("link", { name: label }).isVisible());
  }
  await page.keyboard.press("Escape");
  check("Escape closes the account menu", (await menuButton(page).getAttribute("aria-expanded")) === "false");
  check("Escape returns focus to the menu button", await menuButton(page).evaluate((el) => el === document.activeElement));
  await menuButton(page).click();
  await page.mouse.click(700, 500);
  check("Clicking elsewhere closes the account menu", (await menuButton(page).getAttribute("aria-expanded")) === "false");
  await menuButton(page).click();
  await panel.getByRole("link", { name: "Profile" }).click();
  await page.waitForURL("**/profile");
  // The menu closes in an effect after the page changes, so wait for it instead of reading at once.
  await page.locator(".account-menu__panel").waitFor({ state: "detached", timeout: 5000 });
  check("A menu link opens its page and closes the menu", true);

  // Profile ------------------------------------------------------------------------------------------------------
  const profile = page.getByRole("region", { name: "Profile details" });
  await profile.getByText("Email and password").waitFor();
  const profileText = await profile.innerText();
  check("The profile shows name, email and verification", profileText.includes("Account a") && profileText.includes(user.email) && profileText.includes("Verified"));
  check("The profile shows the sign-in method", profileText.includes("Email and password"));
  check("The profile shows a real member-since date", !profileText.includes("Unknown") && /\d{4}/.test(profileText));

  // Settings: name ------------------------------------------------------------------------------------------------------
  await page.getByRole("link", { name: "Edit your name or password" }).click();
  await page.waitForURL("**/settings");
  const save = page.getByRole("button", { name: "Save name" });
  check("Save name is disabled until the name changes", await save.isDisabled());
  await page.getByLabel("Name", { exact: true }).fill("Renamed Tester");
  await save.click();
  await page.getByText("Name saved.").waitFor();
  check("A new display name saves", true);
  await page.waitForFunction(() => document.querySelector(".account-menu__name")?.textContent === "Renamed Tester");
  check("The header shows the new name without a reload", true);

  // Settings: password ------------------------------------------------------------------------------------------------------
  const change = page.getByRole("button", { name: "Change password" });
  await change.click();
  check("An empty password form is stopped by the browser", await page.getByLabel("Current password", { exact: true }).evaluate((el) => !el.validity.valid));
  const newPassword = `${randomBytes(12).toString("base64url")}Aa1`;
  await page.getByLabel("Current password", { exact: true }).fill("this-is-not-it-123");
  await page.getByLabel("New password", { exact: true }).fill(newPassword);
  await page.getByLabel("Confirm new password", { exact: true }).fill(`Other-${newPassword}`);
  await change.click();
  await page.getByText("The two passwords don't match.").waitFor();
  check("Mismatched new passwords are explained", true);
  await page.getByLabel("Confirm new password", { exact: true }).fill(newPassword);
  await change.click();
  await page.getByRole("alert").filter({ hasText: "current password is wrong" }).waitFor();
  check("A wrong current password is explained", true);
  await page.getByLabel("Current password", { exact: true }).fill(user.password);
  await change.click();
  await page.getByText(/Password changed/).waitFor();
  check("The password changes with the right current password", true);

  // Settings: other devices -----------------------------------------------------------------------------------------------------
  const other = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const otherPage = await other.newPage();
  watch(otherPage);
  await otherPage.goto(`${APP}/signin`);
  await signInThroughForm(otherPage, { email: user.email, password: newPassword });
  await otherPage.waitForURL("**/dashboard");
  await page.reload();
  const devices = page.locator(".acct-sessions li");
  await devices.first().waitFor();
  check("Settings lists both signed-in devices", (await devices.count()) >= 2, `${await devices.count()} listed`);
  check("A device is named by browser and system", /Chrome on /.test(await devices.first().innerText()));
  await page.getByRole("button", { name: "Sign out my other devices" }).last().click();
  await page.getByText("Your other devices were signed out.").first().waitFor();
  check("Sign out other devices reports success", true);
  await otherPage.reload();
  await otherPage.waitForURL("**/signin");
  check("The other device is signed out", true);
  await other.close();

  // Help ----------------------------------------------------------------------------------------------------------------------
  await page.getByRole("navigation", { name: "Account" }).getByRole("link", { name: "Help" }).click();
  await page.waitForURL("**/help");
  const first = page.locator(".help-item").first();
  check("Help answers start closed", (await first.getAttribute("open")) === null);
  await first.locator("summary").click();
  check("Clicking a question opens its answer", (await first.getAttribute("open")) !== null);
  await first.locator("summary").focus();
  await page.keyboard.press("Enter");
  check("Enter closes a question again", (await first.getAttribute("open")) === null);
  await page.keyboard.press("Space");
  check("Space opens a question", (await first.getAttribute("open")) !== null);

  // Docs section ---------------------------------------------------------------------------------------------------------------
  await page.getByRole("link", { name: "Docs", exact: true }).first().click();
  await page.waitForURL(`${APP}/#docs`);
  await page.waitForFunction(() => Math.abs(document.getElementById("docs")?.getBoundingClientRect().top ?? 9999) < 8);
  check("The header Docs link scrolls the home page to the docs", true);
  await page.getByRole("navigation", { name: "Docs sections" }).getByRole("link", { name: "What works today" }).click();
  await page.waitForFunction(() => Math.abs(document.getElementById("docs-status")?.getBoundingClientRect().top ?? 9999) < 120);
  check("A docs index link scrolls to its section", true);
  const docsText = await page.locator("#docs").innerText();
  check("The docs section names the three agents and the three levels", ["Tour Builder", "Maintenance", "Improvement", "Deep", "Symbols", "Any file"].every((word) => docsText.includes(word)));
  const em = await page.evaluate(() => document.body.innerText.includes("\u2014"));
  check("No em dash appears in the page text", !em);

  // Signed-out Help ------------------------------------------------------------------------------------------------------------------
  const visitor = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const visitorPage = await visitor.newPage();
  watch(visitorPage);
  await visitorPage.goto(`${APP}/help`);
  await visitorPage.getByRole("heading", { name: "Help", level: 1 }).waitFor();
  check("Help opens for a signed-out visitor without the account sidebar", (await visitorPage.locator(".acct-nav").count()) === 0);
  await visitor.close();

  // Phone layout ------------------------------------------------------------------------------------------------------------------------
  const phone = await browser.newContext({
    viewport: { width: 360, height: 740 },
    isMobile: true,
    hasTouch: true,
    storageState: await context.storageState(),
  });
  const mobile = await phone.newPage();
  watch(mobile);
  for (const path of ["/", "/#docs", "/dashboard", "/profile", "/settings", "/help"]) {
    await mobile.goto(`${APP}${path}`);
    await mobile.waitForLoadState("networkidle");
    const overflow = await overflowOf(mobile);
    check(`No sideways scrolling on a 360px phone at ${path}`, overflow <= 0, `overflow ${overflow}px`);
  }
  for (const path of ["/dashboard", "/settings", "/help"]) {
    await mobile.goto(`${APP}${path}`);
    await mobile.waitForLoadState("networkidle");
    const small = await mobile.evaluate(() =>
      [...document.querySelectorAll("button, summary, .nav-link, .acct-nav__link, input:not([type=checkbox]), .acct-panel__links a")]
        .filter((el) => el.offsetParent !== null)
        .map((el) => ({ name: (el.textContent?.trim() || el.id || el.className).slice(0, 24), height: Math.round(el.getBoundingClientRect().height) }))
        .filter((item) => item.height < 44),
    );
    check(`Controls are at least 44px tall on a phone at ${path}`, small.length === 0, small.map((s) => `${s.name}:${s.height}`).join(", "));
  }
  await mobile.goto(`${APP}/dashboard`);
  await menuButton(mobile).click();
  const box = await mobile.locator(".account-menu__panel").boundingBox();
  check("The account menu stays inside a 360px screen", box && box.x >= 0 && box.x + box.width <= 360, box ? `x ${Math.round(box.x)}, right ${Math.round(box.x + box.width)}` : "no box");
  await phone.close();

  // Sign out ------------------------------------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/dashboard`);
  await menuButton(page).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL(`${APP}/`);
  check("Sign out from the menu returns to the home page", true);
  await page.goto(`${APP}/dashboard`);
  await page.waitForURL("**/signin");
  check("The dashboard is closed again after sign-out", true);

  check("The browser console showed no errors", consoleErrors.length === 0, consoleErrors.slice(0, 2).join(" | "));
} catch (error) {
  check("Account test completed", false, error.message.split("\n")[0]);
} finally {
  await browser.close();
  if (repoClient && repoId) await repoClient.from("repositories").delete().eq("id", repoId);
  let removed = 0;
  for (const address of createdEmails) {
    const found = await admin.listUsers({ search: { field: "email", value: address } });
    for (const user of found.data?.users ?? []) {
      if (user.email === address) {
        await admin.deleteUser({ userId: user.id });
        removed += 1;
      }
    }
  }
  const failed = results.filter((result) => !result.pass).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed. Deleted ${removed} test users.`);
  process.exitCode = failed ? 1 : 0;
}
