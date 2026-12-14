#!/usr/bin/env node
// Turns a published tour into an MP4 video, on your own computer. No server, no cost.
//
//   node scripts/export-tour.mjs <share link> [--out tour.mp4] [--fps 24] [--hold 3] [--keep-frames] [--no-polish]
//                                [--transition cut|fade|dissolve|slide|zoom|wipe] [--transition-ms 500]
//                                [--music song.mp3] [--music-volume 0.3] [--workers 1]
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


import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { TRANSITIONS } from "../../exporter/src/export-plan.mjs";
import { ExportError, renderTour } from "../../exporter/src/render.mjs";
function parseArgs(argv) {
  const options = { fps: 24, hold: 3, keep: false, polish: true, transition: null, transitionMs: null, music: null, musicVolume: 0.3, workers: 1, out: null, link: null };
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
    else if (arg === "--workers") options.workers = Number(argv[++i]);
    else if (!arg.startsWith("--")) options.link = arg;
    else throw new Error(`Unknown option ${arg}`);
  }
  if (!options.link) throw new Error("Give the tour's share link, for example: node scripts/export-tour.mjs https://codetrail.amplify.app/t/0123456789ab");
  if (!(options.fps >= 1 && options.fps <= 60)) throw new Error("--fps must be from 1 to 60.");
  if (!(Number.isInteger(options.workers) && options.workers >= 1 && options.workers <= 6)) throw new Error("--workers must be a whole number from 1 to 6.");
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

const options = parseArgs(process.argv.slice(2));
const link = new URL(options.link);
const slug = link.pathname.split("/").filter(Boolean).pop();
if (!/^[0-9a-f]{12}$/.test(slug ?? "")) throw new Error("That does not look like a tour link (it should end in 12 letters and digits).");
const out = resolve(options.out ?? `${slug}.mp4`);
try {
  await renderTour({ siteUrl: link.origin, slug, out, chrome: { executablePath: findChrome() }, fps: options.fps, hold: options.hold, polish: options.polish, transition: options.transition, transitionMs: options.transitionMs, music: options.music, musicVolume: options.musicVolume, workers: options.workers, keepFrames: options.keep, log: (line) => console.log(line) });
} catch (error) {
  if (error instanceof ExportError) {
    console.error(error.message);
    process.exit(1);
  }
  throw error;
}
