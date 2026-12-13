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

// ---- Moving between the steps ---------------------------------------------------------------------------------------------------------
// Each step of a plan that is under way is its own view, at /make/<job>?step=plan|voice|share. The brief is the page before the job.

export const STEP_IDS = MAKE_STEPS.map((step) => step.id);

/** Which steps can be opened now. The brief and the plan always can; voice and share need the accepted plan's tour. */
export const reachableSteps = ({ hasTour }) => ({ brief: true, plan: true, voice: Boolean(hasTour), share: Boolean(hasTour) });

/**
 * The step to show: the one asked for in the address when it can be opened, otherwise the one the work is at. A step that cannot be
 * opened yet (voice before the plan is accepted) falls back to the current one, so a pasted link never shows an empty page.
 */
export function resolveStep(requested, progress, { hasTour }) {
  const can = reachableSteps({ hasTour });
  if (requested === "plan" || requested === "voice" || requested === "share") return can[requested] ? requested : progress.current;
  return progress.current === "brief" ? "plan" : progress.current;
}

/** The address of a step of a job. `auto` keeps "make the whole video for me" on the address. */
export function stepAddress(jobId, step, { auto = false } = {}) {
  const params = new URLSearchParams();
  if (auto) params.set("auto", "1");
  if (step) params.set("step", step);
  const query = params.toString();
  return `/make/${jobId}${query ? `?${query}` : ""}`;
}

/** The step before and after `step` among plan, voice and share, or null at the ends. */
export function neighbours(step) {
  const order = ["plan", "voice", "share"];
  const at = order.indexOf(step);
  return { previous: at > 0 ? order[at - 1] : null, next: at >= 0 && at < order.length - 1 ? order[at + 1] : null };
}

export const STEP_TITLES = { plan: "The plan", voice: "The voice", share: "Watch and share" };

/** The lengths a person can ask for, in seconds. `null` leaves it to the helper. */
export const LENGTHS = [
  { seconds: null, label: "Let the helper choose" },
  { seconds: 10, label: "About 10 seconds" },
  { seconds: 30, label: "About 30 seconds" },
  { seconds: 60, label: "About 1 minute" },
  { seconds: 90, label: "About 1 minute 30" },
];

/** Starting points for a brief. They are plain sentences the person can change; nothing in them claims anything about their code. */
export const BRIEF_IDEAS = [
  { id: "pitch", label: "A quick pitch", text: "A short pitch that says what this project does and who it is for. Three scenes: the name, the main idea, and where to find it." },
  { id: "walkthrough", label: "A walkthrough for new teammates", text: "A walkthrough for a new teammate: what the main parts of the code are, how a request moves through them, and where to start reading." },
  { id: "demo", label: "A demo for judges", text: "A demo for hackathon judges: the problem, how this project solves it, how it is built, and why it is worth a look." },
];
