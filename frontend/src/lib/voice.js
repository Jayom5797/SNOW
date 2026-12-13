// Making a voice for a scene: ask the API to start the job, follow it until it ends, and put the result on the scene.
// The pure part (what the scene looks like afterwards) is `withMadeVoice`; the rest talks to the server.
import { apiFetch } from "./api.js";
import { backend } from "./backend.js";
import { validateTour } from "../../../shared/tour-schema.js";

const POLL_MS = 1500;
const GIVE_UP_MS = 4 * 60 * 1000;

/**
 * The scene with a made voice on it: the new recording replaces the old one, the trim and the cuts and the highlights belonged to
 * the old recording's timing so they go, and the scene says its narration was made by a voice service.
 */
export function withMadeVoice(scene, result, voice) {
  const { trim: _trim, cuts: _cuts, annotations: _annotations, ...rest } = scene;
  return { ...rest, highlights: [], recording: { id: result.recording_id, duration_ms: result.duration_ms, kind: "audio" }, voice: { source: "ai", name: voice } };
}

/** The scene after the creator's own recording replaces a made voice: the label goes. */
export function withoutVoiceLabel(scene) {
  const { voice: _voice, ...rest } = scene;
  return rest;
}

/** Starts the job and waits for it. Resolves { ok: true, result } or { ok: false, message }. `onProgress(percent, message)` is optional. */
export async function makeVoice({ tourId, sceneKey, voice, script, onProgress }) {
  const started = await apiFetch("/api/jobs", { method: "POST", body: { type: "synthesize_scene", tourId, sceneKey, voice, ...(typeof script === "string" ? { script } : {}) } });
  if (!started.ok) return { ok: false, message: started.data?.error ?? "The voice couldn't be started. Try again." };
  const id = started.data.id;
  const began = Date.now();
  while (Date.now() - began < GIVE_UP_MS) {
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    const row = await backend.from("jobs").select("status,progress,message,error,result").eq("id", id).maybeSingle();
    if (row.error || !row.data) continue;
    const job = row.data;
    onProgress?.(job.progress ?? 0, job.message ?? "");
    if (job.status === "succeeded") return { ok: true, result: job.result };
    if (job.status === "failed" || job.status === "cancelled") return { ok: false, message: job.error ?? "The voice couldn't be made." };
  }
  return { ok: false, message: "The voice is taking longer than expected. Check back in a minute and try again." };
}

/**
 * Puts a made voice on a scene of a saved tour, without the studio open (used by the Make a video page). The draft is read, changed and
 * saved only if nobody saved it in between; one clash is retried.
 */
export async function attachVoiceToDraft({ tourId, sceneKey, result, voice }) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const row = await backend.from("tour_drafts").select("id,revision,content").eq("tour_id", tourId).maybeSingle();
    if (row.error || !row.data) return { ok: false, message: "The tour couldn't be loaded. Check your connection." };
    const content = { ...row.data.content, scenes: row.data.content.scenes.map((scene) => (scene.key === sceneKey ? withMadeVoice(scene, result, voice) : scene)) };
    const valid = validateTour(content);
    if (!valid.ok) return { ok: false, message: `The voice can't be put on this scene: ${valid.errors[0].message}` };
    const saved = await backend.from("tour_drafts").update({ content }).eq("id", row.data.id).eq("revision", row.data.revision).select("revision").maybeSingle();
    if (saved.data) return { ok: true };
  }
  return { ok: false, message: "The tour was changed somewhere else while the voice was being added. Open the tour and make the voice again." };
}
