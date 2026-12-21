import { randomBytes } from "node:crypto";
// Browser and API test of repository pictures in a video plan, LOCAL app only. No AI model is called: a finished plan that
// uses a picture from the repository (a logo) is put into the database the way the worker would leave it. The test then
// reads the plan (the picture is drawn in the preview), accepts it (the picture is copied into the tour), and checks what
// another account and a bad path can and cannot do.
// Run with the local stack up:  node test/pictures.local.js
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { chromium } from "playwright-core";
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
const state = JSON.parse(readFileSync(new URL("../../amplify.local.json", import.meta.url), "utf8")).local;
const url = state?.endpoint;
const APP = "http://localhost:3000";
const STORAGE = new URL("../../.local-storage/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const KEY = "hpk_v1.local";
const isLocal = (value) => /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(value ?? "");
if (!isLocal(url)) throw new Error("Refusing to run: the backend is not local.");
const chromePath = [process.env.CHROME_PATH, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe", "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((candidate) => candidate && existsSync(candidate));
if (!chromePath) throw new Error("Chrome was not found. Set CHROME_PATH to its executable.");
process.env.AWS_REGION ??= "us-east-1";
const admin = createServerAdmin({ baseUrl: `${url}/auth` });
const service = createClient(url, undefined, { awsCredentialsProvider: async () => ({ accessKeyId: "local", secretAccessKey: "local" }) });
const run = Date.now();
const results = [];
const users = [];
const consoleErrors = [];
const cleanup = [];
function check(name, pass, detail = "") {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}
const must = (result, what) => {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  return result.data;
};
async function makeUser(label) {
  const email = `pictures-${label}-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Pictures ${label}`, data: { emailVerified: true } });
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
// A tiny but real PNG: the signature, then a 1 by 1 image. The checks read the first bytes, so the signature is what counts.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const DISGUISED = Buffer.concat([Buffer.from("this is text, not a picture")]);
const storyboard = (path) => ({
  kind: "storyboard",
  title: "A tour with the project's logo",
  scenes: [
    { layout: "title", seconds: 3, lines: ["Ghostlight Isles", "A pirate strategy game"] },
    { layout: "picture", seconds: 5, lines: ["This is the logo players see first"], narration: "This is the logo players see first.", picture: { path } },
    { layout: "statement", seconds: 4, lines: ["Ships sail between islands"] },
    { layout: "end", seconds: 3, lines: ["Ghostlight Isles"] },
  ],
});
const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  const user = await makeUser("a");
  const stranger = await makeUser("b");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "pics", github_name: `demo-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "7".repeat(40), status: "ready", file_count: 3, completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  must(
    await service.from("snapshot_files").insert([
      { snapshot_id: snap.id, owner_id: user.id, path: "assets/logo.png", language: "image", support_level: "file", size_bytes: PNG.length, line_count: 0 },
      { snapshot_id: snap.id, owner_id: user.id, path: "assets/fake.png", language: "image", support_level: "file", size_bytes: DISGUISED.length, line_count: 0 },
      { snapshot_id: snap.id, owner_id: user.id, path: "app/main.py", language: "python", support_level: "deep", size_bytes: 100, line_count: 12 },
    ]),
    "files",
  );
  for (const [path, bytes] of [["assets/logo.png", PNG], ["assets/fake.png", DISGUISED]]) {
    const full = join(STORAGE, "snapshots", snap.id, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, bytes);
  }
  cleanup.push(join(STORAGE, "snapshots", snap.id));
  async function seedRun(proposal) {
    const job = must(await service.from("jobs").insert({ owner_id: user.id, type: "run_agent", status: "succeeded", input: { agent: "tour_builder", mode: "storyboard" }, finished_at: new Date().toISOString() }).select("id").single(), "job");
    const agentRun = must(await service.from("agent_runs").insert({ owner_id: user.id, job_id: job.id, agent: "tour_builder", repository_id: repo.id, snapshot_id: snap.id, goal: "A demo with the logo", model: "us.amazon.nova-pro-v1:0", limits: {}, status: "succeeded", stop_reason: "finished", step_count: 5, input_tokens: 9000, output_tokens: 1500, cost_estimate: 0.012, summary: "Done.", finished_at: new Date().toISOString() }).select("id").single(), "run");
    must(await service.from("agent_suggestions").insert({ run_id: agentRun.id, owner_id: user.id, target: "scene", title: proposal.title, proposal }).select("id").single(), "suggestion");
    return job;
  }
  const withLogo = await seedRun(storyboard("assets/logo.png"));
  const withMissing = await seedRun(storyboard("assets/does-not-exist.png"));
  const context = await browser.newContext({ viewport: { width: 1280, height: 1200 } });
  await context.addInitScript(() => window.localStorage.setItem("snow.studio.monitor", "edit"));
  const page = await context.newPage();
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
  });
  await signIn(page, user);

  // Reading the plan: the picture is drawn in the preview -------------------------------------------------------------------------
  await page.goto(`${APP}/agent-runs/${withLogo.id}`);
  const plan = page.getByTestId("suggestion").first();
  await plan.waitFor();
  const pictureScene = plan.locator('[data-testid=storyboard-scene][data-layout=picture]');
  check("The plan shows a Picture scene", (await pictureScene.count()) === 1 && /Picture/.test(await pictureScene.innerText()));
  await pictureScene.locator("img").waitFor({ timeout: 15000 });
  check("The repository picture is drawn in the scene's preview", await pictureScene.locator("img").evaluate((img) => img.complete && img.naturalWidth === 1));
  check("The caption sits with it", /logo players see first/.test(await pictureScene.innerText()));

  // Accepting copies the picture into the tour ------------------------------------------------------------------------------------
  await plan.getByRole("button", { name: "Make this a tour" }).click();
  await plan.getByTestId("decision").waitFor({ timeout: 30000 });
  const tourLink = await plan.getByRole("link", { name: "Open the tour" }).getAttribute("href");
  const tourId = tourLink.split("/").pop();
  const draft = must(await service.from("tour_drafts").select("content").eq("tour_id", tourId).single(), "draft").content;
  const layer = draft.scenes[1].layers.find((item) => item.kind === "image");
  check("The tour's picture scene has an image layer", Boolean(layer) && /^[0-9a-f-]{36}$/.test(layer.asset), JSON.stringify(layer));
  check("The image layer is centred and has a description", layer.x * 2 + layer.w === 10000 && layer.w >= 5000 && /logo\.png/.test(layer.alt));
  const row = must(await service.from("recordings").select("kind,mime,status,size_bytes,duration_ms,owner_id,tour_id").eq("id", layer.asset).single(), "recording");
  check("The copy is a ready picture owned by the creator, in that tour", row.kind === "image" && row.mime === "image/png" && row.status === "ready" && row.size_bytes === PNG.length && row.duration_ms === 0 && row.owner_id === user.id && row.tour_id === tourId);
  const stored = readFileSync(join(STORAGE, "recordings", user.id, layer.asset));
  check("The stored bytes are the repository picture", stored.equals(PNG));
  check("There was nothing to warn about", (await plan.getByTestId("storyboard-note").count()) === 0);

  // The tour plays with the picture on its scene --------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tourId}/preview?chapters=1`);
  await page.getByTestId("player").waitFor();
  await page.locator(".player__scenes button").nth(1).click();
  await page.locator("[data-testid=layers] img").waitFor({ timeout: 15000 });
  check("The player draws the copied picture", await page.locator("[data-testid=layers] img").first().evaluate((img) => img.complete && img.naturalWidth === 1));

  // A picture that is not there is left out, and the creator is told -----------------------------------------------------------
  await page.goto(`${APP}/agent-runs/${withMissing.id}`);
  const missingPlan = page.getByTestId("suggestion").first();
  await missingPlan.waitFor();
  await missingPlan.getByRole("button", { name: "Make this a tour" }).click();
  await missingPlan.getByTestId("decision").waitFor({ timeout: 30000 });
  const note = await missingPlan.getByTestId("storyboard-note").innerText();
  check("A picture that is missing is named in a note and the tour is still made", /could not be added/.test(note) && /does-not-exist\.png/.test(note));
  const missingTourId = (await missingPlan.getByRole("link", { name: "Open the tour" }).getAttribute("href")).split("/").pop();
  const missingDraft = must(await service.from("tour_drafts").select("content").eq("tour_id", missingTourId).single(), "draft").content;
  check("That scene keeps its caption and has no image layer", missingDraft.scenes[1].layers.every((item) => item.kind === "text") && missingDraft.scenes[1].layers.length >= 1);

  // The API refuses what it should ---------------------------------------------------------------------------------------------
  const tokenFor = async (who) => {
    const client = createClient(url, KEY);
    const signedIn = await client.auth.signIn.email({ email: who.email, password: who.password });
    if (signedIn.error) throw new Error(`signIn: ${signedIn.error.message}`);
    return (await client.auth.getSession()).data.session.access_token;
  };
  const ownerToken = await tokenFor(user);
  const strangerToken = await tokenFor(stranger);
  const copy = async (token, body) => {
    const answer = await fetch(`${APP}/api/recordings/from-snapshot`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    return { status: answer.status, error: (await answer.json().catch(() => ({}))).error ?? null };
  };
  const good = { tourId, sceneKey: "scene-2", snapshotId: snap.id, path: "assets/logo.png" };
  const fake = await copy(ownerToken, { ...good, path: "assets/fake.png" });
  check("A file named .png whose bytes are not a picture is refused", fake.status === 415, JSON.stringify(fake));
  const notImage = await copy(ownerToken, { ...good, path: "app/main.py" });
  check("A code file is refused", notImage.status === 404, JSON.stringify(notImage));
  const climbing = await copy(ownerToken, { ...good, path: "../../etc/passwd" });
  check("A path that climbs out is refused", climbing.status === 404, JSON.stringify(climbing));
  const badScene = await copy(ownerToken, { ...good, sceneKey: "Scene 2!" });
  check("A bad scene key is refused", badScene.status === 400, JSON.stringify(badScene));
  const noPath = await copy(ownerToken, { ...good, path: "" });
  check("A missing path is refused", noPath.status === 400, JSON.stringify(noPath));
  const signedOut = await fetch(`${APP}/api/recordings/from-snapshot`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(good) });
  check("Without a sign-in it is refused", signedOut.status === 401);
  const theirs = await copy(strangerToken, good);
  check("Another account can't copy my repository's picture or add to my tour", theirs.status === 404, JSON.stringify(theirs));
  const count = must(await service.from("recordings").select("id").eq("owner_id", stranger.id), "their recordings").length;
  check("Nothing was stored for the other account", count === 0);  check("No script errors in the browser", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "));
} catch (error) {
  console.error(error);
  check("The test ran to the end", false, String(error.message ?? error).slice(0, 200));
} finally {
  await browser.close();
  for (const user of users) {
    cleanup.push(join(STORAGE, "recordings", user.id));
    await admin.deleteUser({ userId: user.id }).catch(() => {});
  }
  for (const path of cleanup) rmSync(path, { recursive: true, force: true });
}
const failed = results.filter((item) => !item.pass);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
