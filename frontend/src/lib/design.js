// Designing a scene as code (task 50): ask the API to start the job, follow it until it ends, and put the result on the scene.
// The pure part (what the scene looks like afterwards) is `withDesign` and `withoutDesign`; the rest talks to the server. Like a made voice,
// the result is applied to the draft the creator has open, so edits made while the model worked are kept.
import { apiFetch } from "./api.js";
import { backend } from "./backend.js";
import { MAX_CHANGE_CHARS, cleanChangeRequest } from "../../../shared/scene-code.js";
import { TOUR_LIMITS, validateTour } from "../../../shared/tour-schema.js";
export { MAX_CHANGE_CHARS };

const POLL_MS = 2000;
const GIVE_UP_MS = 6 * 60 * 1000;

/** The scene with its designed version. The ordinary layers stay, as the version drawn wherever the sandbox is not available. */
export function withDesign(scene, composition) {
  return { ...scene, composition };
}

/** The scene back to its simple version: the designed one goes, the layers were never touched. */
export function withoutDesign(scene) {
  const { composition: _composition, ...rest } = scene;
  return rest;
}

/** How many scenes of the tour are designed, not counting `exceptKey`. */
export function designedCount(content, exceptKey = null) {
  return (content?.scenes ?? []).filter((scene) => scene.composition && scene.key !== exceptKey).length;
}

/** Why a scene cannot be designed now, or null. The server checks the same things; this only saves a round trip. */
export function whyNotDesignable(content, scene) {
  if (!scene) return "Choose a scene first.";
  // A scene made from a written idea carries its plan instead of layers.
  if ((!Array.isArray(scene.layers) || scene.layers.length === 0) && !scene.plan) return "This scene has no text or picture to design yet. Build it first.";
  if (designedCount(content, scene.key) >= TOUR_LIMITS.maxCompositions) return `A tour can have at most ${TOUR_LIMITS.maxCompositions} designed scenes. Switch one back to the simple version first.`;
  return null;
}

/** Whether a finished job's result may be put on the scene: it must fit the tour format. */
export function resultFits(content, sceneKey, result) {
  if (!result?.composition) return { ok: false, message: "The designer returned nothing to put on the scene." };
  const next = { ...content, scenes: content.scenes.map((scene) => (scene.key === sceneKey ? withDesign(scene, result.composition) : scene)) };
  const valid = validateTour(next);
  return valid.ok ? { ok: true } : { ok: false, message: `The designed version can't be put on this scene: ${valid.errors[0].message}` };
}

/** Why a change request cannot be sent, in plain words, or null when it can. Only a scene that has a designed version can be changed. */
export function whyNotChangeable(scene, text) {
  if (!scene?.composition) return "Design this scene first, then you can ask for changes.";
  try {
    cleanChangeRequest(text);
  } catch (error) {
    return error.message;
  }
  return null;
}

/**
 * Starts the job and waits for it. Resolves { ok: true, result } or { ok: false, message }. `onProgress(percent, message)` is optional.
 * With `change` (what the creator wants different, in their own words) the scene's designed version is changed instead of made again.
 */
export async function designScene({ tourId, sceneKey, change, onProgress }) {
  const started = await apiFetch("/api/jobs", { method: "POST", body: { type: "write_scene_code", tourId, sceneKey, ...(change !== undefined ? { change } : {}) } });
  if (!started.ok) return { ok: false, message: started.data?.error ?? "The design couldn't be started. Try again." };
  const id = started.data.id;
  const began = Date.now();
  while (Date.now() - began < GIVE_UP_MS) {
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    const row = await backend.from("jobs").select("status,progress,message,error,result").eq("id", id).maybeSingle();
    if (row.error || !row.data) continue;
    const job = row.data;
    onProgress?.(job.progress ?? 0, job.message ?? "");
    if (job.status === "succeeded") return { ok: true, result: job.result };
    if (job.status === "failed" || job.status === "cancelled") return { ok: false, message: job.error ?? "The scene couldn't be designed." };
  }
  return { ok: false, message: "The design is taking longer than expected. Your scene is unchanged. Try again in a minute." };
}
