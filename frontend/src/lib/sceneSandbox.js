// The editor's side of a designed scene (task 50): the pure rules for the sandboxed iframe that runs it. The scene's code is written by a model
// and never runs in this page. It runs in /scene-sandbox/index.html inside an iframe with `sandbox="allow-scripts"` and no allow-same-origin
// (so the frame has no cookies, no storage and no way into this page), under a Content-Security-Policy that allows no network. This page and the
// frame only talk by postMessage, and each side only listens to the other.
import { decodeCode } from "../../../shared/code-text.js";

/** The iframe's sandbox attribute. Never add allow-same-origin: with it the code could reach this page's cookies and session. */
export const SANDBOX_ATTRIBUTE = "allow-scripts";
/** The same policy again as the iframe's own `csp` attribute, so the browser enforces it on whatever the frame loads. */
export const FRAME_CSP = "default-src 'none'; script-src 'self' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src data:; media-src 'none'; connect-src 'none'; form-action 'none'; frame-src 'none'; object-src 'none'; worker-src 'none'; base-uri 'none'";
export const SANDBOX_URL = "/scene-sandbox/index.html";
export const FRAME_FPS = 30;
const MAX_PICTURE_BYTES = 5 * 1024 * 1024;

/** The frame of a designed scene at `ms` into it, kept inside its length. */
export function frameAt(ms, durationMs) {
  const last = Math.max(Math.round((durationMs / 1000) * FRAME_FPS) - 1, 0);
  return Math.min(Math.max(Math.round((Math.max(ms, 0) / 1000) * FRAME_FPS), 0), last);
}

/** Where a paused scene rests: far enough in that every entrance has finished (a scene must be settled by 80 percent of its length). */
export const POSTER_AT = 0.85;
/** The frame a scene shows when it is paused at its start: finished, so there is something to look at. */
export const posterFrame = (durationMs) => frameAt(durationMs * POSTER_AT, durationMs);
/**
 * The frame to show. A scene that is not playing and sits at its very start shows its finished frame (the same rule as an ordinary scene,
 * which is drawn settled); anything else follows the playhead, so scrubbing and playing show the motion.
 */
export function shownFrame({ ms, durationMs, poster = false }) {
  return poster && ms <= 150 ? posterFrame(durationMs) : frameAt(ms, durationMs);
}

/** What the page sends the frame so it can draw the scene: the compiled code, the facts, the pictures and the length. */
/** A transparent one pixel picture: stands in for a picture that is not there, so the code that draws it has something to read. */
export const BLANK_PICTURE = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
export function sceneMessage({ composition, pictures, durationMs, index = 1, count = 1, style = null }) {
  const images = {};
  for (const [name, item] of Object.entries(composition.pictures ?? {})) {
    const url = pictures?.[item.asset];
    // A picture that is not available (still loading, or it failed) is a blank one of the right proportions, never a hole: the scene's code
    // reads images[name].url, and a missing entry would stop it with an error.
    images[name] = { url: typeof url === "string" && url.startsWith("data:image/") ? url : BLANK_PICTURE, aspect: item.aspect };
  }
  return { type: "scene", scene: { js: decodeCode(composition.js), images, data: composition.facts ?? {}, frames: Math.max(Math.round((durationMs / 1000) * FRAME_FPS), 2), index, count, ...(style ? { style } : {}) } };
}

/** True for a message that came from the sandbox frame we made, in a shape we know. Anything else is ignored. */
export function isFrameMessage(event, frameWindow) {
  if (!frameWindow || event.source !== frameWindow) return false;
  const data = event.data;
  if (!data || typeof data !== "object") return false;
  if (data.type === "ready") return true;
  if (data.type === "drawn") return Number.isFinite(data.frame);
  if (data.type === "error") return typeof data.message === "string";
  return false;
}

/** A picture as a data address, which is what the opaque-origin frame can show. Resolves null for anything that is not a small image. */
export async function pictureAsDataUrl(url, fetchImpl = fetch, readerImpl = (blob) => new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(blob); })) {
  try {
    const response = await fetchImpl(url);
    if (!response.ok) return null;
    const blob = await response.blob();
    if (!blob.type.startsWith("image/") || blob.type.includes("svg") || blob.size > MAX_PICTURE_BYTES) return null;
    const result = await readerImpl(blob);
    return typeof result === "string" && result.startsWith("data:image/") ? result : null;
  } catch {
    return null;
  }
}
