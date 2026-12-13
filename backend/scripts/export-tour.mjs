#!/usr/bin/env node
// Turns a published tour into an MP4 video, on your own computer. No server, no cost.
//
//   node scripts/export-tour.mjs <share link> [--out tour.mp4] [--fps 24] [--hold 3] [--keep-frames] [--no-polish]
//                                [--transition cut|fade|dissolve|slide|zoom|wipe] [--transition-ms 500]
//                                [--music song.mp3] [--music-volume 0.3]
//
// How it works: the tour's public page has a render mode (?render=1) that shows only the stage at 1280 by 720
// and lets this script choose the scene and the moment. For each scene the script steps through the played
// time, one still frame at a time, and takes a screenshot of the stage. Each narrated scene's audio is fetched
// once and laid on one track at the right places (trims and cuts respected). ffmpeg joins frames and audio.
// A transition (not on by default) is a short blend between the last picture of one scene and the first of the next, so
// the video is that much longer and each scene's narration starts that much later. Music is a file you give: it is
// looped to the length of the video, fades in and out, and dips whenever there is narration. No music is bundled.
//
// Needs Chrome and ffmpeg. Only a published tour can be exported, because the tool opens it like a visitor.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";
import { TRANSITIONS, audioFilter, frameCount, musicFilter, parseLoudnorm, playSegments, polishApplyFilter, polishMeasureFilter, rawTimeAt, segmentsLength, shiftForTransitions, transitionLength } from "./export-plan.mjs";

const WIDTH = 1280;
const HEIGHT = 720;

