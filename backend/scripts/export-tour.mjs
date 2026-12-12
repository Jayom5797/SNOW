#!/usr/bin/env node
// Turns a published tour into an MP4 video, on your own computer. No server, no cost.
//
//   node scripts/export-tour.mjs <share link> [--out tour.mp4] [--fps 24] [--hold 3] [--keep-frames] [--no-polish]
//
// How it works: the tour's public page has a render mode (?render=1) that shows only the stage at 1280 by 720
// and lets this script choose the scene and the moment. For each scene the script steps through the played
// time, one still frame at a time, and takes a screenshot of the stage. Each narrated scene's audio is fetched
// once and laid on one track at the right places (trims and cuts respected). ffmpeg joins frames and audio.
//
// Needs Chrome and ffmpeg. Only a published tour can be exported, because the tool opens it like a visitor.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";
import { audioFilter, frameCount, parseLoudnorm, playSegments, polishApplyFilter, polishMeasureFilter, rawTimeAt, segmentsLength } from "./export-plan.mjs";

const WIDTH = 1280;
const HEIGHT = 720;

function parseArgs(argv) {
  const options = { fps: 24, hold: 3, keep: false, polish: true, out: null, link: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--out") options.out = argv[++i];
    else if (arg === "--fps") options.fps = Number(argv[++i]);
    else if (arg === "--hold") options.hold = Number(argv[++i]);
    else if (arg === "--keep-frames") options.keep = true;
  else if (arg === "--no-polish") options.polish = false;
    else if (!arg.startsWith("--")) options.link = arg;
    else throw new Error(`Unknown option ${arg}`);
  }
  if (!options.link) throw new Error("Give the tour's share link, for example: node scripts/export-tour.mjs https://codetrail.amplify.app/t/0123456789ab");
  if (!(options.fps >= 1 && options.fps <= 60)) throw new Error("--fps must be from 1 to 60.");
  if (!(options.hold >= 0.5 && options.hold <= 60)) throw new Error("--hold must be from 0.5 to 60 seconds.");
  return options;
}

function findChrome() {
  const found = [process.env.CHROME_PATH, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe", "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((candidate) => candidate && existsSync(candidate));
  if (!found) throw new Error("Chrome was not found. Set CHROME_PATH to its executable.");
  return found;
}

function runFfmpeg(args) {
  return new Promise((done, fail) => {
    const child = spawn("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", ...args], { stdio: ["ignore", "inherit", "inherit"] });
    child.on("error", (error) => fail(new Error(`Could not start ffmpeg: ${error.message}. Is it installed and on the PATH?`)));
    child.on("close", (code) => (code === 0 ? done() : fail(new Error(`ffmpeg stopped with code ${code}.`))));
  });
}

// Runs ffmpeg and returns what it wrote to stderr (loudnorm prints its measurements there).
function measureWith(args) {
  return new Promise((done, fail) => {
    const child = spawn("ffmpeg", ["-y", "-hide_banner", "-nostats", ...args], { stdio: ["ignore", "ignore", "pipe"] });
    let text = "";
    child.stderr.on("data", (chunk) => {
      text += chunk;
    });
    child.on("error", (error) => fail(new Error(`Could not start ffmpeg: ${error.message}. Is it installed and on the PATH?`)));
    child.on("close", (code) => (code === 0 ? done(text) : fail(new Error(`ffmpeg stopped with code ${code}.`))));
  });
}

const options = parseArgs(process.argv.slice(2));
const link = new URL(options.link);
const slug = link.pathname.split("/").filter(Boolean).pop();
if (!/^[0-9a-f]{12}$/.test(slug ?? "")) throw new Error("That does not look like a tour link (it should end in 12 letters and digits).");
const out = resolve(options.out ?? `${slug}.mp4`);
const work = mkdtempSync(join(tmpdir(), "codetrail-export-"));
mkdirSync(join(work, "frames"));
const started = Date.now();

