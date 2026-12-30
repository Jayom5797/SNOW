// The treatment of a film made from a written idea (no repository): what the director plans before any scene is written.
//
//   { title, principal, scenes: [ { seconds, idea, metaphor, signature, narration, facts, skills } ] }
//
// `principal` is the ONE direction skill whose visual language the whole film speaks (its materials, its way of moving); it comes first in every
// scene's skills, followed by at most two others for that scene. `metaphor` is the thing the scene is a PICTURE of (a lantern, a boat crossing a
// bay), and `signature` is the one move the viewer remembers, taken from the principal skill. They are what stops a film from being a row of
// labelled boxes.
//
// The number of scenes is the director's choice, from what the creator wrote and how long it should be. `idea` is what the viewer SEES and in
// what order (for the scene writer, not for the screen). `narration` is what the narrator says. `facts` is everything the scene may show: the
// scene writer may show these words and numbers and no others. The same rules as for a film made from code apply to figures: a number that is
// not in the creator's own words is not allowed (small counts and ordinals up to ten are), because nothing here has been looked up.
import { TOUR_LIMITS } from "./tour-schema.js";

export const TREATMENT_LIMITS = { minScenes: 2, maxScenes: 9, minSeconds: 4, maxSeconds: 20, maxTotalSeconds: 150, title: 70, idea: TOUR_LIMITS.planIdeaLength, minIdea: 20, narration: 420, minNarration: 8, factTitle: 60, metaphor: 200, minMetaphor: 8, signature: 200, minSignature: 8, skills: TOUR_LIMITS.maxPlanSkills, wordsPerSecond: 3.1 };
export const PROMPT_MAX = 4000;
const SKILL_ID = /^snow-[a-z0-9-]{1,60}$/;
const DASH = /[\u2013\u2014]/;
const PLACEHOLDER = /\b(?:tbd|todo|lorem|ipsum|placeholder|coming soon|to be determined|n\/a)\b/i;
const clean = (value) => String(value ?? "").replace(/\s+/g, " ").trim();

const digitsIn = (text) => String(text ?? "").match(/\d+(?:\.\d+)?/g) ?? [];
/** Every string and number inside a value, flattened, for scanning. */
function leaves(value, out = []) {
  if (typeof value === "string" || typeof value === "number") out.push(String(value));
  else if (Array.isArray(value)) value.forEach((item) => leaves(item, out));
  else if (value && typeof value === "object") Object.values(value).forEach((item) => leaves(item, out));
  return out;
}
/** The numbers a treatment may show: the ones in the creator's words, and whole numbers up to ten (counts and ordinals). */
function allowedNumber(number, promptNumbers) {
  if (promptNumbers.has(number)) return true;
  return /^\d{1,2}$/.test(number) && Number(number) <= 10;
}

/**
 * Checks a treatment the director wrote.
 * @param {object} input
 * @param {object} options
 * @param {string} options.prompt  the creator's own words (the only source of figures)
 * @param {number|null} [options.maxSeconds]  the length the creator asked for, if any
 * @param {string[]|null} [options.skillIds]  the ids in the skill index (null: only the shape of an id is checked)
 * @returns {{ok: true, treatment: object} | {ok: false, problems: string[]}}
 */
