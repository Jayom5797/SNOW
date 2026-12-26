// Designing the figure scenes of a freshly built video (task 50). A scene the outline calls a result, steps or stats scene has real
// figures to lay out, which is what a designed version is for. The creator asks for it once the scenes are built; each scene is then
// designed one after another (the server allows one design at a time) and the designed version is put on the scene in the draft.
import { TOUR_LIMITS } from "../../../shared/tour-schema.js";
import { resultFits, withDesign } from "./design.js";

/** Outline layouts that carry figures or stages worth a designed version. */
export const DESIGNABLE_LAYOUTS = ["result", "steps", "stats"];
const SAVE_TRIES = 4;

/** The key a scene gets when an outline is turned into a tour. */
export const sceneKeyOf = (index) => `scene-${index + 1}`;

/** The keys of the scenes of a tour draft that already have a designed version. */
export function designedKeysOf(content) {
  return new Set((content?.scenes ?? []).filter((scene) => scene.composition).map((scene) => scene.key));
}

/**
 * Which scenes can be designed now: the outline says they carry figures, they are built (in the tour), and they are not designed yet.
 * A tour holds at most `maxCompositions` designed scenes, so the list stops there.
 * @param {{scenes: Array<{layout: string}>}} outline
 * @param {Array<{status: string}>} states one per outline scene, from the scene builder
 * @param {Set<string>} designed keys of scenes that already have a designed version
 * @returns {number[]} outline indexes, in order
 */
export function designableIndexes(outline, states, designed) {
  const room = Math.max(0, TOUR_LIMITS.maxCompositions - designed.size);
  const list = [];
  outline.scenes.forEach((scene, index) => {
    if (list.length >= room) return;
    if (!DESIGNABLE_LAYOUTS.includes(scene.layout)) return;
    if (states[index]?.status !== "ready") return;
    if (designed.has(sceneKeyOf(index))) return;
    list.push(index);
  });
  return list;
}

/**
 * Puts a designed version on one scene of the saved draft. The draft is read again and checked for a change in between, because the
 * creator may be editing other scenes meanwhile; a scene that is gone or already designed is left alone.
 * @returns {Promise<{ok: true} | {ok: false, message: string}>}
 */
export async function applyDesign({ tourId, sceneKey, composition }, { backend }) {
  for (let attempt = 0; attempt < SAVE_TRIES; attempt += 1) {
    const draft = await backend.from("tour_drafts").select("id,revision,content").eq("tour_id", tourId).maybeSingle();
    if (draft.error || !draft.data) return { ok: false, message: "The tour's draft couldn't be read. Check your connection and try again." };
    const content = draft.data.content;
    if (!content.scenes.some((scene) => scene.key === sceneKey)) return { ok: false, message: "This scene is no longer in the tour." };
    const fits = resultFits(content, sceneKey, { composition });
    if (!fits.ok) return { ok: false, message: fits.message };
    const next = { ...content, scenes: content.scenes.map((scene) => (scene.key === sceneKey ? withDesign(scene, composition) : scene)) };
    const saved = await backend.from("tour_drafts").update({ content: next }).eq("id", draft.data.id).eq("revision", draft.data.revision).select("revision").maybeSingle();
    if (saved.data) return { ok: true };
    // Someone saved the draft first: read it again and retry.
  }
  return { ok: false, message: "The tour kept changing while the design was added. Try again." };
}
