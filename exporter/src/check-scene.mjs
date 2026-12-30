// Checks a scene that a model wrote as code (task 50): reads its text, compiles it, draws it in the SceneCode composition at the settled
// frames, and turns what the kit's probe measured into plain sentences for the model. Used by the checker Lambda (during the worker's loop
// with the model) and by the local try-out script. The rules themselves are in shared/scene-code.js, which has its own unit tests.
import { codeProblems, extractCode, layoutProblems, numbersIn } from "../../shared/scene-code.js";

export const PROBE_PREFIX = "__SNOW_LAYOUT__";
/**
 * The browser that draws an untrusted scene gets no route out: every address that is not this machine goes to a proxy that is not there.
 * This is what stops a scene from navigating the page away, opening a window, or loading an image from an IP address, none of which the
 * page policy (SceneHost.tsx) can stop. Chrome never proxies loopback (the bundle's own server, and on Lambda the runtime API) or link-local
 * addresses, so those stay reachable: the checker therefore holds nothing worth taking (no credentials, only public repository text) and in
 * the cloud runs in a network with no route out at all (infra). Tested with a host name that points at this machine (exporter/test).
 */
export const JAIL_FLAGS = { "proxy-server": "http://127.0.0.1:9", "proxy-bypass-list": "127.0.0.1;localhost" };
/** Frames judged: 80 percent of the scene and its last frame. A scene must be settled by then. */
export function judgedFrames(frames) {
  const last = Math.max(frames - 1, 0);
  return [...new Set([Math.min(Math.floor(frames * 0.8), last), last])];
}

/** Reads a browser console line from the probe: "__SNOW_LAYOUT__<frame>:<json>". Returns null for any other line. */
export function parseProbeLine(text) {
  if (typeof text !== "string" || !text.startsWith(PROBE_PREFIX)) return null;
  const rest = text.slice(PROBE_PREFIX.length);
  const at = rest.indexOf(":");
  if (at < 1) return null;
  try {
    return { frame: Number(rest.slice(0, at)), report: JSON.parse(rest.slice(at + 1)) };
  } catch {
    return null;
  }
}

/** The layout problems of a scene from the measurements of its judged frames; each problem once, at most `limit`. */
export function layoutProblemsOf(layouts, frames, limit = 8) {
  const found = [];
  const judged = judgedFrames(frames).filter((frame) => layouts[frame]);
  if (judged.length === 0) return ["The layout could not be measured (the scene drew nothing)."];
  for (const frame of judged) for (const problem of layoutProblems(layouts[frame])) if (!found.includes(problem)) found.push(problem);
  return found.slice(0, limit);
}

/** esbuild's complaints as short sentences with line numbers. */
function compileMessages(errors) {
  return errors.slice(0, 5).map((error) => `Line ${error.location?.line ?? "?"}: ${String(error.text).slice(0, 200)}`);
}

/**
 * Reads the text of a scene, compiles it and draws it. The reading (shared/scene-code.js) is the first defence; the drawing is judged by
 * what the kit's probe measured.
 * @param {object} options
 * @param {string} options.code        the TSX file the model wrote
 * @param {object} options.facts       the facts the scene may show: every number and name on screen must come from here
 * @param {string[]} [options.keep]    text that may contain a long dash (a line quoted from the brief)
 * @param {Record<string,{url?:string,file?:string,aspect:number}>} [options.images]  pictures the scene may use, by repository path
 * @param {number} [options.frames]    scene length in frames at 30 fps
 * @param {string} options.serveUrl    the Remotion bundle (a folder or an address)
 * @param {object} [options.browser]   Remotion browser options (browserExecutable, chromiumOptions)
 * @param {boolean} [options.render]   false: only read and compile the code (fast, no browser)
 * @returns {Promise<{ ok: boolean, problems: string[], js: string|null, stage: "read"|"compile"|"render"|"done", logs: string[] }>}
 */
export async function checkScene(options) {
  const { code, facts = {}, images = {}, keep = [], frames = 300, render = true } = options;
  const read = codeProblems(code, { allowedNumbers: numbersIn(facts), keep, maxSeconds: Math.max(2, Math.floor(frames / 30)), imageAspects: Object.values(images ?? {}).map((item) => Number(item?.aspect)).filter((aspect) => aspect > 0) });
  if (read.length) return { ok: false, problems: read, js: null, stage: "read", logs: [] };
  const compiled = await compileScene(code);
  if (!compiled.js) return { ok: false, problems: compiled.problems, js: null, stage: "compile", logs: [] };
  if (!render) return { ok: true, problems: [], js: compiled.js, stage: "done", logs: [] };
  return drawScene({ ...options, js: compiled.js });
}

/** TSX to CommonJS JavaScript. Returns { js } or { problems } with line numbers. */
export async function compileScene(code) {
  const { transform } = await import("esbuild");
  try {
    const { code: js } = await transform(code, { loader: "tsx", format: "cjs", jsx: "automatic", target: "es2022", sourcemap: false, logLevel: "silent" });
    return { js, problems: [] };
  } catch (error) {
    return { js: null, problems: compileMessages(error.errors ?? [{ text: String(error.message ?? error) }]) };
  }
}

/**
 * Draws compiled scene code at the judged frames and returns what the browser said and what the probe measured. Does NOT read the text:
 * the tests call it directly with hostile code to prove the page itself holds, whatever the text check misses.
 */
export async function drawScene({ js, facts = {}, images = {}, frames = 300, serveUrl, browser = {}, index = 1, count = 1, timeoutMs = 30000, allow = [], jail = true, keepStill = null, unsafe = false }) {
  const { renderStill, selectComposition } = await import("@remotion/renderer");
  const logs = [];
  const layouts = {};
  const onBrowserLog = (log) => {
    const probe = parseProbeLine(log.text);
    if (probe) layouts[probe.frame] = probe.report;
    else logs.push(`${log.type}: ${String(log.text).slice(0, 300)}`);
  };
  const inputProps = { js, images, data: facts, frames, index, count, allow, ...(unsafe ? { unsafe: true } : {}) };
  const common = { serveUrl, inputProps, logLevel: "error", timeoutInMilliseconds: timeoutMs, ...browser, chromiumOptions: { ...browser.chromiumOptions, flags: { ...browser.chromiumOptions?.flags, ...(jail ? JAIL_FLAGS : {}) } } };
  let problems;
  try {
    const composition = await selectComposition({ ...common, id: "SceneCode", onBrowserLog });
    for (const frame of judgedFrames(frames)) {
      await renderStill({ ...common, composition, frame, imageFormat: "jpeg", jpegQuality: 40, scale: 0.25, output: `${process.env.TMPDIR ?? process.env.TEMP ?? "/tmp"}/scene-check-${process.pid}.jpg`, onBrowserLog });
    }
    // A developer asked for a look at the last frame, at a size a person can judge.
    if (keepStill) await renderStill({ ...common, composition, frame: Math.max(frames - 1, 0), imageFormat: "jpeg", jpegQuality: 85, scale: 0.7, output: keepStill, onBrowserLog });
    const errors = [...new Set(logs.filter((line) => line.startsWith("error:")).map((line) => line.slice(7)))].slice(0, 4);
    problems = errors.length ? [`The browser reported errors while drawing the scene: ${errors.join(" | ")}`] : layoutProblemsOf(layouts, frames);
  } catch (error) {
    const message = String(error?.message ?? error).replace(/\s+/g, " ").slice(0, 400);
    problems = [`The scene could not be drawn: ${message}`];
  }
  return { ok: problems.length === 0, problems, js, stage: problems.length ? "render" : "done", logs };
}
export { extractCode };
