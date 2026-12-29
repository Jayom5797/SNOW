// Building a video scene by scene, on the creator's side. The worker builds each scene in its own run and leaves it as a suggestion;
// this turns a finished one into a real tour scene: its diagram into the library, its picture into the tour, and the scene into the
// draft, in place of its placeholder. Dependencies are passed in, so the rules can be tested without a network.
import { validateTour } from "../../../shared/tour-schema.js";
import { highlightAllInScene } from "./highlightAll.js";
import { builtToTourScene, replaceScene } from "./outline.js";
import { proposalToDiagram } from "./proposal.js";

/** At most this many scenes are being built at once. The API allows more, but a few at a time keeps the AI service calm. */
export const BUILD_AT_ONCE = 3;
/**
 * A scene whose build failed is tried once more by itself before the person is told: the model's answers vary, and a second run often
 * passes the checks that the first one did not. The second failure is shown, with a button to try again.
 * @param {Record<string, boolean>|undefined} retried scenes that were already tried again
 * @param {number|string} index
 */
export const shouldRetryOnce = (retried, index) => !retried?.[String(index)];
const SAVE_TRIES = 5;

/**
 * What a scene's run says about it. A run that ended is judged by its suggestion first: a scene is ready when it left one, whatever else
 * happened. Otherwise the run's own reason is the message.
 * @returns {{status: "building" | "ready" | "failed", message?: string, scene?: object}}
 */
export function classifyRun({ job, run, suggestions }) {
  const built = (suggestions ?? []).find((item) => item.proposal?.kind === "built-scene" && item.status !== "rejected");
  if (built) return { status: "ready", scene: built.proposal.scene };
  if (!job || ["queued", "running"].includes(job.status)) return { status: "building" };
  if (job.status === "cancelled") return { status: "failed", message: "This scene was cancelled." };
  if (job.status === "failed") return { status: "failed", message: job.error || "This scene could not be built." };
  // The job itself finished: the run says why there is no scene.
  const reason = run?.error || run?.summary;
  return { status: "failed", message: reason ? String(reason).slice(0, 300) : "The helper finished without building this scene." };
}

/** Which scenes to start now: the ones still waiting, as many as there is room for beside those already building. */
export function nextToStart(states, limit = BUILD_AT_ONCE) {
  const building = states.filter((state) => state.status === "building").length;
  const room = Math.max(limit - building, 0);
  return states.flatMap((state, index) => (state.status === "waiting" ? [index] : [])).slice(0, room);
}

/**
 * Puts a finished scene into the tour.
 * @param {object} o
 * @param {string} o.tourId
 * @param {number} o.index  where the scene sits in the video, from 0
 * @param {object} o.built  the scene as the worker proposed it
 * @param {object} o.outline the confirmed outline (for the look)
 * @param {{repository_id: string, snapshot_id: string}} o.run
 * @param {{backend: object, apiFetch: Function}} deps
 * @returns {Promise<{ok: true, warning?: string, kept?: boolean} | {ok: false, message: string}>}
 */
export async function applyBuiltScene({ tourId, index, built, outline, run }, { backend, apiFetch }) {
  const made = [];
  const undo = async () => {
    if (made.length > 0) await backend.from("diagrams").delete().in("id", made);
  };
  // 1. The diagram, pinned to the import the helper read so its code references stay true.
  let diagramId = null;
  let diagramContent = null;
  if (built.layout === "diagram") {
    const converted = proposalToDiagram(built.diagram);
    if (!converted.ok) return { ok: false, message: converted.message };
    const row = await backend.from("diagrams").insert({ repository_id: run.repository_id, snapshot_id: run.snapshot_id, name: converted.name, content: converted.content }).select("id").single();
    if (row.error) return { ok: false, message: /too_many_diagrams|at most/i.test(row.error.message) ? "A repository can have at most 200 diagrams. Delete one you don't use." : "The diagram couldn't be added. Check your connection and try again." };
    made.push(row.data.id);
    diagramId = row.data.id;
    diagramContent = converted.content;
  }
  // 2. The picture, copied from the repository into the tour. One that cannot be copied is left out and named: the scene keeps its words.
  const assetIds = {};
  let warning;
  if (built.picture) {
    const copied = await apiFetch("/api/recordings/from-snapshot", { method: "POST", body: { tourId, sceneKey: `scene-${index + 1}`, snapshotId: run.snapshot_id, path: built.picture.path } });
    if (copied.ok) assetIds[built.picture.path] = copied.data.id;
    else warning = `${built.picture.path.split("/").pop()}: ${copied.data?.error ?? "it could not be copied"}. The scene keeps its words.`;
  }
  const scene = builtToTourScene({ built, index, look: outline.look, style: outline.style ?? null, diagramId, assetIds, highlight: diagramContent ? (item) => highlightAllInScene(item, diagramContent) : null });
  // 3. The scene into the draft, read again and checked for a change in between: the creator may be editing other scenes meanwhile.
  for (let attempt = 0; attempt < SAVE_TRIES; attempt += 1) {
    const draft = await backend.from("tour_drafts").select("id,revision,content").eq("tour_id", tourId).maybeSingle();
    if (draft.error || !draft.data) {
      await undo();
      return { ok: false, message: "The tour's draft couldn't be read. Check your connection and try again." };
    }
    const replaced = replaceScene(draft.data.content, index, scene);
    if (!replaced.ok) {
      await undo();
      // A scene the creator has already changed is theirs now. Say so, and leave it alone.
      return replaced.kept ? { ok: true, kept: true, warning: "This scene was changed in the editor while it was being built, so the built version was not put in." } : { ok: false, message: "This scene is no longer in the tour." };
    }
    const valid = validateTour(replaced.content);
    if (!valid.ok) {
      await undo();
      return { ok: false, message: `This scene can't be added: ${valid.errors[0].message}` };
    }
    const saved = await backend.from("tour_drafts").update({ content: replaced.content }).eq("id", draft.data.id).eq("revision", draft.data.revision).select("revision").maybeSingle();
    if (saved.data) return { ok: true, ...(warning ? { warning } : {}) };
    // Someone saved the draft first: read it again and retry.
  }
  await undo();
  return { ok: false, message: "The tour kept changing while this scene was added. Try building it again." };
}
