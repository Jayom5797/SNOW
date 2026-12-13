import { randomBytes } from "node:crypto";
// Browser test of the tour list and the tour editor against the LOCAL app.
// Run with the local stack up (`aws amplifygen3 local run`):  npm run test:tours-ui -w backend
//
// It creates temporary verified users, gives the first one an imported repository (as the
// worker would), drives your installed Chrome through every control, checks what was really
// saved in the database, checks a 360px phone layout, and deletes everything it made.
import { existsSync, readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";

const state = JSON.parse(readFileSync(new URL("../../amplify.local.json", import.meta.url), "utf8")).local;
const url = state?.endpoint;
const APP = "http://localhost:3000";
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
const service = createClient(url, undefined, { awsCredentialsProvider: async () => ({ accessKeyId: "local", secretAccessKey: "local" }) });
const run = Date.now();
const results = [];
const emails = [];
const consoleErrors = [];

function check(name, pass, detail = "") {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

async function makeUser(label) {
  const email = `tours-ui-${label}-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  emails.push(email);
  const { data, error } = await admin.createUser({ email, password, name: `Tours ${label}`, data: { emailVerified: true } });
  if (error) throw new Error(`createUser ${label}: ${error.message}`);
  return { email, password, id: (data.user ?? data).id };
}

async function signIn(page, user) {
  await page.goto(`${APP}/signin`);
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(user.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard");
}

const must = (result, what) => {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  return result.data;
};
const status = (page) => page.locator(".save-status").first();
const waitSaved = (page) => page.locator(".save-status", { hasText: "All changes saved" }).waitFor();
const titles = (page) => page.locator(".scene-row__main input").evaluateAll((inputs) => inputs.map((input) => input.value));
const sceneTitlesInDb = async (draftId) => must(await service.from("tour_drafts").select("content,revision").eq("id", draftId).single(), "draft").content.scenes.map((scene) => scene.title);

const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  const user = await makeUser("a");
  const other = await makeUser("b");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "tours-ui", github_name: `demo-${run}` }).select("id").single(), "repo");
  must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "a".repeat(40), status: "ready", completed_at: new Date().toISOString() }), "snapshot");

  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const watch = (target) => {
    target.on("pageerror", (error) => consoleErrors.push(error.message));
    target.on("console", (message) => {
      if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
    });
  };
  watch(page);

  // The list, empty --------------------------------------------------------------------------
  await signIn(page, user);
  await page.getByRole("navigation", { name: "Account" }).getByRole("link", { name: "Tours" }).click();
  await page.waitForURL("**/tours");
  await page.getByText("You haven't made a tour yet.").waitFor();
  check("The Tours page starts with an honest empty state", true);
  check("The page title names the page", (await page.title()) === "Tours | CodeTrail");

  // Creating ------------------------------------------------------------------------------------
  const create = page.getByRole("button", { name: "Create tour" });
  check("Create tour is disabled until there is a title", await create.isDisabled());
  check("The repository menu lists the imported repository", (await page.getByLabel("Repository").innerText()).includes(`tours-ui/demo-${run}`));
  await page.getByLabel("Title", { exact: true }).fill("  Upload walkthrough  ");
  await create.click();
  await page.waitForURL("**/tours/*");
  const tourId = page.url().split("/").pop();
  await page.getByRole("heading", { name: "Scenes", exact: true }).waitFor();
  check("Creating a tour opens its editor", true);
  check("The editor shows the trimmed title", (await page.getByLabel("Tour name").inputValue()) === "Upload walkthrough");
  check("The editor names the repository and pinned commit", (await page.locator(".studio-top__meta").innerText()).includes(`tours-ui/demo-${run}`) && (await page.locator(".studio-top__meta code").innerText()) === "aaaaaaa");
  await waitSaved(page);
  check("A new tour reports that everything is saved", true);
  await page.getByText("This tour has no scenes yet.").waitFor();
  check("A new tour has an honest empty scene list", true);
  const draftId = must(await service.from("tour_drafts").select("id").eq("tour_id", tourId).single(), "draft id").id;

  // Scenes ----------------------------------------------------------------------------------------
  const add = page.getByRole("button", { name: "Add a scene" });
  await add.click();
  await page.getByLabel("Title of scene 1").waitFor();
  check("Adding a scene puts the cursor in its title", await page.getByLabel("Title of scene 1").evaluate((el) => el === document.activeElement));
  await page.keyboard.type("Upload");
  await page.waitForFunction(() => document.querySelector(".save-status")?.textContent === "Unsaved changes" || document.querySelector(".save-status")?.textContent === "Saving…" || document.querySelector(".save-status")?.textContent === "All changes saved");
  await waitSaved(page);
  check("Typing a scene title saves on its own", (await sceneTitlesInDb(draftId)).join("|") === "Upload");

  await add.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.type("Clean the rows");
  await add.focus();
  await page.keyboard.press("Space");
  await page.keyboard.type("Report");
  await waitSaved(page);
  check("The keyboard can add scenes with Enter and Space", (await titles(page)).join("|") === "Upload|Clean the rows|Report");
  check("All three scenes reached the database in order", (await sceneTitlesInDb(draftId)).join("|") === "Upload|Clean the rows|Report");
  const revisionAfterAdds = must(await service.from("tour_drafts").select("revision").eq("id", draftId).single(), "revision").revision;
  check("Each save raised the revision", revisionAfterAdds > 1, `revision ${revisionAfterAdds}`);

  // Reordering
  check("The first scene cannot move up and the last cannot move down", (await page.getByRole("button", { name: "Move Upload up" }).isDisabled()) && (await page.getByRole("button", { name: "Move Report down" }).isDisabled()));
  await page.getByRole("button", { name: "Move Report up" }).click();
  await waitSaved(page);
  check("Move up swaps a scene with the one above", (await titles(page)).join("|") === "Upload|Report|Clean the rows");
  await page.getByRole("button", { name: "Move Upload down" }).click();
  await waitSaved(page);
  const afterDown = (await titles(page)).join("|");
  check("Move down swaps a scene with the one below", afterDown === "Report|Upload|Clean the rows", afterDown);
  check("The new order is what the database holds", (await sceneTitlesInDb(draftId)).join("|") === "Report|Upload|Clean the rows");

  // Deleting
  await page.getByRole("button", { name: "Delete Upload" }).click();
  await page.getByRole("button", { name: "Delete scene" }).waitFor();
  await page.getByRole("button", { name: "Keep it" }).click();
  check("Keep it cancels a scene delete", (await titles(page)).length === 3);
  await page.getByRole("button", { name: "Delete Upload" }).click();
  await page.getByRole("button", { name: "Delete scene" }).click();
  await waitSaved(page);
  check("Deleting a scene removes it, after a confirmation", (await titles(page)).join("|") === "Report|Clean the rows" && (await sceneTitlesInDb(draftId)).join("|") === "Report|Clean the rows");
  check("Focus returns to Add a scene after a delete", await add.evaluate((el) => el === document.activeElement));

  // An edit the format refuses
  await page.getByLabel("Title of scene 1").fill("   ");
  await page.locator(".save-status--bad").waitFor();
  check("A blank scene title is explained and not saved", (await page.locator(".save-status--bad").innerText()).includes("can't be empty") && (await sceneTitlesInDb(draftId)).join("|") === "Report|Clean the rows");
  await page.getByLabel("Title of scene 1").fill("Report");
  await waitSaved(page);
  check("Fixing the title saves again", true);

  // Persistence
  await page.reload();
  await page.getByRole("heading", { name: "Scenes", exact: true }).waitFor();
  check("Scenes survive a reload", (await titles(page)).join("|") === "Report|Clean the rows");

  // Renaming the tour
  const saveName = page.getByRole("button", { name: "Save name" });
  check("Save name only appears once the name has changed", (await saveName.count()) === 0);
  await page.getByLabel("Tour name").fill("Upload walkthrough v2");
  await saveName.click();
  await page.getByText("Name saved.").waitFor();
  check("Renaming the tour saves it", must(await service.from("tours").select("title").eq("id", tourId).single(), "tour").title === "Upload walkthrough v2");
  await page.getByLabel("Tour name").fill("   ");
  check("A blank tour name cannot be saved", (await saveName.count()) === 0);
  await page.getByLabel("Tour name").fill("Upload walkthrough v2");

  // Two tabs
  const second = await context.newPage();
  watch(second);
  await second.goto(`${APP}/tours/${tourId}`);
  await second.getByRole("heading", { name: "Scenes", exact: true }).waitFor();
  await second.getByLabel("Title of scene 2").fill("Clean rows (second tab)");
  await waitSaved(second);
  await page.getByLabel("Title of scene 1").fill("Report (first tab)");
  await page.getByRole("alert").filter({ hasText: "changed in another tab" }).waitFor({ timeout: 15000 });
  check("An edit from a stale tab is refused with a clear message", true);
  check("The newer tab's work was not overwritten", (await sceneTitlesInDb(draftId)).join("|") === "Report|Clean rows (second tab)");
  check("A stale tab cannot add more scenes", await page.getByRole("button", { name: "Add a scene" }).isDisabled());
  await page.getByRole("button", { name: "Reload the tour" }).click();
  await page.getByText("Clean rows (second tab)", { exact: false }).or(page.locator('input[value="Clean rows (second tab)"]')).first().waitFor();
  check("Reloading brings in the latest version", (await titles(page)).join("|") === "Report|Clean rows (second tab)");
  await second.close();

  // The list again
  await page.getByRole("link", { name: "Back to your tours" }).click();
  await page.getByRole("link", { name: "Upload walkthrough v2" }).waitFor();
  check("The tour appears in the list with its repository", (await page.locator(".tour-row").first().innerText()).includes(`tours-ui/demo-${run}`));
  check("The list shows it as private", (await page.locator(".tour-row").first().innerText()).includes("Private"));

  // Privacy
  const stranger = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const strangerPage = await stranger.newPage();
  watch(strangerPage);
  await signIn(strangerPage, other);
  await strangerPage.goto(`${APP}/tours/${tourId}`);
  await strangerPage.getByText("That tour wasn't found.").waitFor();
  check("Another user cannot open the tour", true);
  await strangerPage.goto(`${APP}/tours`);
  await strangerPage.getByText("You need an imported repository to build a tour.").waitFor();
  check("A user with no imports is told to import first", true);
  await stranger.close();
  const visitor = await browser.newContext();
  const visitorPage = await visitor.newPage();
  await visitorPage.goto(`${APP}/tours/${tourId}`);
  await visitorPage.waitForURL("**/signin");
  check("A signed-out visitor is sent to sign in", true);
  await visitor.close();

  // Phone layout
  const phone = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, storageState: await context.storageState() });
  const mobile = await phone.newPage();
  watch(mobile);
  for (const path of ["/tours", `/tours/${tourId}`]) {
    await mobile.goto(`${APP}${path}`);
    await mobile.waitForLoadState("networkidle");
    await mobile.waitForTimeout(400);
    const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(`No sideways scrolling on a 360px phone at ${path.replace(tourId, ":id")}`, overflow <= 0, `overflow ${overflow}px`);
    const small = await mobile.evaluate(() =>
      [...document.querySelectorAll("main button, main a, main input:not([type=checkbox]):not([type=radio]), main select, main .publish__who label, summary")]
        .filter((el) => el.offsetParent !== null && !el.closest(".visually-hidden"))
        .map((el) => ({ name: (el.textContent?.trim() || el.getAttribute("aria-label") || el.id).slice(0, 24), height: Math.round(el.getBoundingClientRect().height) }))
        .filter((item) => item.height < 44),
    );
    check(`Controls are at least 44px tall on a phone at ${path.replace(tourId, ":id")}`, small.length === 0, small.map((s) => `${s.name}:${s.height}`).join(", "));
  }
  await phone.close();

  // Deleting the tour
  await page.getByRole("button", { name: "Delete Upload walkthrough v2" }).click();
  await page.getByRole("button", { name: "Keep it" }).click();
  check("Keep it cancels a tour delete", (await page.locator(".tour-row").count()) === 1);
  await page.getByRole("button", { name: "Delete Upload walkthrough v2" }).click();
  await page.getByRole("button", { name: "Delete tour" }).click();
  await page.getByText("You haven't made a tour yet.").waitFor();
  check("Deleting a tour removes it from the list", true);
  const left = must(await service.from("tour_drafts").select("id").eq("tour_id", tourId), "draft left");
  check("The deleted tour's draft is gone from the database", left.length === 0);

  check("The browser console showed no errors", consoleErrors.length === 0, consoleErrors.slice(0, 2).join(" | "));
} catch (error) {
  check("Tours test completed", false, String(error.message).split("\n")[0]);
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