const browser = await chromium.launch({ executablePath: findChrome(), headless: true, args: ["--autoplay-policy=no-user-gesture-required"] });
try {
  const page = await (await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 })).newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(`${link.origin}/t/${slug}?render=1`);
  await page.waitForFunction(() => window.__render && window.__render.scenes().length > 0, null, { timeout: 30000 }).catch(() => {
    throw new Error("The tour did not open. Check that it is published and the link is right.");
  });
  const scenes = await page.evaluate(() => window.__render.scenes());
  console.log(`Exporting ${scenes.length} scene${scenes.length === 1 ? "" : "s"} at ${options.fps} frames a second.`);

  let frameNumber = 0;
  let videoMs = 0;
  const audioParts = [];
  const audioFiles = [];
  for (let index = 0; index < scenes.length; index += 1) {
    const scene = scenes[index];
    await page.evaluate((target) => window.__render.go(target), index);
    await page.waitForFunction((target) => {
      const state = window.__render.state();
      if (state.status === "error") return true;
      return state.index === target && state.ready;
    }, index, { timeout: 60000 }).catch(() => {
      throw new Error(`Scene ${index + 1} ("${scene.title}") did not finish loading.`);
    });
    const state = await page.evaluate(() => window.__render.state());
    if (state.status === "error") throw new Error(`Scene ${index + 1} ("${scene.title}"): its recording could not be loaded.`);

    // What plays in this scene, in recording time.
    let segments;
    if (state.kind === "audio" || state.kind === "video") segments = playSegments({ trim: scene.trim, cuts: scene.cuts, durationMs: state.durationMs });
    else segments = [[0, scene.silentMs ?? Math.round(options.hold * 1000)]];
    const length = segmentsLength(segments);
    if (length <= 0) {
      console.log(`  Scene ${index + 1} has nothing to play, skipped.`);
      continue;
    }

    if (state.kind === "audio" || state.kind === "video") {
      const bytes = await page.evaluate(async (url) => {
        const blob = await (await fetch(url)).blob();
        const data = new Uint8Array(await blob.arrayBuffer());
        let text = "";
        for (let i = 0; i < data.length; i += 0x8000) text += String.fromCharCode(...data.subarray(i, i + 0x8000));
        return btoa(text);
      }, state.url);
      const file = join(work, `scene-${index}.media`);
      writeFileSync(file, Buffer.from(bytes, "base64"));
      audioFiles.push(file);
      audioParts.push({ input: audioFiles.length, startMs: videoMs, segments });
    }

    const frames = frameCount(length, options.fps);
    for (let f = 0; f < frames; f += 1) {
      const raw = rawTimeAt(segments, (f * 1000) / options.fps);
      await page.evaluate((ms) => window.__render.seek(ms), raw);
      await page.evaluate(() => new Promise((resolveFrame) => requestAnimationFrame(() => requestAnimationFrame(resolveFrame))));
      frameNumber += 1;
      await page.locator(".player__stage").screenshot({ path: join(work, "frames", `${String(frameNumber).padStart(6, "0")}.jpg`), type: "jpeg", quality: 92 });
    }
    videoMs += Math.round((frames * 1000) / options.fps);
    console.log(`  Scene ${index + 1} "${scene.title}": ${(length / 1000).toFixed(1)} s, ${frames} frames${state.kind === "audio" || state.kind === "video" ? ", with narration" : ""}`);
  }
  if (frameNumber === 0) throw new Error("There was nothing to export.");
  if (problems.length) console.log(`The page reported ${problems.length} error(s), first: ${problems[0]}`);

  // Join the frames and the narration.
  const filter = audioFilter(audioParts);
  const frames = ["-framerate", String(options.fps), "-i", join(work, "frames", "%06d.jpg")];
  const args = [...frames];
  if (filter) {
    // Mix the narration into one soundtrack first. The filter is passed inline: newer ffmpeg versions dropped
    // -filter_complex_script, and spawn has no shell line limit to hit.
    let soundtrack = join(work, "mix.wav");
    await runFfmpeg([...frames, ...audioFiles.flatMap((file) => ["-i", file]), "-filter_complex", filter.replaceAll("\n", ""), "-map", "[aout]", "-vn", "-ar", "48000", "-ac", "2", soundtrack]);
    if (options.polish) {
      const measured = parseLoudnorm(await measureWith(["-i", soundtrack, "-af", polishMeasureFilter(), "-f", "null", "-"]));
      if (measured) {
        const polished = join(work, "polished.wav");
        await runFfmpeg(["-i", soundtrack, "-af", polishApplyFilter(measured), "-ar", "48000", "-ac", "2", polished]);
        soundtrack = polished;
        console.log(`Narration levelled from ${measured.i.toFixed(1)} to about -16 LUFS.`);
      } else console.log("The narration is silent, so it was left as it is.");
    }
    args.push("-i", soundtrack, "-map", "0:v", "-map", "1:a", "-c:a", "aac", "-b:a", "160k");
  } else args.push("-an");
  args.push("-vf", `scale=${WIDTH}:${HEIGHT}:force_original_aspect_ratio=decrease,pad=${WIDTH}:${HEIGHT}:(ow-iw)/2:(oh-ih)/2,format=yuv420p`, "-c:v", "libx264", "-crf", "18", "-r", String(options.fps), "-t", (videoMs / 1000).toFixed(3), "-movflags", "+faststart", out);
  await runFfmpeg(args);
  console.log(`Wrote ${out} (${(videoMs / 1000).toFixed(1)} s, ${frameNumber} frames) in ${Math.round((Date.now() - started) / 1000)} s.`);
} finally {
  await browser.close();
  if (!options.keep) rmSync(work, { recursive: true, force: true });
  else console.log(`Frames kept in ${work}`);
}
