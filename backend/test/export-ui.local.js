import { randomBytes } from "node:crypto";
// Test of the Export button in the studio, LOCAL app only. A tour with two text cards is exported through the real dialog:
// "Publish and export" publishes it, the local exporter (Chrome and ffmpeg on this computer, the same code the Lambda runs) draws
// it, and the download is probed with ffprobe. Then the other states: changed since publishing, private, stopped and failed jobs,
// a signed-out visitor, and a phone. Run with the local stack up:  node test/export-ui.local.js
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
const state = JSON.parse(readFileSync(new URL("../../amplify.local.json", import.meta.url), "utf8")).local;
const url = state?.endpoint;
const APP = "http://localhost:3000";
const isLocal = (value) => /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(value ?? "");
if (!isLocal(url)) throw new Error("Refusing to run: the backend is not local.");
const chromePath = [process.env.CHROME_PATH, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe", "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((candidate) => candidate && existsSync(candidate));
if (!chromePath) throw new Error("Chrome was not found. Set CHROME_PATH to its executable.");
process.env.AWS_REGION ??= "us-east-1";
const admin = createServerAdmin({ baseUrl: `${url}/auth` });
const service = createClient(url, undefined, { awsCredentialsProvider: async () => ({ accessKeyId: "local", secretAccessKey: "local" }) });
const KEY = "hpk_v1.local";
const run = Date.now();
const results = [];
const users = [];
const work = mkdtempSync(join(tmpdir(), "snow-export-ui-"));
function check(name, pass, detail = "") {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}
const must = (result, what) => {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  return result.data;
};
async function makeUser(label) {
  const email = `exportui-${label}-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Export ${label}`, data: { emailVerified: true } });
  if (error) throw new Error(`createUser ${label}: ${error.message}`);
  const user = { email, password, id: (data.user ?? data).id };
  users.push(user);
  return user;
}
async function signIn(page, user) {
  await page.goto(`${APP}/signin`);
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(user.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard");
}
const probe = (file) => JSON.parse(spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name,codec_type,width,height:format=duration,format_name", "-of", "json", file], { encoding: "utf8" }).stdout || "{}");
const consoleErrors = [];
const browser = await chromium.launch({ executablePath: chromePath, headless: true, args: ["--autoplay-policy=no-user-gesture-required"] });
try {
  const user = await makeUser("a");
  const stranger = await makeUser("b");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "export", github_name: `ui-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "d".repeat(40), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const tour = must(await service.from("tours").insert({ owner_id: user.id, repository_id: repo.id, title: "Export window tour" }).select("id,slug").single(), "tour");
  const card = (key, title, words) => ({ key, title, notes: "", recording: null, highlights: [], diagram_id: null, duration_ms: 2000, layers: [{ key: "layer-1", kind: "text", text: words, size: "large", style: "plain", align: "center", x: 1000, y: 4000, w: 8000 }] });
  const draft = must(await service.from("tour_drafts").insert({ tour_id: tour.id, owner_id: user.id, snapshot_id: snap.id, content: { schema: 2, scenes: [card("scene-1", "First", "First card"), card("scene-2", "Second", "Second card")] } }).select("id").single(), "draft");
  const context = await browser.newContext({ viewport: { width: 1360, height: 900 }, acceptDownloads: true });
  await context.addInitScript(() => window.localStorage.setItem("snow.studio.monitor", "edit"));
  const page = await context.newPage();
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource|favicon/.test(message.text())) consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(String(error)));
  await signIn(page, user);
  // First export: nothing is published yet --------------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}`);
  const open = page.getByTestId("studio-export");
  await open.waitFor({ timeout: 20000 });
  check("The studio top bar has an Export button next to Publish", (await open.innerText()).includes("Export") && (await page.getByRole("button", { name: "Publish", exact: true }).count()) === 1);
  await open.click();
  const dialog = page.getByTestId("export-dialog");
  await dialog.waitFor();
  await page.getByTestId("export-start").waitFor();
  check("The window says the video has to be published first and why", /not been published yet/.test(await page.getByTestId("export-why").innerText()));
  check("The main button says Publish and export", (await page.getByTestId("export-start").innerText()) === "Publish and export");
  check("The window says how it is made and what it costs the creator in time", /1280 by 720/.test(await dialog.innerText()) && /took about 40 seconds/.test(await dialog.innerText()));
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  check("Escape closes the window and nothing was published", must(await service.from("tour_versions").select("id").eq("tour_id", tour.id), "versions").length === 0);
  await page.goto(`${APP}/tours/${tour.id}?export=1`);
  await page.getByTestId("export-dialog").waitFor();
  check("An address ending in ?export=1 opens the window", true);
  await page.getByTestId("export-close").click();
  await page.getByTestId("export-dialog").waitFor({ state: "detached" });
  check("Closing it removes ?export=1 from the address", !page.url().includes("export=1"));
  await open.click();
  await page.getByTestId("export-start").click();
  await page.getByTestId("export-progress").waitFor({ timeout: 30000 }).catch(() => {});
  check("Starting shows progress, or the file is already done", (await page.getByTestId("export-progress").count()) === 1 || (await page.getByTestId("export-done").count()) === 1);
  await page.getByTestId("export-done").waitFor({ timeout: 240000 }).catch(() => {});
  const failedText = (await page.getByTestId("export-failed").count()) ? await page.getByTestId("export-failed").innerText() : "";
  check("The video is made", (await page.getByTestId("export-done").count()) === 1, failedText);
  const versions = must(await service.from("tour_versions").select("version").eq("tour_id", tour.id), "versions");
  const tourRow = must(await service.from("tours").select("visibility").eq("id", tour.id).single(), "tour row");
  check("It published version 1 as a link that anyone with it can open", versions.length === 1 && tourRow.visibility === "unlisted", `${versions.length} versions, ${tourRow.visibility}`);
  const doneText = (await page.getByTestId("export-done").innerText().catch(() => "")) ?? "";
  check("The finished window gives the length, size and format", /0:0\d long, .* (KB|MB), 1280 by 720, MP4/.test(doneText), doneText.replace(/\n/g, " "));
  check("Close is still there and the window can be closed by keyboard", (await page.getByTestId("export-close").count()) === 1);
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 30000 }), page.getByTestId("export-download").click()]);
  const file = join(work, "video.mp4");
  await download.saveAs(file);
  const info = probe(file);
  const video = (info.streams ?? []).find((stream) => stream.codec_type === "video");
  const length = Number(info.format?.duration ?? 0);
  check("The download is named after the video, as an MP4", /^export-window-tour.*\.mp4$/i.test(download.suggestedFilename()), download.suggestedFilename());
  check("It is H.264 at 1280 by 720", video?.codec_name === "h264" && video?.width === 1280 && video?.height === 720, `${video?.codec_name} ${video?.width}x${video?.height}`);
  check("It is one video as long as its two cards plus the holds", length > 3.5 && length < 9, `${length.toFixed(2)} s`);
  check("It is not empty", statSync(file).size > 5000, `${statSync(file).size} bytes`);
  // Reopening remembers the finished job -----------------------------------------------------------------------------------------
  await page.reload();
  await page.getByTestId("studio-export").click();
  await page.getByTestId("export-done").waitFor({ timeout: 20000 });
  check("Reloading and opening the window again still offers the finished file", (await page.getByTestId("export-download").count()) === 1);
  // Export again with nothing changed: no publishing -------------------------------------------------------------------------------
  await page.getByTestId("export-again").click();
  await page.getByTestId("export-start").waitFor();
  check("With nothing changed it exports the same version without publishing again", (await page.getByTestId("export-start").innerText()) === "Export MP4" && (await page.getByTestId("export-why").count()) === 0);
  // A change after publishing -----------------------------------------------------------------------------------------------------
  await page.keyboard.press("Escape");
  const current = must(await service.from("tour_drafts").select("content").eq("id", draft.id).single(), "draft").content;
  must(await service.from("tour_drafts").update({ content: { ...current, scenes: [{ ...current.scenes[0], title: "First, renamed" }, current.scenes[1]] } }).eq("id", draft.id).select("id").single(), "edit draft");
  await page.reload();
  await page.getByTestId("studio-export").click();
  await page.getByTestId("export-start").waitFor();
  check("After a change the window says the changes are published first as version 2", /not in the newest published version/.test(await page.getByTestId("export-why").innerText()) && /version 2/.test(await page.getByTestId("export-dialog").innerText()));
  await page.keyboard.press("Escape");
  // A private tour --------------------------------------------------------------------------------------------------------------------
  must(await service.from("tours").update({ visibility: "private" }).eq("id", tour.id).select("id").single(), "private");
  await page.reload();
  await page.getByTestId("studio-export").click();
  await page.getByTestId("export-start").waitFor();
  check("A private tour is told it will be shared by link for now", /private/.test(await page.getByTestId("export-why").innerText()));
  await page.keyboard.press("Escape");
  // Stopped and failed jobs (rows made directly: the exporter is not run) --------------------------------------------------------
  const seed = async (status, extra) => must(await service.from("jobs").insert({ owner_id: user.id, type: "export_video", status, input: { tour_id: tour.id, slug: tour.slug, version: 1 }, ...extra }).select("id").single(), "job");
  const failed = await seed("failed", { error: "The page for this video did not load.", message: "Failed", finished_at: new Date().toISOString() });
  await page.evaluate(([key, id]) => window.localStorage.setItem(key, id), [`snow.export.${tour.id}`, failed.id]);
  await page.reload();
  await page.getByTestId("studio-export").click();
  await page.getByTestId("export-failed").waitFor();
  check("A failed export shows the reason and offers Try again", /did not load/.test(await page.getByTestId("export-failed").innerText()) && (await page.getByTestId("export-retry").count()) === 1);
  await page.getByTestId("export-retry").click();
  await page.getByTestId("export-start").waitFor();
  check("Try again goes back to the start of the window", (await page.getByTestId("export-failed").count()) === 0);
  await page.keyboard.press("Escape");
  const running = await seed("running", { progress: 40, message: "Drawing the video", started_at: new Date().toISOString() });
  await page.evaluate(([key, id]) => window.localStorage.setItem(key, id), [`snow.export.${tour.id}`, running.id]);
  await page.reload();
  await page.getByTestId("studio-export").click();
  await page.getByTestId("export-progress").waitFor();
  check("A running export shows the bar with its percent", (await page.getByRole("progressbar").getAttribute("aria-valuenow")) === "40" && /40% done/.test(await page.getByTestId("export-progress").innerText()));
  await page.getByTestId("export-stop").click();
  await page.getByText("You stopped this export").waitFor({ timeout: 15000 });
  check("Stop ends it and says nothing was saved", must(await service.from("jobs").select("status").eq("id", running.id).single(), "job").status === "cancelled");
  await page.keyboard.press("Escape");
  // Another account cannot export this tour ---------------------------------------------------------------------------------------
  const tokenFor = async (who) => {
    const client = createClient(url, KEY);
    const signedIn = await client.auth.signIn.email({ email: who.email, password: who.password });
    if (signedIn.error) throw new Error(`signIn: ${signedIn.error.message}`);
    return (await client.auth.getSession()).data.session.access_token;
  };
  const exportAs = async (token) => {
    const response = await fetch(`${APP}/api/jobs`, { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ type: "export_video", tourId: tour.id }) });
    return response.status;
  };
  const strangerStatus = await exportAs(await tokenFor(stranger));
  check("Someone else's account cannot start an export of this tour", [403, 404].includes(strangerStatus), `status ${strangerStatus}`);
  check("A request with no sign-in is refused", (await exportAs(null)) === 401);
  const badBody = await fetch(`${APP}/api/jobs`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await tokenFor(user)}` }, body: JSON.stringify({ type: "export_video", tourId: "not-an-id" }) });
  check("A tour id that is not an id is refused", badBody.status === 400, `status ${badBody.status}`);
  // Phone ----------------------------------------------------------------------------------------------------------------------------------
  must(await service.from("tours").update({ visibility: "unlisted" }).eq("id", tour.id).select("id").single(), "unlisted");
  const phone = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  const phonePage = await phone.newPage();
  await signIn(phonePage, user);
  await phonePage.goto(`${APP}/tours/${tour.id}`);
  const phoneButton = phonePage.getByTestId("studio-export");
  await phoneButton.waitFor({ timeout: 20000 });
  const box = await phoneButton.boundingBox();
  check("On a 360 pixel phone the Export button is on screen and at least 44 pixels tall", Boolean(box) && box.x >= 0 && box.x + box.width <= 360 && box.height >= 44, JSON.stringify(box));
  await phoneButton.click();
  await phonePage.getByTestId("export-dialog").waitFor();
  const dialogBox = await phonePage.getByTestId("export-dialog").boundingBox();
  const overflow = await phonePage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  check("The window fits the phone without sideways scrolling", Boolean(dialogBox) && dialogBox.x >= 0 && dialogBox.x + dialogBox.width <= 361 && !overflow, JSON.stringify(dialogBox));
  await phonePage.keyboard.press("Escape");
  await phone.close();
  // A signed-out visitor -----------------------------------------------------------------------------------------------------------------
  const visitor = await browser.newContext();
  const visitorPage = await visitor.newPage();
  const answer = await visitorPage.goto(`${APP}/tours/${tour.id}`);
  await visitorPage.waitForURL(/signin/, { timeout: 15000 }).catch(() => {});
  check("Signed out, the studio sends you to sign in and shows no export", /signin/.test(visitorPage.url()) && (await visitorPage.getByTestId("studio-export").count()) === 0, String(answer?.status()));
  await visitor.close();
  check("No script errors in the browser", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "));
} catch (error) {
  console.error(error);
  check("The test ran to the end", false, String(error.message ?? error));
} finally {
  await browser.close();
  for (const user of users) await admin.deleteUser?.({ userId: user.id }).catch(() => {});
}
const failed = results.filter((result) => !result.pass);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed.`);
process.exit(failed.length ? 1 : 0);
