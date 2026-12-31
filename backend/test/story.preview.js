// "Tell my story" on a DEPLOYED preview site, up to the point where a video would be drawn (drawing is not run here, so it is short and cheap):
// a temporary person answers the questions, the script is written by the real model, the story is approved, then published without a video
// file, and a signed-out visitor reads the note and leaves a reaction. The answers below are made up TEST data, never shown as anyone's story.
//
//   AWS_PROFILE=snow node backend/test/story.preview.js <site> <backend url>
//   REPO=https://github.com/owner/name   also imports a project and expects a claim traced to its code
import { randomBytes } from "node:crypto";
import { chromium } from "playwright-core";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
import { fromIni } from "@aws-sdk/credential-providers";

const [site, backendUrl] = process.argv.slice(2);
if (!site?.startsWith("https://") || !backendUrl?.startsWith("https://")) throw new Error("Usage: node backend/test/story.preview.js <site> <backend url>");
if (!/utsav|preview/.test(site) && process.env.ALLOW_PRODUCTION !== "1") throw new Error("This test refuses production (set ALLOW_PRODUCTION=1 to override).");
process.env.AWS_REGION ??= "us-east-1";
const admin = createServerAdmin({ baseUrl: `${backendUrl}/auth`, awsCredentialsProvider: fromIni({ profile: process.env.AWS_PROFILE ?? "snow" }) });
const email = `describe-${Date.now()}@example.com`;
const password = `${randomBytes(12).toString("base64url")}Aa1`;
let passed = 0;
let failed = 0;
const check = (name, ok, extra = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? `  (${extra})` : ""}`);
  if (ok) passed += 1;
  else failed += 1;
};
const repo = process.env.REPO ?? "";
const repoName = repo.replace(/^https:\/\/github\.com\//, "");
// With a repository the test answers talk about a game whose server checks battles, so there is code to quote.
const GAME = [
  "I built it for test players who want a fair pirate game in the browser.",
  "I wanted nobody to be able to cheat by sending a made up battle result.",
  "The hardest problem was that the browser could report a false win for a battle.",
  "The server now replays the inputs of each battle before it pays any loot.",
  "I am proud because the server decides every battle result.",
];
const ANSWERS = repo ? GAME : [
  "I built it for a test person who keeps forgetting which plants to water.",
  "I wanted a reminder because the plants kept drying out on busy days.",
  "The reminder was sent twice because the timer started again after a restart.",
  "Saving the date of the last reminder stopped the second message from going out.",
  "I am proud because the plants are watered on time now.",
];

const created = await admin.createUser({ email, password, name: "Story Test", data: { emailVerified: true } });
const userId = created?.data?.user?.id ?? created?.data?.id;
check("A temporary account is made", Boolean(userId));
const browser = await chromium.launch({ channel: "chrome" });
const quiet = () => {
  try {
    window.localStorage.setItem("snow.onboarding", JSON.stringify({ status: "dismissed", index: 0, offered: true }));
    window.localStorage.setItem("snow.noLinkVideo", "1");
  } catch {
    /* sandboxed frame */
  }
};
const context = await browser.newContext({ viewport: { width: 1300, height: 1000 } });
await context.addInitScript(quiet);
const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
try {
  await page.goto(`${site}/signin`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard", { timeout: 60000 });
  if (repo) {
    await page.getByLabel("GitHub repository address").fill(repo);
    await page.getByRole("button", { name: "Add my project" }).click();
    await page.getByText(new RegExp(`Imported ${repoName.replace("/", "\\/")}: \\d+ files`)).waitFor({ timeout: 600000 });
  }
  await page.goto(`${site}/story`);
  await page.getByLabel("Your project").selectOption(repo ? { label: repoName } : { value: "none" });
  let next = 0;
  for (let turn = 0; turn < 20 && (await page.getByTestId("story-ask").count()); turn += 1) {
    const label = await page.locator("label[for=story-answer]").innerText();
    const enough = page.getByRole("button", { name: "That's enough" });
    const skip = page.getByRole("button", { name: "Skip", exact: true });
    if (await enough.count()) await enough.click();
    else if (/Who did you|Why did you|hardest|finally worked|proud of/.test(label)) {
      const at = /Who/.test(label) ? 0 : /Why did/.test(label) ? 1 : /hardest/.test(label) ? 2 : /finally/.test(label) ? 3 : 4;
      await page.locator("#story-answer").fill(ANSWERS[at]);
      await page.getByRole("button", { name: "Answer", exact: true }).click();
      next += 1;
    } else await skip.click();
  }
  check("The chat asks one question at a time and ends", next >= 4 && (await page.getByTestId("story-ask").count()) === 0, `${next} answers`);
  await page.getByLabel("Your name").fill("Story Test");
  await page.getByLabel("One line in your words").fill("A test of the story page.");
  await page.getByRole("button", { name: "Write my script" }).click();
  await page.getByTestId("story-lines").waitFor({ timeout: 240000 });
  const lines = await page.getByTestId("story-lines").locator("textarea").evaluateAll((items) => items.map((item) => item.value));
  check("The real model writes a script that passes the checks", lines.length >= 3, `${lines.length} lines`);
  console.log(lines.map((line) => `      ${line}`).join("\n"));
  if (repo) {
    const checked = await page.getByTestId("story-lines").getByText(/^Checked against /).allInnerTexts();
    check("At least one line is checked against real lines of the code", checked.length >= 1, checked.join("; "));
  }
  await page.getByRole("button", { name: "This is my story" }).click();
  await page.getByRole("heading", { name: "Your voice" }).waitFor({ timeout: 60000 });
  await page.locator(".story-scene").first().waitFor({ timeout: 60000 });
  const scenes = await page.locator(".story-scene").count();
  check("The approved story becomes scenes, each with Tell it yourself", scenes >= 3 && (await page.getByRole("link", { name: "Tell it yourself" }).count()) === scenes, `${scenes} scenes`);
  const studio = (await page.getByRole("link", { name: "Tell it yourself" }).first().getAttribute("href")).split("?")[0];
  await page.goto(`${site}${studio}?panel=publish`);
  await page.getByRole("button", { name: /^Publish version/ }).click({ timeout: 90000 });
  const link = page.locator('a[href*="/t/"]').first();
  await link.waitFor({ timeout: 90000 });
  const slug = (await link.getAttribute("href")).split("/t/").pop().split(/[?#]/)[0];
  check("The story is published", /^[0-9a-f]{12}$/.test(slug), slug);
  const visitor = await browser.newContext();
  await visitor.addInitScript(quiet);
  const open = await visitor.newPage();
  await open.goto(`${site}/t/${slug}`);
  await open.getByTestId("story-note").waitFor({ timeout: 90000 });
  check("A visitor without an account sees the creator's note", (await open.getByTestId("story-note").innerText()).includes("A test of the story page."));
  if (repo) {
    await open.getByText("Traced to the code").click();
    const href = await open.getByTestId("story-note").locator("details a").first().getAttribute("href");
    const target = await fetch(href.split("#")[0]);
    check("The claim links to the exact lines on GitHub", /\/blob\/[0-9a-f]{40}\/.+#L\d+-L\d+$/.test(href) && target.ok, href);
  }
  await open.getByRole("button", { name: /^Love it/ }).click();
  await open.waitForTimeout(2500);
  await open.reload();
  await open.getByRole("button", { name: /^Love it 1$/ }).waitFor({ timeout: 90000 });
  check("A reaction is counted and still there after a reload", true);
  check("The pages raised no errors", errors.length === 0, errors.slice(0, 2).join(" | "));
} catch (error) {
  check("The run completed without an exception", false, String(error?.message ?? error).slice(0, 500));
  await page.screenshot({ path: "story-preview-error.png" }).catch(() => {});
}
await browser.close();
if (userId) await admin.deleteUser({ userId }).catch(() => {});
console.log(`${passed} passed, ${failed} failed.`);
process.exit(failed ? 1 : 0);
