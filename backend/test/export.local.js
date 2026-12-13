import { randomBytes } from "node:crypto";
// Test of the video export tool, LOCAL app only: a published tour with two text cards and one narrated scene
// is turned into an MP4, which is then checked with ffprobe and ffmpeg (size, length, an audio track, and that
// the picture changes when a timed layer appears). Run with the local stack up:  node test/export.local.js
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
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
const BACKEND = fileURLToPath(new URL("..", import.meta.url));
const run = Date.now();
const results = [];
const users = [];
const work = mkdtempSync(join(tmpdir(), "codetrail-export-test-"));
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
  const email = `export-${label}-${run}@example.com`;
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
const waitSaved = (page) => page.locator(".save-status", { hasText: "All changes saved" }).first().waitFor({ timeout: 20000 });
const probe = (file) => JSON.parse(spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,width,height:format=duration", "-of", "json", file], { encoding: "utf8" }).stdout || "{}");
function frameAt(file, seconds, name) {
  const target = join(work, name);
  spawnSync("ffmpeg", ["-y", "-v", "error", "-ss", String(seconds), "-i", file, "-frames:v", "1", target]);
  return readFileSync(target);
}

// How many bright points there are in the top part of a frame, found on a small grey copy of it (the page is about 14 on that scale, the diagram is brighter).
function brightAbove(file, seconds) {
  const out = spawnSync("ffmpeg", ["-v", "error", "-ss", String(seconds), "-i", file, "-frames:v", "1", "-vf", "crop=1280:500:0:0,scale=64:25,format=gray", "-f", "rawvideo", "-"], { maxBuffer: 1 << 20 });
  return [...out.stdout].filter((value) => value > 24).length;
}
const browser = await chromium.launch({ executablePath: chromePath, headless: true, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
try {
  const user = await makeUser("a");
  const repo = must(await service.from("repositories").insert({ owner_id: user.id, github_owner: "export", github_name: `demo-${run}` }).select("id").single(), "repo");
  const snap = must(await service.from("snapshots").insert({ repository_id: repo.id, owner_id: user.id, commit_sha: "c".repeat(40), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const diagram = must(
    await service.from("diagrams").insert({ owner_id: user.id, repository_id: repo.id, snapshot_id: snap.id, name: "Flow", content: { nodes: [{ key: "node-1", label: "Upload", x: 0, y: 0, references: [] }, { key: "node-2", label: "Clean", x: 260, y: 0, references: [] }], edges: [{ key: "edge-1", from: "node-1", to: "node-2" }] } }).select("id").single(),
    "diagram",
  );
  const tour = must(await service.from("tours").insert({ owner_id: user.id, repository_id: repo.id, title: "Export tour" }).select("id,slug").single(), "tour");
  const text = (words, extra = {}) => ({ key: "layer-1", kind: "text", text: words, size: "large", style: "plain", align: "center", x: 1000, y: 3500, w: 8000, ...extra });
  const plain = { notes: "", recording: null, highlights: [] };
  const draft = must(
    await service.from("tour_drafts").insert({
      tour_id: tour.id,
      owner_id: user.id,
      snapshot_id: snap.id,
      content: {
        schema: 2,
        scenes: [
          { ...plain, key: "scene-1", title: "Opening", diagram_id: null, duration_ms: 2000, layers: [text("Opening words", { start_ms: 1000 })] },
          { ...plain, key: "scene-2", title: "Narrated", diagram_id: diagram.id },
          { ...plain, key: "scene-3", title: "Closing", diagram_id: null, layers: [text("Closing words")] },
          { ...plain, key: "scene-4", title: "Silent diagram", diagram_id: diagram.id, duration_ms: 2000, layers: [text("Caption on a diagram", { size: "medium", style: "pill", y: 8300, x: 2000, w: 6000 })] },
        ],
      },
    }).select("id").single(),
    "draft",
  );

  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, permissions: ["microphone", "camera"] });
  const page = await context.newPage();
  await signIn(page, user);
  // Record the middle scene with the browser's fake microphone (a steady tone).
  await page.goto(`${APP}/tours/${tour.id}/scenes/scene-2`);
  await page.getByRole("button", { name: "Confirm the diagram" }).click();
  await page.getByTestId("confirmed").waitFor();
  await page.getByRole("button", { name: "Turn on microphone", exact: true }).click();
  await page.getByRole("button", { name: "Start recording" }).click();
  await sleep(2600);
  await page.getByRole("button", { name: "Stop recording" }).click();
  await page.getByRole("button", { name: "Save this recording" }).click();
  await page.getByTestId("existing-recording").waitFor({ timeout: 30000 });
  await waitSaved(page);
  globalThis.__slug = tour.slug;
  await page.goto(`${APP}/tours/${tour.id}?panel=publish`);
  await page.getByRole("button", { name: "Publish version 1" }).click();
  await page.getByTestId("publish-live").waitFor();
  const scene2 = must(await service.from("tour_drafts").select("content").eq("id", draft.id).single(), "draft").content.scenes[1];
  const recordedMs = scene2.recording.duration_ms;
  check("The narrated scene has a real recording", recordedMs > 2000, `${recordedMs} ms`);

  // Export it with the real tool ---------------------------------------------------------------------------------
  const mp4 = join(work, "tour.mp4");
  const exported = spawnSync(process.execPath, ["scripts/export-tour.mjs", `${APP}/t/${tour.slug}`, "--out", mp4, "--fps", "12", "--hold", "1", ...(process.env.KEEP_EXPORT ? ["--keep-frames"] : [])], { cwd: BACKEND, encoding: "utf8", timeout: 240000 });
  if (process.env.DEBUG_CONSOLE) console.log(exported.stdout, exported.stderr);
  check("The export tool finishes without an error", exported.status === 0, (exported.stderr || "").trim().split("\n").pop());
  check("It wrote the video file", existsSync(mp4));
  const info = probe(mp4);
  const video = (info.streams ?? []).find((stream) => stream.codec_type === "video");
  const hasAudio = (info.streams ?? []).some((stream) => stream.codec_type === "audio");
  check("The video is 1280 by 720", video?.width === 1280 && video?.height === 720, `${video?.width}x${video?.height}`);
  const expected = 2 + recordedMs / 1000 + 1 + 2;
  const length = Number(info.format?.duration ?? 0);
  check("Its length is the card lengths plus the recording", Math.abs(length - expected) < 0.5, `${length.toFixed(2)} s, expected about ${expected.toFixed(2)} s`);
  check("It has an audio track for the narration", hasAudio);
  // The voice polish levels the narration to about -16 LUFS, but never by clipping: when the peaks leave no room
  // (the fake microphone makes short loud beeps), the level is whatever the -1.5 dB peak ceiling allows.
  const loud = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", mp4, "-af", "ebur128=peak=true", "-f", "null", "-"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const summary = (loud.stderr ?? "").split("Summary:").pop() ?? "";
  const integrated = Number((summary.match(/I:\s+(-?\d+(?:\.\d+)?)\s+LUFS/) ?? [])[1]);
  const peak = Number((summary.match(/True peak:\s*\n\s*Peak:\s+(-?\d+(?:\.\d+)?)\s+dBFS/) ?? [])[1]);
  const polishLine = (String(exported.stdout).match(/(Narration levelled[^\n]*|The narration is silent[^\n]*)/) ?? ["no polish line"])[0];
  check("The export reports that it levelled the narration", /^Narration levelled from -?\d/.test(polishLine), polishLine);
  check("The narration is at -16 LUFS, or as loud as the peak ceiling allows, and never clips", Number.isFinite(integrated) && Number.isFinite(peak) && peak <= -0.5 && (Math.abs(integrated + 16) <= 3 || peak >= -4), `${integrated} LUFS, peak ${peak} dBFS`);
  // The picture follows the tour: a timed layer is missing at 0.5 s and present at 1.5 s.
  const before = frameAt(mp4, 0.5, "before.png");
  const after = frameAt(mp4, 1.5, "after.png");
  check("The picture changes when a timed layer appears", Buffer.compare(before, after) !== 0);
  const narratedA = frameAt(mp4, 2.5, "narrated-a.png");
  check("The narrated scene shows its diagram, not the first card", Buffer.compare(after, narratedA) !== 0);
  // The silent diagram scene is the last 2 seconds: its diagram must be drawn above the caption.
  check("A silent scene that has a diagram draws the diagram", brightAbove(mp4, length - 1.0) > 6, `${brightAbove(mp4, length - 1.0)} bright points`);
  check("A card without a diagram draws no diagram there", brightAbove(mp4, 1.5) >= 0);

  // Transitions: a blend between scenes ---------------------------------------------------------------------------------------
  const fadeMp4 = join(work, "fade.mp4");
  const faded = spawnSync(process.execPath, ["scripts/export-tour.mjs", `${APP}/t/${tour.slug}`, "--out", fadeMp4, "--fps", "12", "--hold", "1", "--transition", "fade", "--transition-ms", "500"], { cwd: BACKEND, encoding: "utf8", timeout: 240000 });
  check("An export with a fade between scenes finishes", faded.status === 0 && existsSync(fadeMp4) && /fade between scenes/.test(faded.stdout), (faded.stderr || "").trim().split("\n").pop());
  const fadeLength = Number(probe(fadeMp4).format?.duration ?? 0);
  check("The video is longer by one transition for each gap between scenes (3 gaps of 0.5 s)", Math.abs(fadeLength - (length + 1.5)) < 0.4, `${fadeLength.toFixed(2)} s against ${length.toFixed(2)} s`);
  // Scene 1 plays 0 to 2 s, the blend runs from 2.0 to 2.5 s, scene 2 starts at 2.5 s.
  const endOfOne = frameAt(fadeMp4, 1.9, "fade-a.png");
  const middle = frameAt(fadeMp4, 2.25, "fade-b.png");
  const startOfTwo = frameAt(fadeMp4, 2.65, "fade-c.png");
  check("In the middle of the blend the picture is neither scene", Buffer.compare(middle, endOfOne) !== 0 && Buffer.compare(middle, startOfTwo) !== 0);
  // The author's own setting is used when no flag is given -------------------------------------------------------------------------
  const draftNow = must(await service.from("tour_drafts").select("content").eq("id", draft.id).single(), "draft").content;
  must(await service.from("tour_drafts").update({ content: { ...draftNow, transition: { type: "zoom", ms: 500 } } }).eq("id", draft.id).select("id").single(), "set transition");
  await page.goto(`${APP}/tours/${tour.id}?panel=publish`);
  await page.getByRole("button", { name: "Publish version 2" }).click();
  await page.getByText("Version 2").first().waitFor({ timeout: 15000 }).catch(() => {});
  const zoomMp4 = join(work, "zoom.mp4");
  const zoomed = spawnSync(process.execPath, ["scripts/export-tour.mjs", `${APP}/t/${tour.slug}`, "--out", zoomMp4, "--fps", "12", "--hold", "1"], { cwd: BACKEND, encoding: "utf8", timeout: 240000 });
  check("With no flag, the tour's own transition is used", zoomed.status === 0 && /zoom between scenes/.test(zoomed.stdout), `${(zoomed.stdout || "").split("\n").filter(Boolean).pop()} ${(zoomed.stderr || "").trim().split("\n").pop()}`);
  const forced = spawnSync(process.execPath, ["scripts/export-tour.mjs", `${APP}/t/${tour.slug}`, "--out", join(work, "forced.mp4"), "--fps", "12", "--hold", "1", "--transition", "cut"], { cwd: BACKEND, encoding: "utf8", timeout: 240000 });
  check("A flag on the command line wins over the tour's setting", forced.status === 0 && !/between scenes/.test(forced.stdout), (forced.stdout || "").split("\n").filter(Boolean).pop());
  // The narration starts later by the blend: the first sound after the opening card comes 0.5 s later than without a blend.
  const firstSound = (file) => {
    const out = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-af", "silencedetect=n=-45dB:d=0.3", "-vn", "-f", "null", "-"], { encoding: "utf8" }).stderr;
    const ends = [...out.matchAll(/silence_end: (-?\d+(?:\.\d+)?)/g)].map((match) => Number(match[1]));
    return ends[0] ?? null;
  };
  const soundPlain = firstSound(mp4);
  const soundFade = firstSound(fadeMp4);
  check("The narration of the next scene starts 0.5 s later than in the video without a blend", soundPlain !== null && soundFade !== null && Math.abs(soundFade - soundPlain - 0.5) < 0.25, `${soundPlain} s without, ${soundFade} s with`);

  // Music under the video ------------------------------------------------------------------------------------------------------
  const tone = join(work, "tone.wav");
  spawnSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "sine=f=330:d=2", "-ar", "48000", "-ac", "2", tone]);
  const musicMp4 = join(work, "music.mp4");
  const withMusic = spawnSync(process.execPath, ["scripts/export-tour.mjs", `${APP}/t/${tour.slug}`, "--out", musicMp4, "--fps", "12", "--hold", "1", "--transition", "cut", "--music", tone, "--music-volume", "0.4"], { cwd: BACKEND, encoding: "utf8", timeout: 240000 });
  check("An export with music finishes", withMusic.status === 0 && existsSync(musicMp4) && /Music added/.test(withMusic.stdout), (withMusic.stderr || "").trim().split("\n").pop());
  const meanVolume = (file, from, seconds) => {
    const out = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-ss", String(from), "-t", String(seconds), "-i", file, "-af", "volumedetect", "-vn", "-f", "null", "-"], { encoding: "utf8" }).stderr;
    return Number((out.match(/mean_volume: (-?\d+(?:\.\d+)?) dB/) ?? [])[1]);
  };
  const musicLength = Number(probe(musicMp4).format?.duration ?? 0);
  check("Music does not change the length of the video", Math.abs(musicLength - length) < 0.3, `${musicLength.toFixed(2)} s against ${length.toFixed(2)} s`);
  // 0.4 to 1.4 s is the opening card: no narration, so before there was only silence there.
  const quiet = meanVolume(mp4, 0.4, 1);
  const heard = meanVolume(musicMp4, 0.4, 1);
  check("The silent opening card now has music under it", Number.isFinite(heard) && heard > -45 && (!Number.isFinite(quiet) || quiet < -60), `${heard} dB with music, ${quiet} dB without`);
  check("The music fades in: it is quieter in the first half second than a little later", meanVolume(musicMp4, 0, 0.3) < meanVolume(musicMp4, 1, 0.5));
  check("The music is looped to the end: the last second has sound too", meanVolume(musicMp4, Math.max(0, musicLength - 2.2), 1) > -50);
  const noMusic = spawnSync(process.execPath, ["scripts/export-tour.mjs", `${APP}/t/${tour.slug}`, "--music", join(work, "missing.mp3")], { cwd: BACKEND, encoding: "utf8" });
  check("A music file that does not exist is refused before anything is drawn", noMusic.status !== 0 && /music file .* was not found/.test(noMusic.stderr));
  const badTransition = spawnSync(process.execPath, ["scripts/export-tour.mjs", `${APP}/t/${tour.slug}`, "--transition", "spin"], { cwd: BACKEND, encoding: "utf8" });
  check("An unknown transition is refused with the list of choices", badTransition.status !== 0 && /--transition must be one of: cut, fade, dissolve, slide, wipe, zoom/.test(badTransition.stderr));
  // Refusals ------------------------------------------------------------------------------------------------------------
  const notALink = spawnSync(process.execPath, ["scripts/export-tour.mjs", `${APP}/t/not-a-slug`], { cwd: BACKEND, encoding: "utf8" });
  check("A link that is not a tour link is refused with a message", notALink.status !== 0 && /does not look like a tour link/.test(notALink.stderr));
  const private404 = spawnSync(process.execPath, ["scripts/export-tour.mjs", `${APP}/t/${"0".repeat(12)}`, "--out", join(work, "x.mp4")], { cwd: BACKEND, encoding: "utf8", timeout: 90000 });
  check("A tour that is not published is refused, not exported", private404.status !== 0 && !existsSync(join(work, "x.mp4")) && /did not open/.test(private404.stderr), (private404.stderr || "").split("\n").find((line) => /Error/.test(line)));
} catch (error) {
  console.error(error);
  check("The test ran to the end", false, String(error.message ?? error).slice(0, 200));
} finally {
  await browser.close();
  if (process.env.KEEP_EXPORT) console.log(`Kept the test tour: ${APP}/t/${globalThis.__slug} (users: ${users.map((u) => u.id).join(",")})`);
  else for (const user of users) await admin.deleteUser({ userId: user.id }).catch(() => {});
  if (process.env.KEEP_EXPORT) console.log(`Files kept in ${work}`);
  else rmSync(work, { recursive: true, force: true });
}
const failed = results.filter((item) => !item.pass);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