function parseArgs(argv) {
  const options = { fps: 24, hold: 3, keep: false, polish: true, transition: null, transitionMs: null, music: null, musicVolume: 0.3, out: null, link: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--out") options.out = argv[++i];
    else if (arg === "--fps") options.fps = Number(argv[++i]);
    else if (arg === "--hold") options.hold = Number(argv[++i]);
    else if (arg === "--keep-frames") options.keep = true;
    else if (arg === "--no-polish") options.polish = false;
    else if (arg === "--transition") options.transition = argv[++i];
    else if (arg === "--transition-ms") options.transitionMs = Number(argv[++i]);
    else if (arg === "--music") options.music = argv[++i];
    else if (arg === "--music-volume") options.musicVolume = Number(argv[++i]);
    else if (!arg.startsWith("--")) options.link = arg;
    else throw new Error(`Unknown option ${arg}`);
  }
  if (!options.link) throw new Error("Give the tour's share link, for example: node scripts/export-tour.mjs https://codetrail.amplify.app/t/0123456789ab");
  if (!(options.fps >= 1 && options.fps <= 60)) throw new Error("--fps must be from 1 to 60.");
  if (!(options.hold >= 0.5 && options.hold <= 60)) throw new Error("--hold must be from 0.5 to 60 seconds.");
  if (options.transition !== null && !Object.hasOwn(TRANSITIONS, options.transition)) throw new Error(`--transition must be one of: ${Object.keys(TRANSITIONS).join(", ")}.`);
  if (options.transitionMs !== null && !(options.transitionMs >= 200 && options.transitionMs <= 2000)) throw new Error("--transition-ms must be from 200 to 2000.");
  if (!(options.musicVolume >= 0.05 && options.musicVolume <= 1)) throw new Error("--music-volume must be from 0.05 to 1.");
  if (options.music && !existsSync(options.music)) throw new Error(`The music file ${options.music} was not found.`);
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
  // With no --transition given, the tour's own setting is used (the author chose it in the studio).
  const tourTransition = await page.evaluate(() => window.__render.transition?.() ?? null);
  if (options.transition === null) options.transition = tourTransition && Object.hasOwn(TRANSITIONS, tourTransition.type) ? tourTransition.type : "cut";
  if (options.transitionMs === null) options.transitionMs = tourTransition?.ms ?? 500;
  console.log(`Exporting ${scenes.length} scene${scenes.length === 1 ? "" : "s"} at ${options.fps} frames a second.`);

  const sceneFrames = []; // for each scene that was drawn, the pictures of it in order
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
      audioParts.push({ input: audioFiles.length, scene: sceneFrames.length, startMs: videoMs, segments });
    }

    const frames = frameCount(length, options.fps);
    const mine = [];
    sceneFrames.push(mine);
    for (let f = 0; f < frames; f += 1) {
      const raw = rawTimeAt(segments, (f * 1000) / options.fps);
      await page.evaluate((ms) => window.__render.seek(ms), raw);
      await page.evaluate(() => new Promise((resolveFrame) => requestAnimationFrame(() => requestAnimationFrame(resolveFrame))));
      const file = join(work, "frames", `s${String(sceneFrames.length).padStart(3, "0")}-${String(f + 1).padStart(6, "0")}.jpg`);
      await page.locator(".player__stage").screenshot({ path: file, type: "jpeg", quality: 92 });
      mine.push(file);
    }
    videoMs += Math.round((frames * 1000) / options.fps);
    console.log(`  Scene ${index + 1} "${scene.title}": ${(length / 1000).toFixed(1)} s, ${frames} frames${state.kind === "audio" || state.kind === "video" ? ", with narration" : ""}`);
  }
  if (sceneFrames.length === 0) throw new Error("There was nothing to export.");
  if (problems.length) console.log(`The page reported ${problems.length} error(s), first: ${problems[0]}`);

  // Put every scene's pictures in one numbered sequence, with a blend between scenes when one was asked for. A blend is
  // made from the last picture of a scene and the first of the next, so it adds its own length to the video.
  const blend = TRANSITIONS[options.transition];
  const gap = blend ? transitionLength(options.transitionMs, options.fps) : { frames: 0, ms: 0 };
  const sequence = [];
  for (let s = 0; s < sceneFrames.length; s += 1) {
    sequence.push(...sceneFrames[s]);
    if (blend && s < sceneFrames.length - 1) {
      const dir = join(work, "frames", `t${String(s).padStart(3, "0")}`);
      mkdirSync(dir);
      const seconds = (gap.frames / options.fps).toFixed(4);
      const still = (file) => ["-loop", "1", "-framerate", String(options.fps), "-t", seconds, "-i", file];
      await runFfmpeg([...still(sceneFrames[s].at(-1)), ...still(sceneFrames[s + 1][0]), "-filter_complex", `[0:v][1:v]xfade=transition=${blend}:duration=${seconds}:offset=0,format=yuvj420p`, "-frames:v", String(gap.frames), "-q:v", "2", join(dir, "%04d.jpg")]);
      for (let i = 1; i <= gap.frames; i += 1) sequence.push(join(dir, `${String(i).padStart(4, "0")}.jpg`));
    }
  }
  const stills = join(work, "sequence");
  mkdirSync(stills);
  sequence.forEach((file, i) => renameSync(file, join(stills, `${String(i + 1).padStart(6, "0")}.jpg`)));
  const totalMs = videoMs + gap.ms * (sceneFrames.length - 1);
  const totalSeconds = (totalMs / 1000).toFixed(3);

  // The soundtrack: narration (each scene's starts later by one transition per scene before it), polished, then music under it.
  const filter = audioFilter(shiftForTransitions(audioParts, gap.ms));
  const frames = ["-framerate", String(options.fps), "-i", join(stills, "%06d.jpg")];
  const args = [...frames];
  let soundtrack = null;
  if (filter) {
    // Mix the narration into one soundtrack first. The filter is passed inline: newer ffmpeg versions dropped
    // -filter_complex_script, and spawn has no shell line limit to hit.
    soundtrack = join(work, "mix.wav");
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
  }
  if (options.music) {
    const withMusic = join(work, "with-music.wav");
    const narration = soundtrack ? ["-i", soundtrack] : ["-f", "lavfi", "-t", totalSeconds, "-i", "anullsrc=r=48000:cl=stereo"];
    await runFfmpeg([...narration, "-stream_loop", "-1", "-i", options.music, "-filter_complex", musicFilter({ hasNarration: Boolean(soundtrack), durationMs: totalMs, volume: options.musicVolume }).replaceAll("\n", ""), "-map", "[aout]", "-ar", "48000", "-ac", "2", "-t", totalSeconds, withMusic]);
    soundtrack = withMusic;
    console.log(`Music added under the video at level ${options.musicVolume}.`);
  }
  if (soundtrack) args.push("-i", soundtrack, "-map", "0:v", "-map", "1:a", "-c:a", "aac", "-b:a", "160k");
  else args.push("-an");
  args.push("-vf", `scale=${WIDTH}:${HEIGHT}:force_original_aspect_ratio=decrease,pad=${WIDTH}:${HEIGHT}:(ow-iw)/2:(oh-ih)/2,format=yuv420p`, "-c:v", "libx264", "-crf", "18", "-r", String(options.fps), "-t", totalSeconds, "-movflags", "+faststart", out);
  await runFfmpeg(args);
  console.log(`Wrote ${out} (${(totalMs / 1000).toFixed(1)} s, ${sequence.length} frames${blend ? `, ${options.transition} between scenes` : ""}) in ${Math.round((Date.now() - started) / 1000)} s.`);} finally {
  await browser.close();
  if (!options.keep) rmSync(work, { recursive: true, force: true });
  else console.log(`Frames kept in ${work}`);
}
