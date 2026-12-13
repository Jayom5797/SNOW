// The steps of "Make a video", worked out from what exists. Nothing is stored for the flow itself: a plan is an agent run, an accepted plan is
// a tour, and a recorded scene is a scene with a recording. This only reads them and says where the person is.
export const MAKE_STEPS = [
  { id: "brief", label: "Brief" },
  { id: "plan", label: "Plan" },
  { id: "voice", label: "Voice" },
  { id: "share", label: "Share" },
];

/**
 * @param {object} facts
 * @param {string} facts.jobStatus     "queued", "running", "succeeded", "failed", "cancelled", ...
 * @param {boolean} facts.hasPlan      the helper proposed a storyboard
 * @param {"pending"|"accepted"|"rejected"|null} facts.decision  what was decided about it
 * @param {boolean} facts.hasTour      the accepted plan became a tour
 * @param {number} facts.recorded      scenes with a recording
 * @param {number} facts.total         scenes in the tour
 * @returns {{steps: {id: string, label: string, state: "done"|"current"|"todo"|"problem"}[], current: string}}
 */
export function makeProgress({ jobStatus, hasPlan, decision, hasTour, recorded = 0, total = 0 }) {
  const active = jobStatus === "queued" || jobStatus === "running";
  const stopped = jobStatus === "failed" || jobStatus === "cancelled";
  const rejected = decision === "rejected";
  const accepted = decision === "accepted" && hasTour;
  const allRecorded = accepted && total > 0 && recorded >= total;
  const states = {
    brief: "done",
    plan: accepted ? "done" : stopped || rejected || (!active && !hasPlan) ? "problem" : "current",
    voice: !accepted ? "todo" : allRecorded ? "done" : "current",
    share: !accepted ? "todo" : allRecorded ? "current" : "todo",
  };
  const current = states.plan !== "done" ? "plan" : states.voice !== "done" ? "voice" : "share";
  return { steps: MAKE_STEPS.map((step) => ({ ...step, state: states[step.id] })), current };
}

/** "3 of 5 scenes have your voice" and the like. */
export function voiceSummary(recorded, total) {
  if (total === 0) return "This tour has no scenes yet.";
  if (recorded === 0) return "No scene has your voice yet.";
  if (recorded >= total) return total === 1 ? "The scene has your voice." : `All ${total} scenes have your voice.`;
  return `${recorded} of ${total} scenes have your voice.`;
}

/** The scenes of a tour as the voice step lists them: its title, its script, and whether it has a recording. */
export function voiceScenes(content) {
  return (content?.scenes ?? []).map((scene, index) => ({
    key: scene.key,
    number: index + 1,
    title: scene.title || `Scene ${index + 1}`,
    script: (scene.notes ?? "").trim(),
    recorded: Boolean(scene.recording),
    voice: scene.voice?.name ?? null,
    seconds: scene.recording ? Math.round((scene.recording.duration_ms ?? 0) / 1000) : Math.round((scene.duration_ms ?? 0) / 1000),
  }));
}

/** Which scene to record next: the first one without a recording. */
export const nextToRecord = (scenes) => scenes.find((scene) => !scene.recorded) ?? null;
