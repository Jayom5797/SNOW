// Turns an accepted storyboard into a real tour: the diagrams first (pinned to the import the helper read, so
// their code references stay true), then the tour, then its scenes. Nothing is published, and every
// piece can be edited or deleted afterwards. If a step fails, what was made before it is cleaned up where
// that is safe, and the message says what happened.
import { storyboardToScenes, checkStoryboard } from "../../../shared/storyboard.js";
import { TOUR_LIMITS, validateTour } from "../../../shared/tour-schema.js";
import { backend } from "./backend.js";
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
  const made = [];
  const undo = async () => {
    if (made.length > 0) await backend.from("diagrams").delete().in("id", made);
  };
  for (const scene of storyboard.scenes) {
    if (scene.layout !== "diagram") {
      diagramIds.push(null);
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
  }

  // 2. The scenes, checked against the tour format before anything is saved.
  const content = { schema: 2, scenes: storyboardToScenes(storyboard, diagramIds) };
  const valid = validateTour(content);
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
  const draft = await backend.from("tour_drafts").select("id,revision").eq("tour_id", tourId).maybeSingle();
  const saved = draft.data ? await backend.from("tour_drafts").update({ content }).eq("id", draft.data.id).eq("revision", draft.data.revision).select("revision").maybeSingle() : null;
  if (!saved?.data) return { ok: false, tourId, message: "The tour was created, but its scenes couldn't be saved. Open it and add them again, or reject this suggestion and ask for a new one." };
  return { ok: true, tourId };
}
