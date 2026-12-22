// Draws a published tour as an MP4 with Remotion: the same React components the studio's Player shows (the video package), rendered
// frame by frame in a headless browser and encoded by Remotion's own ffmpeg. No page of the site is opened: the tour is read from the
// database, its narration and pictures are given as signed addresses, and the code is already inside the scenes.
import { must } from "./data.mjs";
import { ExportError } from "./render.mjs";
import { findHeadlessShell, machineFacts, pickBrowser, startByHand } from "./browser-ladder.mjs";
import { designedAssets, inlineDesignedPictures } from "./designed-pictures.mjs";

// A problem the person can read and act on (too long, no longer shared). Anything else is ours, and is shown as a generic failure.
export class RenderError extends ExportError {}

const BUNDLE = process.env.REMOTION_BUNDLE ?? "/opt/bundle";
const EXPORT_FPS = 30; // the same as the Player: motion looks smooth
const EXPORT_SCALE = 2 / 3; // the video is laid out at 1920 x 1080 and drawn at 1280 x 720: the same picture, 2.25 times fewer pixels to draw

/**
 * The longest video one export may draw, by what the video asks for. A Lambda run ends after 15 minutes, so the limit keeps the
 * drawing under about 10 minutes. Measured in the Lambda-like container (3008 MB, 2 CPUs, sample/remotion 23 and 24), a plain 15.8
 * second video drew at 5.9 frames a second, and with a moving backdrop, grain, glow, light sweep and push-in all on at 2.2 frames a
 * second. On a developer's computer the effects cost: darker corners, light sweep, push-in and glow about nothing; a backdrop or
 * grain 1.4 to 2.2 times; light motion blur a further 2.4 times (sample/remotion 15 and 16). The limits for blur are worked out from
 * those ratios and have not been measured in the container.
 */
export function renderLimit(fx = {}) {
  // The "depth" backdrop is plain shapes with no blur, so it does not slow the drawing the way the others do.
  const heavy = Boolean((fx.backdrop && fx.backdrop !== "depth") || fx.grain);
  if (fx.motion_blur === "strong") return { ms: 10_000, because: "strong motion blur" };
  if (fx.motion_blur === "light") return heavy ? { ms: 18_000, because: "motion blur with a moving backdrop or film grain" } : { ms: 30_000, because: "motion blur" };
  if (heavy) return { ms: 45_000, because: "a moving backdrop or film grain" };
  return { ms: 120_000, because: null };
}
/** Everything the video needs from the database and the bucket, as the video package's TourInput. */
export async function loadTourInput({ client, storage, slug, ownerId, video, fetchImpl = fetch, log = () => {} }) {
  const published = must(await client.rpc("get_published_tour", { p_slug: slug }), "load published tour");
  if (!published) throw new RenderError("This video is no longer shared, so it can't be exported.");
  // The export keeps each scene's designed version (code a model wrote). It runs in a sandboxed iframe with no network (video/src/DesignedSceneFrame.tsx).
  const need = video.mediaNeeds(published.content, { designed: true });
  const ids = [...need.recordings, ...need.assets];
  const urls = { voice: {}, pictures: {} };
  if (ids.length) {
    const rows = must(await client.from("recordings").select("id,owner_id,kind").in("id", ids), "load recordings");
    const byId = new Map(rows.map((row) => [row.id, row]));
    const sign = async (id) => {
      const row = byId.get(id);
      // Only files that belong to the person exporting. The version was made from their own rows, so this is a second check.
      if (!row || row.owner_id !== ownerId) return null;
      return storage.presignGet(`recordings/${row.owner_id}/${id}`);
    };
    for (const id of need.recordings) {
      const url = await sign(id);
      if (url) urls.voice[id] = url;
    }
    for (const id of need.assets) {
      const url = await sign(id);
      if (url) urls.pictures[id] = url;
    }
  }
  const input = video.publishedToInput({ title: published.title, content: published.content }, urls, { designed: true });
  // The sandbox has no network, so the pictures of designed scenes are downloaded here and handed over as data addresses.
  const wanted = designedAssets(input.scenes);
  if (wanted.length) input.designedPictures = await inlineDesignedPictures(wanted, urls.pictures, { fetchImpl, log });
  return input;
}

