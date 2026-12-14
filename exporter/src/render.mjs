// Turns a published tour into one MP4 file. It runs on a computer (the command line tool in backend/scripts/export-tour.mjs) and in the
// cloud (the exporter Lambda, see lambda.mjs). Both give it a browser and ffmpeg and get the same file.
//
// How it works: the tour's public page has a render mode (?render=1) that shows only the stage at 1280 by 720 and lets this code choose
// the scene and the moment. It first walks the scenes to learn how long each plays, then steps through the played time one still frame at
// a time and takes a screenshot of the stage. Each narrated scene's audio is fetched once and laid on one track at the right places
// (trims and cuts respected). ffmpeg joins frames and audio. A transition is a short blend between the last picture of one scene and
// the first of the next, so the video is that much longer and each scene's narration starts that much later. Music is a file you give:
// it is looped to the length of the video, fades in and out, and dips whenever there is narration.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { TRANSITIONS, audioFilter, frameCount, musicFilter, parseLoudnorm, playSegments, polishApplyFilter, polishMeasureFilter, rawTimeAt, segmentsLength, shiftForTransitions, transitionLength } from "./export-plan.mjs";

export const WIDTH = 1280;
export const HEIGHT = 720;

/** An error whose message is meant for the person who asked for the video. Anything else is a fault on our side. */
export class ExportError extends Error {}

function runFfmpeg(ffmpeg, args) {
  return new Promise((done, fail) => {
    const child = spawn(ffmpeg, ["-y", "-hide_banner", "-loglevel", "error", ...args], { stdio: ["ignore", "inherit", "inherit"] });
    child.on("error", (error) => fail(new Error(`Could not start ffmpeg: ${error.message}. Is it installed?`)));
    child.on("close", (code) => (code === 0 ? done() : fail(new Error(`ffmpeg stopped with code ${code}.`))));
  });
}

// Runs ffmpeg and returns what it wrote to stderr (loudnorm prints its measurements there).
function measureWith(ffmpeg, args) {
  return new Promise((done, fail) => {
    const child = spawn(ffmpeg, ["-y", "-hide_banner", "-nostats", ...args], { stdio: ["ignore", "ignore", "pipe"] });
    let text = "";
    child.stderr.on("data", (chunk) => {
      text += chunk;
    });
    child.on("error", (error) => fail(new Error(`Could not start ffmpeg: ${error.message}. Is it installed?`)));
    child.on("close", (code) => (code === 0 ? done(text) : fail(new Error(`ffmpeg stopped with code ${code}.`))));
  });
}

/** Opens the tour in render mode in one page and waits until it can be driven. */
async function openRenderPage(browser, address, patience) {
  const page = await (await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 })).newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(address);
  await page.waitForFunction(() => window.__render && window.__render.scenes().length > 0, null, { timeout: patience }).catch(() => {
    throw new ExportError("The video did not open for rendering. Check that it is published and its link works.");
  });
  return { page, problems };
}

async function goToScene(page, index, scene, patience) {
  await page.evaluate((target) => window.__render.go(target), index);
  await page
    .waitForFunction(
      (target) => {
        const state = window.__render.state();
        if (state.status === "error") return true;
        return state.index === target && state.ready;
      },
      index,
      { timeout: patience },
    )
    .catch(() => {
      throw new ExportError(`Scene ${index + 1} ("${scene.title}") did not finish loading.`);
    });
  const state = await page.evaluate(() => window.__render.state());
  if (state.status === "error") throw new ExportError(`Scene ${index + 1} ("${scene.title}"): its recording could not be loaded.`);
  return state;
}

/**
 * @param {object} o
 * @param {string} o.siteUrl     the site's address, for example https://codetrail.amplify.app
 * @param {string} o.slug        the tour's 12 character link name
 * @param {string} o.out         where to write the MP4
 * @param {{executablePath: string, args?: string[]}} o.chrome
 * @param {string} [o.ffmpeg]    the ffmpeg program (default "ffmpeg")
 * @param {number} [o.fps]       frames a second (default 24)
 * @param {number} [o.hold]      seconds a scene with no recording and no length lasts (default 3)
 * @param {number} [o.workers]   browser pages taking screenshots at once (default 1)
 * @param {number|null} [o.maxMs]     refuse a video longer than this
 * @param {number|null} [o.deadline]  a time (Date.now() style) after which rendering gives up with a plain message
 * @param {() => boolean} [o.stopped]  asked now and then; when it says true rendering stops quietly (an error with `stopped` set)
 * @param {(p: {done: number, total: number, scene: number, scenes: number}) => void} [o.onProgress]
 * @param {(line: string) => void} [o.log]
 */