export function checkTreatment(input, { prompt, maxSeconds = null, skillIds = null, pictures = null } = {}) {
  const L = TREATMENT_LIMITS;
  const problems = [];
  const title = clean(input?.title);
  if (!title || title.length > L.title) problems.push(`title must be 1 to ${L.title} characters.`);
  const source = Array.isArray(input?.scenes) ? input.scenes : [];
  if (source.length < L.minScenes || source.length > L.maxScenes) problems.push(`Give ${L.minScenes} to ${L.maxScenes} scenes, as many as the material needs (there are ${source.length}).`);
  const promptNumbers = new Set(digitsIn(prompt));
  const known = skillIds ? new Set(skillIds) : null;
  const principal = clean(input?.principal);
  if (known && !principal) problems.push(`Name the "principal" skill: the one direction whose visual language the whole film speaks.`);
  if (principal && (!SKILL_ID.test(principal) || (known && !known.has(principal)))) problems.push(`principal: "${principal.slice(0, 60)}" is not a skill in the list.`)
  const scenes = [];
  const usedPictures = new Set();
  let total = 0;
  source.slice(0, L.maxScenes).forEach((scene, index) => {
    const where = `scene ${index + 1}`;
    const seconds = Math.round(Number(scene?.seconds));
    if (!Number.isFinite(seconds) || seconds < L.minSeconds || seconds > L.maxSeconds) problems.push(`${where}: seconds must be from ${L.minSeconds} to ${L.maxSeconds}.`);
    const idea = clean(scene?.idea);
    if (idea.length < L.minIdea || idea.length > L.idea) problems.push(`${where}: idea must be ${L.minIdea} to ${L.idea} characters: what the viewer sees, in order (it has ${idea.length}).`);
    const narration = clean(scene?.narration);
    if (narration.length < L.minNarration || narration.length > L.narration) problems.push(`${where}: narration must be ${L.minNarration} to ${L.narration} characters (it has ${narration.length}).`);
    else if (Number.isFinite(seconds)) {
      const words = narration.split(" ").length;
      const most = Math.floor(seconds * L.wordsPerSecond);
      if (words > most) problems.push(`${where}: the narration has ${words} words but ${seconds} seconds fits about ${most}. Cut it to ${most} words or give the scene more seconds.`);
    }
    const metaphor = clean(scene?.metaphor);
    if (metaphor.length < L.minMetaphor || metaphor.length > L.metaphor) problems.push(`${where}: metaphor must be ${L.minMetaphor} to ${L.metaphor} characters: the object or place this scene is a picture of (for example "a lantern swinging over a dark bay"), not a diagram (it has ${metaphor.length}).`);
    const signature = clean(scene?.signature);
    if (signature.length < L.minSignature || signature.length > L.signature) problems.push(`${where}: signature must be ${L.minSignature} to ${L.signature} characters: the one move the viewer remembers, taken from the principal skill (it has ${signature.length}).`);
    // A picture of the project itself, only from the repository's own list, each once, at most three in a film.
    const picture = typeof scene?.picture === "string" ? scene.picture.trim() : "";
    if (picture) {
      if (!pictures || !pictures.includes(picture)) problems.push(`${where}: picture "${picture.slice(0, 80)}" is not one of the repository's pictures. Use a path from the list, or leave "picture" out.`);
      else if (usedPictures.has(picture)) problems.push(`${where}: the picture "${picture.slice(0, 80)}" is already used in another scene.`);
      usedPictures.add(picture);
      if (usedPictures.size > 3) problems.push(`${where}: at most 3 scenes may show a repository picture.`);
    }
    const facts = scene?.facts;
    if (!facts || typeof facts !== "object" || Array.isArray(facts)) problems.push(`${where}: facts must be an object holding everything the scene may show, with a "title".`);
    else {
      const factTitle = clean(facts.title);
      if (!factTitle || factTitle.length > L.factTitle) problems.push(`${where}: facts.title must be 1 to ${L.factTitle} characters.`);
      if (JSON.stringify(facts).length > 3500) problems.push(`${where}: the facts are too long (at most 3500 characters). Keep to what the scene shows.`);
    }
    const extra = Array.isArray(scene?.skills) ? scene.skills.map(String) : [];
    const skills = [...new Set([...(principal ? [principal] : []), ...extra])].slice(0, L.skills);
    if (skills.length < 1 || skills.length > L.skills) problems.push(`${where}: choose 1 to ${L.skills} skills from the list.`);
    for (const id of skills) if (!SKILL_ID.test(id) || (known && !known.has(id))) problems.push(`${where}: "${String(id).slice(0, 60)}" is not a skill in the list.`);
    // Words and figures that will be shown or spoken.
    const shown = [narration, metaphor, signature, ...leaves(facts)];
    if (shown.some((text) => DASH.test(text))) problems.push(`${where}: do not use long dashes in the narration or the facts. Use a comma, a colon or a full stop.`);
    if (shown.some((text) => PLACEHOLDER.test(text))) problems.push(`${where}: no placeholder words (TBD, N/A, lorem, coming soon).`);
    const invented = [...new Set(shown.flatMap(digitsIn))].filter((number) => !allowedNumber(number, promptNumbers));
    if (invented.length) problems.push(`${where}: these figures are not in the creator's words: ${invented.slice(0, 6).join(", ")}. Use only figures the creator wrote; otherwise describe the idea without a number.`);
    if (Number.isFinite(seconds)) total += seconds;
    scenes.push({ seconds, idea, metaphor, signature, ...(picture ? { picture } : {}), narration, facts: facts && typeof facts === "object" && !Array.isArray(facts) ? facts : {}, skills });
  });
  const limit = Math.min(L.maxTotalSeconds, maxSeconds ?? L.maxTotalSeconds);
  if (total > limit) problems.push(`The scenes add up to ${total} seconds. Keep the whole film to ${limit} seconds or less.`);
  // The film's own look, designed by the director (optional; the worker clamps every value, see styleFromLook).
  const look = input?.look && typeof input.look === "object" && !Array.isArray(input.look) && JSON.stringify(input.look).length <= 3500 ? input.look : null;
  if (problems.length) return { ok: false, problems };
  return { ok: true, treatment: { title, ...(principal ? { principal } : {}), scenes, ...(look ? { look } : {}) } };
}

/** The tour scenes of a treatment: each carries its plan and its narration as notes, and plays for its length. Pure; the page puts them in a draft. */
export function treatmentToScenes(treatment) {
  return treatment.scenes.map((scene, index) => ({
    key: `scene-${index + 1}`,
    title: clean(scene.facts?.title ?? `Scene ${index + 1}`).slice(0, TOUR_LIMITS.titleLength),
    notes: scene.narration,
    recording: null,
    diagram_id: null,
    highlights: [],
    layers: [],
    duration_ms: Math.min(Math.max(Math.round(scene.seconds) * 1000, TOUR_LIMITS.minSilentMs), TOUR_LIMITS.maxSceneMs),
    plan: { idea: scene.idea, skills: scene.skills, facts: scene.facts, ...(scene.metaphor ? { metaphor: scene.metaphor } : {}), ...(scene.signature ? { signature: scene.signature } : {}), ...(scene.picture ? { picture: { path: scene.picture } } : {}) },
  }));
}
