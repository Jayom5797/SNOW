// Turns an accepted storyboard into a real tour: the diagrams first (pinned to the import the helper read, so
// their code references stay true), then the tour, then its scenes. Nothing is published, and every
// piece can be edited or deleted afterwards. If a step fails, what was made before it is cleaned up where
// that is safe, and the message says what happened.
import { storyboardToScenes, checkStoryboard, tourSettingsFor } from "../../../shared/storyboard.js";
import { TOUR_LIMITS, validateTour } from "../../../shared/tour-schema.js";
import { apiFetch } from "./api.js";
import { backend } from "./backend.js";
import { highlightAllInScene } from "./highlightAll.js";
import { proposalToDiagram } from "./proposal.js";

/**
 * @param {{ repository_id: string, snapshot_id: string }} run
 * @param {object} proposal the stored storyboard (kind "storyboard")
 * @returns {Promise<{ok: true, tourId: string} | {ok: false, message: string, tourId?: string}>}
 */
export async function acceptStoryboard(run, proposal) {
  const checked = checkStoryboard(proposal);
  if (!checked.ok) return { ok: false, message: `This storyboard can't be turned into a tour: ${checked.problems[0]}` };
  const { storyboard } = checked;

  // 1. The diagrams.
  const diagramIds = [];
  const contents = []; // the diagram made for each scene, so its boxes can be highlighted one after another
  const withHighlights = (scenes) => scenes.map((scene, i) => (contents[i] ? highlightAllInScene(scene, contents[i]) : scene));
  const made = [];
  const undo = async () => {
    if (made.length > 0) await backend.from("diagrams").delete().in("id", made);
  };
  for (const scene of storyboard.scenes) {
    if (scene.layout !== "diagram") {
      diagramIds.push(null);
      contents.push(null);
      continue;
    }
    const converted = proposalToDiagram(scene.diagram);
    if (!converted.ok) {
      await undo();
      return { ok: false, message: converted.message };
    }
    const row = await backend.from("diagrams").insert({ repository_id: run.repository_id, snapshot_id: run.snapshot_id, name: converted.name, content: converted.content }).select("id").single();
    if (row.error) {
      await undo();
      return { ok: false, message: /too_many_diagrams|at most/i.test(row.error.message) ? "A repository can have at most 200 diagrams. Delete one you don't use." : "A diagram couldn't be added. Check your connection and try again." };
    }
    made.push(row.data.id);
    diagramIds.push(row.data.id);
    contents.push(converted.content);
  }

  // 2. The scenes, checked against the tour format before anything is saved (with stand-in ids for the pictures not made yet).
  const paths = [...new Set(storyboard.scenes.filter((scene) => scene.picture).map((scene) => scene.picture.path))];
  const standIns = Object.fromEntries(paths.map((path, i) => [path, `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`]));
  const valid = validateTour({ schema: 2, scenes: withHighlights(storyboardToScenes(storyboard, diagramIds, standIns)), ...tourSettingsFor(storyboard.look, storyboard.style?.id) });
  if (!valid.ok) {
    await undo();
    return { ok: false, message: `This storyboard can't be turned into a tour: ${valid.errors[0].message}` };
  }

  // 3. The tour, then its scenes.
  const title = storyboard.title.slice(0, TOUR_LIMITS.titleLength);
  const tour = await backend.rpc("create_tour", { p_repository_id: run.repository_id, p_title: title });
  if (tour.error) {
    await undo();
    return { ok: false, message: /too_many_tours|at most/i.test(String(tour.error.message)) ? "You have reached the limit of tours. Delete one you don't use." : "The tour couldn't be created. Check your connection and try again." };
  }
  const tourId = tour.data;
  // 3b. The repository pictures the plan uses are copied into the tour, one copy for each picture. One that cannot be copied is
  // left out and named in the message; the scene keeps its caption.
  const assetIds = {};
  const skipped = [];
  for (const path of paths) {
    const index = storyboard.scenes.findIndex((scene) => scene.picture?.path === path);
    const copied = await apiFetch("/api/recordings/from-snapshot", { method: "POST", body: { tourId, sceneKey: `scene-${index + 1}`, snapshotId: run.snapshot_id, path } });
    if (copied.ok) assetIds[path] = copied.data.id;
    else skipped.push(`${path.split("/").pop()}: ${copied.data?.error ?? "it could not be copied"}`);
  }
  const content = { schema: 2, scenes: withHighlights(storyboardToScenes(storyboard, diagramIds, assetIds)), ...tourSettingsFor(storyboard.look, storyboard.style?.id) };
  const draft = await backend.from("tour_drafts").select("id,revision").eq("tour_id", tourId).maybeSingle();
  const saved = draft.data ? await backend.from("tour_drafts").update({ content }).eq("id", draft.data.id).eq("revision", draft.data.revision).select("revision").maybeSingle() : null;
  if (!saved?.data) return { ok: false, tourId, message: "The tour was created, but its scenes couldn't be saved. Open it and add them again, or reject this suggestion and ask for a new one." };
  return { ok: true, tourId, ...(skipped.length ? { warning: `The tour was made, but ${skipped.length === 1 ? "one picture" : `${skipped.length} pictures`} could not be added (${skipped.join("; ")}). The scene keeps its caption.` } : {}) };
}
