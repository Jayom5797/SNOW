// Making a film from a written idea (no repository). The creator writes what it is about; a director plans the scenes (how many is its choice);
// the creator reads the plan; then each scene is written as code and put in a tour that lives in the creator's prompt workspace.
// Pure rules and the one request live here; the page and the builder hook call them.
import { PROMPT_MAX, treatmentToScenes } from "../../../shared/treatment.js";
import { validateTour } from "../../../shared/tour-schema.js";
import { tourSettingsFor } from "../../../shared/storyboard.js";

export { PROMPT_MAX };
export const PROMPT_MIN = 20;
export const FILM_LENGTHS = [
  { seconds: null, label: "Let the director choose" },
  { seconds: 20, label: "About 20 seconds" },
  { seconds: 45, label: "About 45 seconds" },
  { seconds: 75, label: "About 1 minute 15" },
  { seconds: 105, label: "About 1 minute 45" },
];
export const PROMPT_IDEAS = [
  { id: "explain", label: "Explain how something works", text: "Explain how a vaccine trains the immune system to recognise a virus, for curious teenagers." },
  { id: "launch", label: "Launch a product", text: "Introduce Plateful, a food delivery app. 92% of orders arrive on time and the average trip is 31 minutes. Show how an order travels from the customer to their door." },
  { id: "concept", label: "Teach an idea", text: "Teach what an API is to someone who has never programmed. Use a restaurant as the comparison and end with one thing to remember." },
];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Why a prompt cannot be sent, in plain words, or null. The server checks the same limits. */
export function whyNotPrompt(text) {
  const length = String(text ?? "").trim().length;
  if (length < PROMPT_MIN) return `Write at least ${PROMPT_MIN} characters about what the film is for.`;
  if (length > PROMPT_MAX) return `Keep it to ${PROMPT_MAX} characters. It is ${length}.`;
  return null;
}

/** Starts the director. Resolves { ok: true, id } or { ok: false, message }. */
export async function startDirect(apiFetch, { repositoryId, prompt, seconds = null, style = null }) {
  const answer = await apiFetch("/api/jobs", { method: "POST", body: { type: "run_agent", agent: "tour_builder", mode: "direct", repositoryId, goal: prompt.trim(), ...(seconds ? { seconds } : {}), ...(style ? { style } : {}) } });
  if (answer.ok && UUID.test(answer.data?.id ?? "")) return { ok: true, id: answer.data.id };
  return { ok: false, message: answer.data?.error ?? "The director couldn't be started. Try again in a moment." };
}

/** The plan the director proposed, in the form the page edits: the title, the style, and the scenes. Anything that is not a scene is dropped. */
export function planFromProposal(proposal) {
  const scenes = (Array.isArray(proposal?.scenes) ? proposal.scenes : []).map((scene) => ({
    seconds: Math.round(Number(scene?.seconds)) || 6,
    idea: String(scene?.idea ?? ""),
    narration: String(scene?.narration ?? ""),
    facts: scene?.facts && typeof scene.facts === "object" && !Array.isArray(scene.facts) ? scene.facts : { title: "" },
    skills: Array.isArray(scene?.skills) ? scene.skills.map(String) : [],
    // What the scene is a picture of, its one memorable move, and the repository picture it shows: all three reach the scene writer through the tour's plan.
    ...(typeof scene?.metaphor === "string" && scene.metaphor ? { metaphor: scene.metaphor } : {}),
    ...(typeof scene?.signature === "string" && scene.signature ? { signature: scene.signature } : {}),
    ...(typeof scene?.picture === "string" && scene.picture ? { picture: scene.picture } : {}),
  }));
  return { title: String(proposal?.title ?? ""), scenes, ...(proposal?.style ? { style: proposal.style } : {}) };
}

export const setNarration = (plan, index, narration) => ({ ...plan, scenes: plan.scenes.map((scene, i) => (i === index ? { ...scene, narration: String(narration).slice(0, 420) } : scene)) });
export const setSeconds = (plan, index, seconds) => ({ ...plan, scenes: plan.scenes.map((scene, i) => (i === index ? { ...scene, seconds: Math.min(Math.max(Math.round(Number(seconds)) || 4, 4), 20) } : scene)) });
export const setHeadline = (plan, index, title) => ({ ...plan, scenes: plan.scenes.map((scene, i) => (i === index ? { ...scene, facts: { ...scene.facts, title: String(title).slice(0, 60) } } : scene)) });
export function removeScene(plan, index) {
  if (plan.scenes.length <= 2 || !plan.scenes[index]) return plan;
  return { ...plan, scenes: plan.scenes.filter((_, i) => i !== index) };
}
export function moveScene(plan, from, to) {
  if (from === to || from < 0 || to < 0 || from >= plan.scenes.length || to >= plan.scenes.length) return plan;
  const scenes = [...plan.scenes];
  const [scene] = scenes.splice(from, 1);
  scenes.splice(to, 0, scene);
  return { ...plan, scenes };
}
export const totalSeconds = (plan) => plan.scenes.reduce((sum, scene) => sum + (Number(scene.seconds) || 0), 0);

/** Why the plan cannot be made into a film yet, or null. */
export function whyNotFilm(plan) {
  if (!plan.title.trim()) return "Give the film a name.";
  if (plan.scenes.length < 2) return "A film needs at least two scenes.";
  const empty = plan.scenes.findIndex((scene) => !String(scene.facts?.title ?? "").trim() || scene.narration.trim().length < 8 || scene.idea.trim().length < 20);
  if (empty >= 0) return `Scene ${empty + 1} needs a headline, something to say and an idea of what is seen.`;
  const content = contentOf(plan);
  const valid = validateTour(content);
  return valid.ok ? null : `The scenes can't be made into a tour: ${valid.errors[0].message}`;
}

/** The tour draft of a plan: one scene per planned scene (each with its plan and its narration), the style, and the finishing the style needs. */
export function contentOf(plan) {
  return { schema: 2, scenes: treatmentToScenes(plan), ...tourSettingsFor("lively", plan.style?.id), ...(plan.style ? { style: plan.style } : {}) };
}

/** What is remembered about a film that is being made, so the page can come back to it. */
const KEY = (jobId) => `snow.describe.${jobId}`;
export function rememberFilm(jobId, memory) {
  try {
    window.localStorage.setItem(KEY(jobId), JSON.stringify(memory));
  } catch {
    // Not remembered: the film is still made, the page just cannot come back to it by itself.
  }
}
export function recallFilm(jobId) {
  try {
    const value = JSON.parse(window.localStorage.getItem(KEY(jobId)) ?? "null");
    return value && UUID.test(value.tourId ?? "") && Number.isInteger(value.count) && value.count >= 2 ? value : null;
  } catch {
    return null;
  }
}

/** The states of a film's scenes from the saved draft: a scene with a designed version is "ready". */
export function statesOfDraft(content, count) {
  const byKey = new Map((content?.scenes ?? []).map((scene) => [scene.key, scene]));
  return Array.from({ length: count }, (_, i) => (byKey.get(`scene-${i + 1}`)?.composition ? "ready" : "waiting"));
}
