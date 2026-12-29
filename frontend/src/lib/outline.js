// The outline of a video, as the creator edits it, and what becomes of it once confirmed. Pure functions, no network: the page and the
// scene builder call these, and shared/storyboard.js (checkOutline) decides whether the result is allowed.
import { LAYOUTS, OUTLINE_LIMITS, STORYBOARD_LIMITS, checkOutline, storyboardToScenes, tourSettingsFor } from "../../../shared/storyboard.js";
import { TOUR_LIMITS } from "../../../shared/tour-schema.js";

export const LAYOUT_LABELS = { title: "Title", statement: "Statement", diagram: "Diagram", picture: "Picture", code: "Code", result: "Result", steps: "Steps", stats: "Figures", end: "End card" };
export const LAYOUT_HELP = {
  title: "The name, with a line under it",
  statement: "One idea in a few short lines",
  diagram: "How parts connect, lit box by box",
  picture: "A screenshot or scan from the repository",
  code: "Real lines of code on screen",
  result: "One case with its figure, beside a picture",
  steps: "Numbered cards for a pipeline or a list",
  stats: "Two to four big figures",
  end: "The name, a sentence, and where to go next",
};
export const LOOK_LABELS = { calm: "Calm: slow fades, gentle drift", lively: "Lively: a normal explainer", punchy: "Punchy: fast entrances, camera push" };
export const NEW_SCENE_PURPOSE = "Say what this scene should show or say.";

const copy = (outline) => ({ ...outline, scenes: outline.scenes.map((scene) => ({ ...scene })) });

/** The outline the helper proposed, in the form the editor changes. Anything it cannot read is dropped, not guessed. */
export function outlineFromProposal(proposal) {
  const checked = checkOutline(proposal);
  if (checked.ok) return checked.outline;
  // A proposal the checker rejects is still shown, so the creator can repair it: keep what is there.
  const scenes = Array.isArray(proposal?.scenes) ? proposal.scenes.filter((scene) => LAYOUTS.includes(scene?.layout)).map((scene) => ({ layout: scene.layout, seconds: Number(scene.seconds) || 4, purpose: String(scene.purpose ?? "") })) : [];
  return { title: String(proposal?.title ?? ""), look: proposal?.look ?? "lively", scenes, ...(proposal?.style ? { style: proposal.style } : {}) };
}

export const setTitle = (outline, title) => ({ ...outline, title: String(title).slice(0, STORYBOARD_LIMITS.titleLength) });
export const setLook = (outline, look) => ({ ...outline, look });

/** Changes one scene's layout, length or purpose. */
export function updateScene(outline, index, patch) {
  const next = copy(outline);
  const scene = next.scenes[index];
  if (!scene) return outline;
  if (patch.layout !== undefined && LAYOUTS.includes(patch.layout)) scene.layout = patch.layout;
  if (patch.seconds !== undefined) scene.seconds = Math.round(Number(patch.seconds)) || 0;
  if (patch.purpose !== undefined) scene.purpose = String(patch.purpose).slice(0, OUTLINE_LIMITS.purpose + 40);
  return next;
}

/** Moves a scene to a new place in the list. */
export function moveScene(outline, from, to) {
  if (from === to || from < 0 || to < 0 || from >= outline.scenes.length || to >= outline.scenes.length) return outline;
  const next = copy(outline);
  const [scene] = next.scenes.splice(from, 1);
  next.scenes.splice(to, 0, scene);
  return next;
}

export function removeScene(outline, index) {
  if (!outline.scenes[index] || outline.scenes.length <= 1) return outline;
  const next = copy(outline);
  next.scenes.splice(index, 1);
  return next;
}

/** A new scene goes before the end card, so the closing scene stays last. */
export function addScene(outline, layout = "statement") {
  if (outline.scenes.length >= OUTLINE_LIMITS.maxScenes) return outline;
  const next = copy(outline);
  const scene = { layout: LAYOUTS.includes(layout) ? layout : "statement", seconds: 5, purpose: NEW_SCENE_PURPOSE };
  const last = next.scenes.length - 1;
  next.scenes.splice(next.scenes[last]?.layout === "end" ? last : next.scenes.length, 0, scene);
  return next;
}

export const totalSeconds = (outline) => outline.scenes.reduce((sum, scene) => sum + (Number(scene.seconds) || 0), 0);

// ---- Before the scenes are built ---------------------------------------------------------------------------------------------------------
// Confirming the outline makes the tour at once, with one empty scene for each outline scene, so the creator can see the whole video
// taking shape and open the editor as soon as the builds are done. A scene that is still waiting is marked by its one layer.
export const BUILDING_KEY = "building";
export const isPlaceholder = (scene) => Array.isArray(scene?.layers) && scene.layers.length === 1 && scene.layers[0].key === BUILDING_KEY;

export function placeholderScenes(outline) {
  return outline.scenes.map((scene, index) => ({
    key: `scene-${index + 1}`,
    title: `${LAYOUT_LABELS[scene.layout]}: ${scene.purpose}`.slice(0, TOUR_LIMITS.titleLength),
    notes: "",
    recording: null,
    diagram_id: null,
    highlights: [],
    layers: [{ key: BUILDING_KEY, kind: "text", text: "Building this scene...", size: "medium", style: "glass", align: "center", x: 3000, y: 4500, w: 4000 }],
    duration_ms: Math.min(Math.max(scene.seconds, 1), 300) * 1000,
  }));
}

/** The tour's content before any scene is built: the placeholders and the look of the video. */
export const placeholderContent = (outline) => ({ schema: 2, scenes: placeholderScenes(outline), ...tourSettingsFor(outline.look, outline.style?.id), ...(outline.style ? { style: outline.style } : {}) });

// ---- When a scene has been built ---------------------------------------------------------------------------------------------------------
/**
 * One built scene as the tour scene that replaces its placeholder. `diagramId` and `diagramContent` are the library diagram made for it
 * (diagram scenes), `assetIds` the pictures copied into the tour by repository path. The scene is numbered by where it sits in the
 * video, so it can be built and put in place on its own. `highlight` lights a diagram box by box.
 */
export function builtToTourScene({ built, index, look, style = null, diagramId = null, assetIds = {}, highlight = null }) {
  const [scene] = storyboardToScenes({ look, ...(style ? { style } : {}), scenes: [built] }, [diagramId], assetIds, { offset: index });
  return highlight && diagramId ? highlight(scene) : scene;
}

/** The draft with the scene at `index` replaced. Everything else in the draft, including what the creator already changed, is kept. */
export function replaceScene(content, index, scene) {
  const scenes = Array.isArray(content?.scenes) ? content.scenes : [];
  const at = scenes.findIndex((item) => item.key === `scene-${index + 1}`);
  if (at < 0) return { ok: false, content };
  const next = [...scenes];
  // Never overwrite a scene the creator has already started to change: only an untouched placeholder is replaced.
  if (!isPlaceholder(next[at])) return { ok: false, content, kept: true };
  next[at] = scene;
  return { ok: true, content: { ...content, scenes: next } };
}

/** What the page shows for each scene while the builds run. */
export const SCENE_STATES = { waiting: "Waiting", building: "Building", ready: "Ready", failed: "Could not be built" };
export function summarize(states) {
  const count = (name) => states.filter((state) => state.status === name).length;
  return { ready: count("ready"), failed: count("failed"), building: count("building"), waiting: count("waiting"), total: states.length, finished: states.every((state) => state.status === "ready" || state.status === "failed") };
}
