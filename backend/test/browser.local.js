import { randomBytes } from "node:crypto";
// Browser test of the sign-up, sign-in and password pages against the LOCAL app.
// Run with the local stack up (`aws amplifygen3 local run`):  npm run test:browser
//
// It drives your installed Chrome through the real forms, reads emails from Mailpit,
// checks the layout on a phone-sized screen, and deletes the users it creates.
// It needs no browser download: playwright-core uses Chrome that is already installed.
import { existsSync, readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";

const state = JSON.parse(readFileSync(new URL("../../amplify.local.json", import.meta.url), "utf8")).local;
const url = state?.endpoint;
const mail = state?.mail_url;
const APP = "http://localhost:3000";
const isLocal = (value) => /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(value ?? "");
if (!isLocal(url) || !isLocal(mail)) throw new Error("Refusing to run: the backend or mail catcher is not local.");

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
const emails = [];
const consoleErrors = [];

function check(name, pass, detail = "") {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function latestMail(to, subjectPart, sinceMs) {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    const list = await (await fetch(`${mail}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`)).json();
    const hit = (list.messages ?? []).find(
      (m) => new Date(m.Created).getTime() >= sinceMs && m.Subject.toLowerCase().includes(subjectPart),
    );
    if (hit) return await (await fetch(`${mail}/api/v1/message/${hit.ID}`)).json();
    await sleep(500);
  }
  return null;
}

const linkIn = (message, prefix) =>
  `${message.Text ?? ""}\n${message.HTML ?? ""}`
    .match(/https?:\/\/[^\s"'<>]+/g)
    ?.map((link) => link.replace(/&amp;/g, "&"))
    .find((link) => link.startsWith(prefix));


// Signing out lives in the account menu in the header.
async function signOutFromMenu(page) {
  await page.getByRole("button", { name: /Account menu/ }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
}
async function waitForSignedIn(page) {
  await page.getByRole("button", { name: /Account menu/ }).waitFor();
}
const browser = await chromium.launch({ executablePath: chromePath, headless: true });

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
  });

  const email = `ui-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  emails.push(email);

  // Header -----------------------------------------------------------------------
  await page.goto(`${APP}/`);

  // The hero subtitle sits on the dark sky, so its text must be light. A dark colour here
  // went unnoticed once because it made the text almost invisible rather than broken.
  const contrast = await page.locator(".hero-lead").evaluate((el) => {
    // Chrome reports a mixed colour as `color(srgb 0.9 0.9 0.8 / 0.8)`, with channels from
    // 0 to 1, and a plain one as `rgb(239, 233, 222)`, with channels from 0 to 255.
    const text = getComputedStyle(el).color;
    const numbers = text.match(/[\d.]+/g).map(Number);
    const unit = text.startsWith("color(") ? 255 : 1;
    const alpha = text.includes("/") || numbers.length === 4 ? numbers[3] : 1;
    const sky = [16, 16, 15]; // the page background, #10100f
    const blended = numbers.slice(0, 3).map((value, i) => value * unit * alpha + sky[i] * (1 - alpha));
    const luminance = (rgb) => {
      const [r, g, b] = rgb.map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    return (luminance(blended) + 0.05) / (luminance(sky) + 0.05);
  });
  check("The hero subtitle is readable on the dark sky", contrast >= 7, `contrast ${contrast.toFixed(1)}:1`);

  await page.getByRole("link", { name: "Sign in" }).first().click();
  await page.waitForURL("**/signin");
  await page.waitForFunction(() => document.title.startsWith("Sign in"));
  check("The header Sign in link opens the sign-in page", (await page.title()) === "Sign in | CodeTrail");

  // Empty and wrong sign-in ---------------------------------------------------------
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  const emailInput = page.getByLabel("Email");
  check("An empty form is stopped by the browser", await emailInput.evaluate((el) => !el.validity.valid));

  await emailInput.fill(`nobody-${run}@example.com`);
  await page.getByLabel("Password", { exact: true }).fill("not-a-real-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  const wrong = page.getByRole("alert");
  await wrong.waitFor();
  check("A wrong password shows a plain error", (await wrong.innerText()).includes("email or password is wrong"));

  // Create an account --------------------------------------------------------------------
  await page.getByRole("link", { name: "Create an account" }).click();
  await page.waitForURL("**/signup");
  await page.getByLabel("Name").fill("Browser Test");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("short");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByText("Use at least 10 characters.").last().waitFor();
  check("A short password is explained next to the field", true);

  const startedAt = Date.now() - 1000;
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByRole("heading", { name: "Check your email" }).waitFor();
  check("Create account moves to the check-your-email screen", (await page.content()).includes(email));
  check("The send-again button waits before it can be used", await page.getByRole("button", { name: /Send it again in/ }).isDisabled());

  // Confirm by email -------------------------------------------------------------------------
  const verifyMail = await latestMail(email, "verify", startedAt);
  check("The confirmation email arrives", Boolean(verifyMail));
  const verifyLink = verifyMail ? linkIn(verifyMail, url) : null;
  await page.goto(verifyLink);
  await page.waitForURL("**/verify-email");
  await page.getByRole("heading", { name: "Email confirmed" }).waitFor();
  check("The confirmation link lands on the confirmation page", true);

  // Sign in ------------------------------------------------------------------------------------------
  await page.goto(`${APP}/signin`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Show password" }).click();
  check("Show password reveals the text", (await page.getByLabel("Password", { exact: true }).getAttribute("type")) === "text");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL(`${APP}/dashboard`);
  await waitForSignedIn(page);
  check("Signing in opens the dashboard with the account menu in the header", true);

  await page.reload();
  await waitForSignedIn(page);
  check("The session survives a reload", true);

  await page.goto(`${APP}/signin`);
  await page.waitForURL(`${APP}/dashboard`);
  check("A signed-in user is sent away from the sign-in page", true);

  await signOutFromMenu(page);
  await page.waitForURL(`${APP}/`);
  await page.getByRole("link", { name: "Sign in" }).first().waitFor();
  check("Sign out returns to the home page with the signed-out header", true);

  // Forgot and reset password ---------------------------------------------------------------------------
  const resetEmail = `ui-reset-${run}@example.com`;
  emails.push(resetEmail);
  const created = await admin.createUser({
    email: resetEmail,
    password: `${randomBytes(12).toString("base64url")}Aa1`,
    name: "Reset UI",
    data: { emailVerified: true },
  });
  if (created.error) throw new Error(created.error.message);

  const resetStart = Date.now() - 1000;
  await page.goto(`${APP}/signin`);
  await page.getByRole("link", { name: "Forgot your password?" }).click();
  await page.waitForURL("**/forgot-password");
  await page.getByLabel("Email").fill(resetEmail);
  await page.getByRole("button", { name: "Send the reset link" }).click();
  await page.getByRole("heading", { name: "Check your email" }).waitFor();
  check("Forgot password shows the same neutral screen", (await page.content()).includes("If an account exists"));

  const resetMail = await latestMail(resetEmail, "reset", resetStart);
  check("The reset email arrives", Boolean(resetMail));
  await page.goto(linkIn(resetMail, url));
  await page.waitForURL("**/reset-password?token=*");
  await page.getByLabel("New password", { exact: true }).fill(`New-pass-${run}`);
  await page.getByLabel("Confirm new password", { exact: true }).fill(`Different-${run}`);
  await page.getByRole("button", { name: "Save new password" }).click();
  await page.getByText("The two passwords don't match.").waitFor();
  check("Mismatched passwords are explained next to the field", true);

  await page.getByLabel("Confirm new password", { exact: true }).fill(`New-pass-${run}`);
  await page.getByRole("button", { name: "Save new password" }).click();
  await page.getByRole("heading", { name: "Password updated" }).waitFor();
  check("A new password can be saved", true);

  await page.goto(`${APP}/reset-password`);
  await page.getByRole("heading", { name: "This link doesn't work" }).waitFor();
  check("A reset page with no token explains the problem", true);

  await page.getByRole("link", { name: "Back to sign in" }).click();
  await page.getByLabel("Email").fill(resetEmail);
  await page.getByLabel("Password", { exact: true }).fill(`New-pass-${run}`);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await waitForSignedIn(page);
  check("The new password signs in through the form", true);
  await signOutFromMenu(page);
  await page.waitForURL(`${APP}/`);

  // GitHub option ---------------------------------------------------------------------------------------------
  await page.goto(`${APP}/signin`);
  const [request] = await Promise.all([
    page.waitForRequest((r) => r.url().includes("github.com/login/oauth/authorize")),
    page.getByRole("button", { name: "Continue with GitHub" }).click(),
  ]);
  check("Continue with GitHub starts the GitHub sign-in", request.url().includes("client_id=Ov23li3BQCjfU6dmHiKJ"));

  // Keyboard ----------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/signin`);
  await page.keyboard.press("Tab");
  const focused = await page.evaluate(() => document.activeElement?.tagName + ":" + (document.activeElement?.id ? "id" : ""));
  check("Keyboard focus moves into the page", /A|INPUT|BUTTON/.test(focused), focused);
  await page.getByLabel("Email").focus();
  const ring = await page.getByLabel("Email").evaluate((el) => getComputedStyle(el).outlineStyle !== "none" || getComputedStyle(el).boxShadow !== "none");
  check("A focused field has a visible focus indicator", ring);

  // Phone-sized layout ---------------------------------------------------------------------------------------------
  const phone = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  const mobile = await phone.newPage();
  for (const path of ["/", "/signin", "/signup", "/forgot-password", "/reset-password?token=x", "/verify-email"]) {
    await mobile.goto(`${APP}${path}`);
    await mobile.waitForLoadState("networkidle");
    const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(`No sideways scrolling on a 360px phone at ${path}`, overflow <= 0, `overflow ${overflow}px`);
  }
  await mobile.goto(`${APP}/signin`);
  const small = await mobile.evaluate(() =>
    [...document.querySelectorAll("button, a.auth-button, input")]
      .filter((el) => el.offsetParent !== null)
      .map((el) => ({ name: el.textContent?.trim() || el.id, height: Math.round(el.getBoundingClientRect().height) }))
      .filter((item) => item.height < 44),
  );
  check("Form controls are at least 44px tall on a phone", small.length === 0, small.map((s) => `${s.name}:${s.height}`).join(", "));
  await phone.close();

  check("The browser console showed no errors", consoleErrors.length === 0, consoleErrors.slice(0, 2).join(" | "));
} catch (error) {
  check("Browser test completed", false, error.message.split("\n")[0]);
} finally {
  await browser.close();
  let removed = 0;
  for (const address of emails) {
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
