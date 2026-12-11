// Importing a picture: what is allowed, and the upload. A picture rides the recordings routes
// (kind "image"), so it is stored, checked and published the same way a recording is.
import { saveRecording } from "./recordings.js";

export const PICTURE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
export const PICTURE_MAX_BYTES = 5 * 1024 * 1024;

/** Is this file one we can take? The server checks the real bytes again after the upload. */
export function checkPicture(file) {
  if (!file || typeof file.size !== "number") return { ok: false, message: "That isn't a file." };
  if (!PICTURE_TYPES.includes(file.type)) return { ok: false, message: "Use a PNG, JPG, WebP or GIF picture." };
  if (file.size < 1) return { ok: false, message: "That picture is empty." };
  if (file.size > PICTURE_MAX_BYTES) return { ok: false, message: "That picture is over 5 MB. Use a smaller one." };
  return { ok: true };
}

/** A readable description from a file name: "login-page_v2.png" becomes "login page v2". */
export function altFromName(name) {
  return String(name ?? "")
    .replace(/\.[a-z0-9]{2,5}$/i, "")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
}

/** Uploads a picture for a scene. Always resolves: { ok: true, id } or { ok: false, message }. */
export async function uploadPicture({ tourId, sceneKey, file }) {
  const checked = checkPicture(file);
  if (!checked.ok) return checked;
  const saved = await saveRecording({ tourId, sceneKey, blob: file, kind: "image", mime: file.type, durationMs: 0 });
  return saved.ok ? { ok: true, id: saved.recording.id } : saved;
}
