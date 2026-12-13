// The studio's chat: a creator asks about the code, the helper answers with one diagram and a script, and the creator puts the answer on
// the scene being edited or into a new scene. These are the rules for what the chat remembers and what putting an answer does, without React.
import { TOUR_LIMITS, nextKey } from "../../../shared/tour-schema.js";

export const MAX_MESSAGES = 40;
export const QUESTION_MAX = 500;
const keyFor = (tourId) => `codetrail.chat.${tourId}`;

/** The conversation of one tour, as remembered on this device: [{ id, role: "user" | "bot", text?, jobId? }]. */
export function loadMessages(storage, tourId) {
  try {
    const list = JSON.parse(storage.getItem(keyFor(tourId)) ?? "[]");
    return Array.isArray(list) ? list.filter((item) => item && (item.role === "user" || item.role === "bot") && typeof item.id === "string").slice(-MAX_MESSAGES) : [];
  } catch {
    return [];
  }
}
export function saveMessages(storage, tourId, messages) {
  storage.setItem(keyFor(tourId), JSON.stringify(messages.slice(-MAX_MESSAGES)));
}
export const clearMessages = (storage, tourId) => storage.removeItem(keyFor(tourId));

/** The question as it will be sent: trimmed, or null when it is empty or too long. */
export function cleanQuestion(text) {
  const question = String(text ?? "").replace(/\s+/g, " ").trim();
  return question && question.length <= QUESTION_MAX ? question : null;
}

/**
 * Puts the answer on a scene: the scene shows the new diagram (and must confirm it again), and takes the script as its notes. A scene that already
 * has notes keeps them unless `replaceNotes` is true, so nothing the creator wrote is lost by a click.
 * @returns {{ ok: true, content: object, notesKept: boolean } | { ok: false, message: string }}
 */
export function putOnScene(content, sceneKey, { diagramId, script = "" }, { replaceNotes = false } = {}) {
  const scene = content?.scenes?.find((item) => item.key === sceneKey);
  if (!scene) return { ok: false, message: "That scene isn't in the tour any more." };
  const hadNotes = Boolean(String(scene.notes ?? "").trim());
  const takeScript = Boolean(script) && (!hadNotes || replaceNotes);
  const next = { ...scene, diagram_id: diagramId, confirmed_revision: null, ...(takeScript ? { notes: script.slice(0, TOUR_LIMITS.notesLength) } : {}) };
  return { ok: true, content: { ...content, scenes: content.scenes.map((item) => (item.key === sceneKey ? next : item)) }, notesKept: Boolean(script) && !takeScript };
}

/** Adds the answer as a new scene at the end. */
export function addAsScene(content, { diagramId, title, script = "" }) {
  const scenes = content?.scenes ?? [];
  if (scenes.length >= TOUR_LIMITS.maxScenes) return { ok: false, message: `A tour can have up to ${TOUR_LIMITS.maxScenes} scenes.` };
  const key = nextKey("scene", scenes.map((item) => item.key));
  const scene = { key, title: String(title ?? "").slice(0, TOUR_LIMITS.titleLength) || `Scene ${scenes.length + 1}`, notes: script.slice(0, TOUR_LIMITS.notesLength), recording: null, diagram_id: diagramId, highlights: [] };
  return { ok: true, key, content: { ...content, scenes: [...scenes, scene] } };
}