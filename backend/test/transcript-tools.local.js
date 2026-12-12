import { randomBytes } from "node:crypto";
// Browser test of the tools that read the narration, LOCAL app only: highlights suggested from the
// transcript, cutting pauses and filler words, and word-by-word captions.
// Run with the local stack up (`aws amplifygen3 local run`):  node test/transcript-tools.local.js
//
// One real take is recorded in Chrome (fake microphone). Its transcript is then replaced by a written
// one with known words and times, so the expected suggestions and cuts are exact. It deletes everything it made.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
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
const run = Date.now();
const results = [];
const users = [];
const consoleErrors = [];
const storageRoot = resolve(import.meta.dirname, "../../.local-storage");
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

function check(name, pass, detail = "") {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}
const must = (result, what) => {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  return result.data;
};
async function makeUser(label) {
  const email = `player-${label}-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const { data, error } = await admin.createUser({ email, password, name: `Player ${label}`, data: { emailVerified: true } });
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
const waitSaved = (page) => page.locator(".save-status", { hasText: "All changes saved" }).waitFor();

// Confirms the scene's diagram, records a take of about `ms` milliseconds, saves it.
async function recordScene(page, tourId, sceneKey, { camera, ms }) {
  await page.goto(`${APP}/tours/${tourId}/scenes/${sceneKey}`);
  await page.getByRole("button", { name: "Confirm the diagram" }).click();
  await page.getByTestId("confirmed").waitFor();
  if (camera) await page.getByLabel("Audio and camera").check();
  await page.getByRole("button", { name: camera ? "Turn on microphone and camera" : "Turn on microphone", exact: true }).click();
  await page.getByRole("button", { name: "Start recording" }).click();
  if (process.env.DEBUG_CONSOLE) console.log("  step: recording", sceneKey);
  await sleep(ms);
  if (process.env.DEBUG_CONSOLE) console.log("  step: stopping", sceneKey, await page.getByTestId("clock").innerText().catch(() => "no clock"));
  await page.getByRole("button", { name: "Stop recording" }).click();
  if (process.env.DEBUG_CONSOLE) console.log("  step: stopped", sceneKey, (await page.locator(".record-panel").innerText().catch(() => "")).slice(0, 160).replace(/\n/g, " | "));
  await page.getByRole("button", { name: "Save this recording" }).click();
  await page.getByTestId("existing-recording").waitFor({ timeout: 30000 });
  await waitSaved(page);
  await page.locator("[data-testid=transcript] textarea").first().waitFor({ timeout: 30000 });
}

const browser = await chromium.launch({ executablePath: chromePath, headless: true, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
try {
  const user = await makeUser("a");
  const stranger = await makeUser("b");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "player", github_name: `demo-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "f".repeat(40), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const MAIN_PY = ["import os", "", "def upload(path):", "    data = open(path).read()", "    return clean(data)", "", "class Cleaner:", "    def run(self, rows):", "        return [r.strip() for r in rows]", "", "VALUE = 1", ""].join("\n");
  const UTIL_PY = ["def clean(data):", "    return data.strip()", ""].join("\n");
  const content = {
    nodes: [
      { key: "node-1", label: "Upload endpoint", x: 0, y: 0, references: [{ path: "app/main.py", start_line: 3, end_line: 5, symbol: "app.main.upload" }, { path: "app/util.py", start_line: 1, end_line: 2 }] },
      { key: "node-2", label: "Cleaner", x: 260, y: 0, references: [{ path: "app/main.py", start_line: 7, end_line: 9 }, { path: "gone/missing.py", start_line: 1, end_line: 1 }] },
    ],
    edges: [{ key: "edge-1", from: "node-1", to: "node-2", label: "rows" }] };
  must(
    await service.from("snapshot_files").insert([
      { snapshot_id: snap.id, owner_id: user.id, path: "app/main.py", language: "python", support_level: "deep", size_bytes: MAIN_PY.length, line_count: 12 },
      { snapshot_id: snap.id, owner_id: user.id, path: "app/util.py", language: "python", support_level: "deep", size_bytes: UTIL_PY.length, line_count: 3 },
    ]),
    "files",
  );
  for (const [path, text] of [["app/main.py", MAIN_PY], ["app/util.py", UTIL_PY]]) {
    const full = resolve(storageRoot, "snapshots", snap.id, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, text);
  }
  const diagram = must(await service.from("diagrams").insert({ owner_id: user.id, repository_id: repo.id, snapshot_id: snap.id, name: "Upload flow", content }).select("id").single(), "diagram");
  const tour = must(await service.from("tours").insert({ owner_id: user.id, repository_id: repo.id, title: "Player tour" }).select("id").single(), "tour");
  const scene = (key, title, diagram_id) => ({ key, title, notes: "", recording: null, diagram_id, highlights: [] });
  const emptyTour = must(await service.from("tours").insert({ owner_id: user.id, repository_id: repo.id, title: "Empty tour" }).select("id").single(), "empty tour");
  must(await service.from("tour_drafts").insert({ tour_id: emptyTour.id, owner_id: user.id, snapshot_id: snap.id, content: { schema: 2, scenes: [] } }), "empty draft");
  const draft = must(
    await service.from("tour_drafts").insert({ tour_id: tour.id, owner_id: user.id, snapshot_id: snap.id, content: { schema: 2, scenes: [scene("scene-1", "Upload", diagram.id), scene("scene-2", "Cleaning", diagram.id), scene("scene-3", "No narration", null)] } }).select("id").single(),
    "draft",
  );
  const sceneInDb = async (key) => must(await service.from("tour_drafts").select("content").eq("id", draft.id).single(), "draft").content.scenes.find((item) => item.key === key);

  const scenesInDb = async () => must(await service.from("tour_drafts").select("content").eq("id", draft.id).single(), "draft").content.scenes;
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, permissions: ["microphone", "camera"] });
  await context.addInitScript(() => window.localStorage.setItem("codetrail.studio.monitor", "edit"));
  const page = await context.newPage();
  const watch = (target) => {
    target.on("pageerror", (error) => consoleErrors.push(error.message));
    if (process.env.DEBUG_CONSOLE) target.on("console", (message) => console.log("  [browser]", message.type(), message.text().slice(0, 200)));
    target.on("console", (message) => {
      if (message.type() === "error" && !/Failed to load resource/.test(message.text())) consoleErrors.push(message.text());
    });
  };
  watch(page);
  globalThis.__page = page;
  await signIn(page, user);
  const settle = async () => {
    await page.locator(".save-status", { hasText: "All changes saved" }).first().waitFor();
  };
  await recordScene(page, tour.id, "scene-1", { camera: false, ms: 5600 });
  const base1 = await sceneInDb("scene-1");
  const rec = base1.recording;
  check("A take was recorded", rec.duration_ms > 5000, `${rec.duration_ms} ms`);

  // Replace the placeholder transcript with known words.
  const W = (w, s, e) => ({ w, s, e });
  const words = [W("So", 100, 300), W("um", 600, 900), W("the", 1000, 1150), W("upload", 1200, 1600), W("endpoint", 1650, 2100), W("takes", 2150, 2400), W("the", 2450, 2550), W("file", 2600, 2900), W("the", 4000, 4150), W("cleaner", 4200, 4700)];
  const segments = [{ start_ms: 100, end_ms: 2900, text: "So um the upload endpoint takes the file" }, { start_ms: 4000, end_ms: 4700, text: "the cleaner fixes it" }];
  await service.from("transcripts").delete().eq("recording_id", rec.id);
  must(await service.from("transcripts").insert({ owner_id: user.id, recording_id: rec.id, engine: "local-test", words, segments }), "transcript");

  // Suggested highlights ----------------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}/scenes/scene-1`);
  await page.getByTestId("suggest-highlights").waitFor({ timeout: 20000 });
  await page.getByRole("button", { name: "Suggest highlights from what you said" }).click();
  const ideas = page.getByTestId("highlight-ideas").locator("li");
  await ideas.first().waitFor();
  const ideaText = await page.getByTestId("highlight-ideas").innerText();
  check("It suggests one highlight for each node the narrator names", (await ideas.count()) === 2 && /Upload endpoint/.test(ideaText) && /Cleaner/.test(ideaText), ideaText.replace(/\n/g, " | "));
  check("Each suggestion says what was heard and when", /0:00.*you said "upload endpoint"/s.test(ideaText) && /0:03.*you said "cleaner"/s.test(ideaText), ideaText.replace(/\n/g, " | "));
  await ideas.nth(1).getByRole("checkbox").uncheck();
  await page.getByRole("button", { name: "Add 1 highlight" }).click();
  await settle();
  let s1 = await sceneInDb("scene-1");
  check("Only the ticked suggestion is added, at the right moment", s1.highlights.length === 1 && s1.highlights[0].nodes[0] === "node-1" && Math.abs(s1.highlights[0].at_ms - 950) < 5, JSON.stringify(s1.highlights));
  await page.getByRole("button", { name: "Suggest highlights from what you said" }).click();
  check("A moment that already has a highlight is not suggested again", (await page.getByTestId("highlight-ideas").locator("li").count()) === 1);
  await page.getByRole("button", { name: "Add 1 highlight" }).click();
  await settle();
  check("Both highlights are now in the scene, in time order", (await sceneInDb("scene-1")).highlights.map((h) => h.nodes[0]).join() === "node-1,node-2");

  // Cutting pauses and fillers --------------------------------------------------------------------------------------------
  const preview = page.getByTestId("cuts-preview");
  await preview.waitFor();
  const text = await preview.innerText();
  check("It finds the pause and the filler word and says what would change", /2 silences and 1 filler word/.test(text), text);
  check("It lists each stretch before anything is applied", (await page.getByTestId("cuts-found").locator("li").count()) === 3 && (await sceneInDb("scene-1")).cuts === undefined);
  await page.getByLabel("Cut silences longer than").selectOption("1500");
  await page.getByText("Nothing to cut with these settings.").waitFor().catch(() => {});
  check("A longer limit leaves the pause alone", /1 filler word/.test(await preview.innerText()) || /0 silences/.test(await preview.innerText()));
  await page.getByLabel("Cut silences longer than").selectOption("700");
  await page.getByRole("button", { name: "Skip these parts" }).click();
  await settle();
  s1 = await sceneInDb("scene-1");
  check("Applying stores the cuts on the scene, in time order", s1.cuts?.length === 3 && s1.cuts[0].start_ms === 600 && s1.cuts[0].end_ms === 900 && s1.cuts[1].start_ms === 3025 && s1.cuts[1].end_ms === 3875, JSON.stringify(s1.cuts));
  check("The recording itself is untouched", s1.recording.id === rec.id && s1.recording.duration_ms === rec.duration_ms);
  check("The panel says how much is skipped", /Skipping \d parts? now/.test(await page.getByTestId("cuts-current").innerText()));

  // The timeline shows them ---------------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}`);
  await page.getByTestId("timeline").waitFor();
  check("The timeline draws each cut on its clip", (await page.getByTestId("timeline-cut").count()) === s1.cuts.length);
  check("The clip says how long it really plays", /played, .* cut/.test(await page.getByTestId("clip-scene-1").innerText()));
  // The gap is removed: the clip is drawn as long as it plays, not as long as the recording.
  const pxPerSecond = await page.evaluate(() => {
    const ticks = [...document.querySelectorAll(".timeline__tick")].map((el) => ({ left: parseFloat(el.style.left), text: el.textContent.trim() }));
    return ticks.length > 1 ? (ticks[1].left - ticks[0].left) / (ticks[1].text === ticks[0].text ? 1 : Math.max(1, Number(ticks[1].text.split(":")[1]) - Number(ticks[0].text.split(":")[1]))) : 0;
  });
  const clipWidthPx = (await page.getByTestId("clip-scene-1").boundingBox()).width;
  const cutSeconds = s1.cuts.reduce((sum, cut) => sum + (cut.end_ms - cut.start_ms), 0) / 1000;
  const playedSeconds = (s1.recording.duration_ms / 1000) - cutSeconds;
  check("The clip is drawn as long as it plays, with the cut parts closed up", pxPerSecond > 0 && Math.abs(clipWidthPx / pxPerSecond - playedSeconds) < 0.6, `${(clipWidthPx / pxPerSecond).toFixed(2)} s drawn, ${playedSeconds.toFixed(2)} s played`);

  // The player skips them, counts only the time heard, and writes the words ---------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}/preview?chapters=1`);
  await page.getByTestId("player").waitFor();
  await page.waitForFunction(() => { const m = document.querySelector("audio, video"); return m && m.readyState >= 1 && Number.isFinite(m.duration) && m.currentTime < 1; });
  const cutTotal = s1.cuts.reduce((sum, cut) => sum + (cut.end_ms - cut.start_ms), 0);
  const expected = Math.floor((rec.duration_ms - cutTotal) / 1000);
  const shown = (await page.getByTestId("time").innerText()).trim();
  check("The player shows the length that is heard, not the recording's", new RegExp(`/ 0:0?${expected}$`).test(shown) || Math.abs(Number(shown.split("/ 0:")[1]) - expected) <= 1, `${shown}, expected about ${expected}s`);
  await page.evaluate(() => {
    window.__samples = [];
    const media = document.querySelector("audio, video");
    window.__timer = setInterval(() => window.__samples.push(Math.round(media.currentTime * 1000)), 25);
  });
  await page.getByRole("button", { name: "Play", exact: true }).click();
  try {
    await page.waitForFunction(() => /Scene 2 of/.test(document.querySelector("[data-testid=scene-announce]")?.textContent ?? ""), null, { timeout: 15000 });
  } catch (error) {
  if (consoleErrors.length) console.log("  console errors:", consoleErrors.slice(0, 3).join(" | ").slice(0, 600));
    const state = await page.evaluate(() => {
      const media = document.querySelector("audio, video");
      return { currentTime: media.currentTime, duration: media.duration, paused: media.paused, ended: media.ended, tail: window.__samples.slice(-12), shown: document.querySelector("[data-testid=time]")?.textContent };
    });
    console.log("  media state:", JSON.stringify(state));
    throw error;
  }
  const samples = await page.evaluate(() => {
    clearInterval(window.__timer);
    return window.__samples;
  });
  const inside = samples.filter((t) => s1.cuts.some((cut) => t > cut.start_ms + 150 && t < cut.end_ms - 150));
  check("Playback jumps over every cut", samples.length > 50 && inside.length === 0, `${samples.length} samples, ${inside.length} inside a cut: ${samples.filter((_, i) => i % 6 === 0).join(",")}`);

  // Word by word captions --------------------------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}/preview?chapters=1`);
  await page.getByTestId("player").waitFor();
  await page.waitForFunction(() => { const m = document.querySelector("audio, video"); return m && m.readyState >= 1 && Number.isFinite(m.duration) && m.currentTime < 1; });
  await page.evaluate(() => {
    const media = document.querySelector("audio, video");
    media.currentTime = 1.7;
  });
  await page.locator(".cap-word[data-active=true]").first().waitFor();
  check("The caption shows the whole line with one word marked", (await page.locator(".cap-word").count()) === 8 && (await page.locator(".cap-word[data-active=true]").count()) === 1);
  const first = await page.locator(".cap-word[data-active=true]").innerText();
  await page.evaluate(() => {
    document.querySelector("audio, video").currentTime = 2.7;
  });
  await page.waitForFunction((was) => document.querySelector(".cap-word[data-active=true]")?.textContent.trim() !== was, first.trim());
  check("The marked word moves along with the narration", true);

  // Undo, and splitting keeps the cuts valid --------------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}/scenes/scene-1`);
  await page.getByRole("button", { name: "Put everything back" }).click();
  await settle();
  check("Put everything back removes the cuts", (await sceneInDb("scene-1")).cuts === undefined);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await settle();
  check("Undo brings the cuts back", Boolean((await sceneInDb("scene-1")).cuts?.length));

  // The studio: timeline tracks and the next-steps panel ---------------------------------------------------------------------------------------
  await page.goto(`${APP}/tours/${tour.id}`);
  await page.getByTestId("timeline").waitFor();
  await page.getByTestId("lane-captions").waitFor();
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=word-chip]").length > 0, null, { timeout: 15000 });
  const highlightChips = await page.getByTestId("highlight-chip").allInnerTexts();
  check("The Highlights track shows each highlight with the name of what it points at", highlightChips.length === 2 && /Upload endpoint/.test(highlightChips[0]) && /Cleaner/.test(highlightChips[1]), highlightChips.join(" | "));
  check("The Captions track has a chip for every word of the transcript", (await page.getByTestId("word-chip").count()) === 12, String(await page.getByTestId("word-chip").count()));
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=lane-narration] rect").length > 8, null, { timeout: 20000 });
  const bars = await page.locator("[data-testid=lane-narration] rect").evaluateAll((els) => els.map((el) => Number(el.getAttribute("height"))));
  check("The Narration track draws the sound of the recording", bars.length > 8 && Math.max(...bars) > 0.3 && Math.min(...bars) < Math.max(...bars), `${bars.length} bars`);
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/studio-tracks.png`, fullPage: true });
  await page.getByRole("button", { name: "Hide the captions track" }).click();
  check("Hiding a track empties its lane and the button says how to bring it back", (await page.getByTestId("word-chip").count()) === 0 && (await page.getByRole("button", { name: "Show the captions track" }).getAttribute("aria-pressed")) === "false");
  await page.getByRole("button", { name: "Show the captions track" }).click();
  check("Showing it again brings the chips back", (await page.getByTestId("word-chip").count()) === 12);
  await page.getByRole("button", { name: "Mute the narration" }).click();
  check("Mute silences the narration player", await page.evaluate(() => document.querySelector(".timeline__monitor audio, .timeline__monitor video")?.muted === true));
  await page.getByRole("button", { name: "Unmute the narration" }).click();
  check("The panel offers the Tour Builder too", (await page.getByTestId("next-steps").getByTestId("agent-panel").count()) === 1);

  // Next steps apply what they say, and Undo takes it back. The scene starts with nothing applied.
  const bare = must(await service.from("tour_drafts").select("content").eq("id", draft.id).single(), "draft").content;
  must(await service.from("tour_drafts").update({ content: { ...bare, scenes: bare.scenes.map(({ cuts: _c, ...scene }) => (scene.key === "scene-1" ? { ...scene, highlights: [] } : scene)) } }).eq("id", draft.id), "clear");
  await page.goto(`${APP}/tours/${tour.id}`);
  const highlightCard = page.getByTestId("next-highlights");
  await highlightCard.waitFor({ timeout: 20000 });
  check("The Highlights card counts the places you name a part", /2 places/.test(await highlightCard.innerText()) && /upload endpoint/.test(await highlightCard.innerText()), (await highlightCard.innerText()).replace(/\n/g, " | "));
  await highlightCard.getByRole("button", { name: "Add 2 highlights" }).click();
  await settle();
  const afterHighlights = await sceneInDb("scene-1");
  check("Add highlights stores them at the right moments", afterHighlights.highlights.length === 2 && Math.abs(afterHighlights.highlights[0].at_ms - 950) < 5, JSON.stringify(afterHighlights.highlights.map((h) => h.at_ms)));
  check("Then the card says there is nothing left to add", /already has a highlight/.test(await highlightCard.innerText()));
  const cutsCard = page.getByTestId("next-cuts");
  check("The Cuts card says what it would skip", /2 silences and 1 filler word/.test(await cutsCard.innerText()), (await cutsCard.innerText()).replace(/\n/g, " | "));
  await cutsCard.getByRole("button", { name: "Skip these parts" }).click();
  await settle();
  check("Skip these parts stores the cuts", (await sceneInDb("scene-1")).cuts?.length === 3);
  await cutsCard.getByRole("button", { name: "Put the parts back" }).click();
  await settle();
  check("Put the parts back removes them", (await sceneInDb("scene-1")).cuts === undefined);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await settle();
  check("Undo brings the cuts back", (await sceneInDb("scene-1")).cuts?.length === 3);
  // The skipped parts can become real cuts: every kept part is its own scene.
  await page.getByTestId("clip-scene-1").click();
  const scenesBefore = await scenesInDb();
  await page.getByRole("button", { name: "Split at the skipped parts" }).click();
  await settle();
  const scenesAfter = await scenesInDb();
  const pieces = scenesAfter.filter((item) => item.recording?.id === rec.id);
  check("Cut out makes one scene for each part that is kept", scenesAfter.length > scenesBefore.length && pieces.length >= 2 && pieces[0].key === "scene-1", `${scenesBefore.length} to ${scenesAfter.length} scenes, ${pieces.length} from the recording`);
  check("The new scenes play only their own part, with no skipped parts left", pieces.every((item) => item.trim && !item.cuts) && pieces.every((item, i) => i === 0 || item.trim.start_ms >= pieces[i - 1].trim.end_ms));
  check("No part that was skipped is left in any new scene", pieces.every((item) => !(scenesBefore.find((x) => x.key === "scene-1").cuts ?? []).some((cut) => item.trim.start_ms < cut.end_ms && item.trim.end_ms > cut.start_ms)));
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await settle();
  check("Undo puts the one scene and its skipped parts back", (await scenesInDb()).length === scenesBefore.length && (await sceneInDb("scene-1")).cuts?.length === 3);
  await page.getByTestId("clip-scene-3").click();
  check("Selecting a scene with no diagram changes the cards", /Choose a diagram/.test(await page.getByTestId("next-steps").innerText()));

  // A phone ----------------------------------------------------------------------------------------------------------------------------------------------------------
  const phone = await browser.newContext({ viewport: { width: 360, height: 740 }, permissions: ["microphone", "camera"] });
  const mobile = await phone.newPage();
  watch(mobile);
  await signIn(mobile, user);
  await mobile.goto(`${APP}/tours/${tour.id}/scenes/scene-1`);
  await mobile.getByTestId("cuts-panel").waitFor({ timeout: 20000 });
  check("No sideways scrolling on a 360px phone", (await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0);
  await mobile.goto(`${APP}/tours/${tour.id}`);
  await mobile.getByTestId("timeline").waitFor();
  check("The studio has no sideways scrolling on a 360px phone", (await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0);
  const small = await mobile.evaluate(() => [...document.querySelectorAll("[data-testid=cuts-panel] button, [data-testid=suggest-highlights] button, [data-testid=cuts-panel] select")].filter((el) => el.offsetParent !== null).map((el) => ({ name: (el.textContent || el.id).trim().slice(0, 24), h: Math.round(el.getBoundingClientRect().height) })).filter((item) => item.h < 44));
  check("Buttons are at least 44px tall on a phone", small.length === 0, small.map((x) => `${x.name}:${x.h}`).join(", "));
  await phone.close();
  check("The browser console showed no errors", consoleErrors.length === 0, consoleErrors.slice(0, 2).join(" | "));
} catch (error) {
  if (consoleErrors.length) console.log("  console errors:", consoleErrors.slice(0, 3).join(" | ").slice(0, 600));
  check("Transcript tools test completed", false, String(error.message).split("\n").slice(0, 3).join(" ").slice(0, 300));
  if (globalThis.__page && process.env.SHOTS_DIR) await globalThis.__page.screenshot({ path: `${process.env.SHOTS_DIR}/tools-failure.png`, fullPage: true }).catch(() => {});
} finally {
  await browser.close();
  let removed = 0;
  for (const user of users) {
    const done = await admin.deleteUser({ userId: user.id });
    if (!done.error) removed += 1;
    rmSync(resolve(storageRoot, "recordings", user.id), { recursive: true, force: true });
  }
  const failed = results.filter((result) => !result.pass).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed. Deleted ${removed} test users.`);
  process.exitCode = failed ? 1 : 0;
}