export async function renderTour({ siteUrl, slug, out, chrome, ffmpeg = "ffmpeg", fps = 24, hold = 3, polish = true, transition = null, transitionMs = null, music = null, musicVolume = 0.3, workers = 1, maxMs = null, deadline = null, stopped = null, keepFrames = false, onProgress = () => {}, log = () => {} }) {
  const work = mkdtempSync(join(tmpdir(), "codetrail-export-"));
  mkdirSync(join(work, "frames"));
  const started = Date.now();
  const address = `${String(siteUrl).replace(/\/+$/, "")}/t/${slug}?render=1`;
  const browser = await chromium.launch({ executablePath: chrome.executablePath, headless: true, args: ["--autoplay-policy=no-user-gesture-required", ...(chrome.args ?? [])] });
  try {
    const opened = await Promise.all(Array.from({ length: Math.max(1, workers) }, () => openRenderPage(browser, address, 30000)));
    const pages = opened.map((item) => item.page);
    const problems = opened.flatMap((item) => item.problems);
    const lead = pages[0];
    const scenes = await lead.evaluate(() => window.__render.scenes());
    // With no transition asked for, the tour's own setting is used (the author chose it in the studio).
    const tourTransition = await lead.evaluate(() => window.__render.transition?.() ?? null);
    if (transition === null) transition = tourTransition && Object.hasOwn(TRANSITIONS, tourTransition.type) ? tourTransition.type : "cut";
    if (transitionMs === null) transitionMs = tourTransition?.ms ?? 500;
    log(`Exporting ${scenes.length} scene${scenes.length === 1 ? "" : "s"} at ${fps} frames a second.`);
    // First pass: how long does each scene play? This gives the true length and frame count before any picture is taken, so a video that is
    // too long is refused at once and progress can be shown.
    const plan = [];
    for (let index = 0; index < scenes.length; index += 1) {
      const scene = scenes[index];
      const state = await goToScene(lead, index, scene, 60000);
      const recorded = state.kind === "audio" || state.kind === "video";
      const segments = recorded ? playSegments({ trim: scene.trim, cuts: scene.cuts, durationMs: state.durationMs }) : [[0, scene.silentMs ?? Math.round(hold * 1000)]];
      const length = segmentsLength(segments);
      if (length <= 0) {
        log(`  Scene ${index + 1} has nothing to play, skipped.`);
        continue;
      }
      plan.push({ index, scene, recorded, url: state.url, segments, length, frames: frameCount(length, fps) });
    }
    if (plan.length === 0) throw new ExportError("There was nothing to export.");
    const blend = TRANSITIONS[transition];
    const gap = blend ? transitionLength(transitionMs, fps) : { frames: 0, ms: 0 };
    const sceneMs = plan.reduce((sum, item) => sum + Math.round((item.frames * 1000) / fps), 0);
    const totalMs = sceneMs + gap.ms * (plan.length - 1);
    if (maxMs !== null && totalMs > maxMs) throw new ExportError(`This video is ${Math.round(totalMs / 1000)} seconds long. The longest that can be exported is ${Math.round(maxMs / 1000)} seconds. Shorten it or split it into two videos.`);
    const totalFrames = plan.reduce((sum, item) => sum + item.frames, 0);
    let done = 0;
    const sceneFrames = [];
    const audioParts = [];
    const audioFiles = [];
    let videoMs = 0;
    for (const [position, item] of plan.entries()) {
      if (deadline !== null && Date.now() > deadline) throw new ExportError("Rendering took longer than the time allowed. Try a shorter video.");
      const { index, scene, recorded, segments, frames } = item;
      const states = await Promise.all(pages.map((page) => goToScene(page, index, scene, 60000)));
      if (recorded) {
        const bytes = await lead.evaluate(async (url) => {
          const blob = await (await fetch(url)).blob();
          const data = new Uint8Array(await blob.arrayBuffer());
          let text = "";
          for (let i = 0; i < data.length; i += 0x8000) text += String.fromCharCode(...data.subarray(i, i + 0x8000));
          return btoa(text);
        }, states[0].url);
        const file = join(work, `scene-${index}.media`);
        writeFileSync(file, Buffer.from(bytes, "base64"));
        audioFiles.push(file);
        audioParts.push({ input: audioFiles.length, scene: sceneFrames.length, startMs: videoMs, segments });
      }
      const mine = new Array(frames);
      sceneFrames.push(mine);
      const prefix = `s${String(sceneFrames.length).padStart(3, "0")}`;
      // Each page takes every `workers`th frame, so the pages work side by side on the same scene.
      await Promise.all(
        pages.map(async (page, slot) => {
          for (let f = slot; f < frames; f += pages.length) {
            if (stopped?.()) throw Object.assign(new Error("Stopped."), { stopped: true });
            const raw = rawTimeAt(segments, (f * 1000) / fps);
            await page.evaluate((ms) => window.__render.seek(ms), raw);
            await page.evaluate(() => new Promise((resolveFrame) => requestAnimationFrame(() => requestAnimationFrame(resolveFrame))));
            const file = join(work, "frames", `${prefix}-${String(f + 1).padStart(6, "0")}.jpg`);
            await page.locator(".player__stage").screenshot({ path: file, type: "jpeg", quality: 92 });
            mine[f] = file;
            done += 1;
            if (done % 12 === 0 || done === totalFrames) onProgress({ done, total: totalFrames, scene: position + 1, scenes: plan.length });
          }
        }),
      );
      videoMs += Math.round((frames * 1000) / fps);
      log(`  Scene ${index + 1} "${scene.title}": ${(item.length / 1000).toFixed(1)} s, ${frames} frames${recorded ? ", with narration" : ""}`);
    }
    if (problems.length) log(`The page reported ${problems.length} error(s), first: ${problems[0]}`);
    // Put every scene's pictures in one numbered sequence, with a blend between scenes when one was asked for. A blend is made from the last
    // picture of a scene and the first of the next, so it adds its own length to the video.
    const sequence = [];
    for (let s = 0; s < sceneFrames.length; s += 1) {
      sequence.push(...sceneFrames[s]);
      if (blend && s < sceneFrames.length - 1) {
        const dir = join(work, "frames", `t${String(s).padStart(3, "0")}`);
        mkdirSync(dir);
        const seconds = (gap.frames / fps).toFixed(4);
        const still = (file) => ["-loop", "1", "-framerate", String(fps), "-t", seconds, "-i", file];
        await runFfmpeg(ffmpeg, [...still(sceneFrames[s].at(-1)), ...still(sceneFrames[s + 1][0]), "-filter_complex", `[0:v][1:v]xfade=transition=${blend}:duration=${seconds}:offset=0,format=yuvj420p`, "-frames:v", String(gap.frames), "-q:v", "2", join(dir, "%04d.jpg")]);
        for (let i = 1; i <= gap.frames; i += 1) sequence.push(join(dir, `${String(i).padStart(4, "0")}.jpg`));
      }
    }
    const stills = join(work, "sequence");
    mkdirSync(stills);
    sequence.forEach((file, i) => renameSync(file, join(stills, `${String(i + 1).padStart(6, "0")}.jpg`)));
    const totalSeconds = (totalMs / 1000).toFixed(3);
    // The soundtrack: narration (each scene's starts later by one transition per scene before it), polished, then music under it.
    const filter = audioFilter(shiftForTransitions(audioParts, gap.ms));
    const framesInput = ["-framerate", String(fps), "-i", join(stills, "%06d.jpg")];
    const args = [...framesInput];
    let soundtrack = null;
    if (filter) {
      // Mix the narration into one soundtrack first. The filter is passed inline: newer ffmpeg versions dropped -filter_complex_script.
      soundtrack = join(work, "mix.wav");
      await runFfmpeg(ffmpeg, [...framesInput, ...audioFiles.flatMap((file) => ["-i", file]), "-filter_complex", filter.replaceAll("\n", ""), "-map", "[aout]", "-vn", "-ar", "48000", "-ac", "2", soundtrack]);
      if (polish) {
        const measured = parseLoudnorm(await measureWith(ffmpeg, ["-i", soundtrack, "-af", polishMeasureFilter(), "-f", "null", "-"]));
        if (measured) {
          const polished = join(work, "polished.wav");
          await runFfmpeg(ffmpeg, ["-i", soundtrack, "-af", polishApplyFilter(measured), "-ar", "48000", "-ac", "2", polished]);
          soundtrack = polished;
          log(`Narration levelled from ${measured.i.toFixed(1)} to about -16 LUFS.`);
        } else log("The narration is silent, so it was left as it is.");
      }
    }
    if (music) {
      const withMusic = join(work, "with-music.wav");
      const narration = soundtrack ? ["-i", soundtrack] : ["-f", "lavfi", "-t", totalSeconds, "-i", "anullsrc=r=48000:cl=stereo"];
      await runFfmpeg(ffmpeg, [...narration, "-stream_loop", "-1", "-i", music, "-filter_complex", musicFilter({ hasNarration: Boolean(soundtrack), durationMs: totalMs, volume: musicVolume }).replaceAll("\n", ""), "-map", "[aout]", "-ar", "48000", "-ac", "2", "-t", totalSeconds, withMusic]);
      soundtrack = withMusic;
      log(`Music added under the video at level ${musicVolume}.`);
    }
    if (soundtrack) args.push("-i", soundtrack, "-map", "0:v", "-map", "1:a", "-c:a", "aac", "-b:a", "160k");
    else args.push("-an");
    args.push("-vf", `scale=${WIDTH}:${HEIGHT}:force_original_aspect_ratio=decrease,pad=${WIDTH}:${HEIGHT}:(ow-iw)/2:(oh-ih)/2,format=yuv420p`, "-c:v", "libx264", "-crf", "18", "-r", String(fps), "-t", totalSeconds, "-movflags", "+faststart", out);
    onProgress({ done: totalFrames, total: totalFrames, scene: plan.length, scenes: plan.length, stage: "encoding" });
    await runFfmpeg(ffmpeg, args);
    const summary = { totalMs, frames: sequence.length, width: WIDTH, height: HEIGHT, transition: blend ? transition : "cut", scenes: plan.length, seconds: Math.round((Date.now() - started) / 1000) };
    log(`Wrote ${out} (${(totalMs / 1000).toFixed(1)} s, ${sequence.length} frames${blend ? `, ${transition} between scenes` : ""}) in ${summary.seconds} s.`);
    return summary;
  } finally {
    await browser.close();
    if (!keepFrames) rmSync(work, { recursive: true, force: true });
    else log(`Frames kept in ${work}`);
  }
}