// Remotion's own Chrome Headless Shell is tried first. On Lambda it has timed out with no output, so the setups after it are the
// other ways to start a browser here. The first that opens is remembered for later exports on the same warm container, and logged,
// so the next release can name it in EXPORT_BROWSER and skip the ones that fail.
const GL = "swangle";
export const BROWSER_RUNGS = [
  { name: "headless-shell", chromiumOptions: { gl: GL } },
  { name: "headless-shell-single-process", chromiumOptions: { gl: GL, enableMultiProcessOnLinux: false } },
  { name: "headless-shell-swiftshader", chromiumOptions: { gl: "swiftshader", enableMultiProcessOnLinux: false } },
  { name: "sparticuz-chromium", chromiumOptions: { gl: GL, enableMultiProcessOnLinux: false }, browserExecutable: async () => (await import("@sparticuz/chromium")).default.executablePath() },
  { name: "sparticuz-chromium-new-headless", chromiumOptions: { gl: GL, enableMultiProcessOnLinux: false }, chromeMode: "chrome-for-testing", browserExecutable: async () => (await import("@sparticuz/chromium")).default.executablePath() },
];
let chosen = null;
export async function chooseBrowser(log) {
  if (chosen) return chosen;
  // A developer's computer points Remotion at its own browser; nothing to find out then.
  if (process.env.REMOTION_BROWSER_EXECUTABLE) return (chosen = { rung: { name: "own-browser" }, options: { browserExecutable: process.env.REMOTION_BROWSER_EXECUTABLE, chromiumOptions: { gl: GL } } });
  const { openBrowser } = await import("@remotion/renderer");
  const only = process.env.EXPORT_BROWSER;
  const rungs = only ? BROWSER_RUNGS.filter((rung) => rung.name === only) : BROWSER_RUNGS;
  const result = await pickBrowser({
    rungs: rungs.length ? rungs : BROWSER_RUNGS,
    open: (options) => openBrowser("chrome", { ...options, logLevel: "warn" }),
    log: (line) => log(line),
    onFirstFailure: async () => {
      log(JSON.stringify({ message: "Browser diagnosis", facts: machineFacts() }));
      const shell = findHeadlessShell();
      log(JSON.stringify({ message: "Browser started by hand", shell, result: shell ? await startByHand(shell) : "no headless shell found" }));
    },
  });
  return (chosen = result);
}
/**
 * @returns {Promise<{totalMs:number,width:number,height:number,frames:number,scenes:number,transition:string,seconds:number}>}
 */
export async function renderWithRemotion({ client, storage, slug, ownerId, out, maxMs, concurrency = 2, deadline = null, stopped = () => false, onProgress = () => {}, log = () => {} }) {
  const started = Date.now();
  const video = await import("./video-node.mjs");
  const { renderMedia, selectComposition, makeCancelSignal } = await import("@remotion/renderer");
  const input = await loadTourInput({ client, storage, slug, ownerId, video, log });
  if (input.scenes.length === 0) throw new RenderError("This video has no scenes.");
  const resolved = video.resolveVideo(input, { fps: EXPORT_FPS });
  const prepared = await video.prepareVideo(resolved, video.lighterHighlighter);
  const frames = video.videoFrames(prepared);
  const totalMs = Math.round((frames / prepared.fps) * 1000);
  const limit = renderLimit(prepared.fx);
  const allowed = Math.min(maxMs ?? Infinity, limit.ms);
  if (totalMs > allowed) throw new RenderError(`This video is ${Math.round(totalMs / 1000)} seconds long. With ${limit.because ?? "this video's settings"} the longest that can be exported is ${Math.round(allowed / 1000)} seconds. Shorten it, turn the effect off, or split it into two videos.`);
  const inputProps = { video: prepared };
  const picked = await chooseBrowser(log);
  const common = { serveUrl: BUNDLE, inputProps, ...picked.options, logLevel: "warn" };
  const composition = await selectComposition({ ...common, id: "TourVideo" });
  const { cancel, cancelSignal } = makeCancelSignal();
  let last = 0;
  try {
  await renderMedia({
    ...common,
    composition,
    codec: "h264",
    outputLocation: out,
    imageFormat: "jpeg",
    scale: EXPORT_SCALE,
    jpegQuality: 88,
    crf: 22,
    concurrency,
    timeoutInMilliseconds: 120_000,
    cancelSignal,
    onProgress: ({ renderedFrames, encodedFrames }) => {
      if (stopped() || (deadline && Date.now() > deadline)) cancel();
      // The browser draws, then ffmpeg encodes: report the slower of the two.
      const done = Math.min(renderedFrames, encodedFrames || renderedFrames);
      if (done - last >= 12 || done === frames) {
        last = done;
        onProgress({ done, total: frames, scenes: prepared.scenes.length });
      }
    },
  });
  } catch (error) {
    // A cancel by the person makes the renderer throw; that is not a failure.
    if (stopped()) throw Object.assign(new Error('The export was cancelled.'), { stopped: true });
    if (deadline && Date.now() > deadline) throw new RenderError('Drawing this video is taking longer than one export may take. Shorten it or split it into two videos.');
    throw error;
  }
  log(`remotion render: ${frames} frames, ${prepared.scenes.length} scenes, ${Math.round((Date.now() - started) / 1000)} s`);
  return { totalMs, width: Math.round(prepared.width * EXPORT_SCALE), height: Math.round(prepared.height * EXPORT_SCALE), frames, scenes: prepared.scenes.length, transition: prepared.transition.type, seconds: Math.round((Date.now() - started) / 1000) };
}
