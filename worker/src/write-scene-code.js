// The write_scene_code job (task 50): one scene of the creator's own draft -> a designed version of it, written as code by a model and
// checked by the scene checker. The scene's ordinary layers are the facts: they were built by a scene run and passed the grounding
// checks, so the model may show exactly their words and numbers and no others. Nothing is written to the draft here: the result goes to
// the job row and the browser puts it on the scene (like a made voice), so a creator's edits made meanwhile are never overwritten.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { must } from "./data.js";
import { UserError } from "./limits.js";
import { writeSceneCode } from "./agent/scene-code.js";
import { decodeCode, encodeCode } from "../../shared/code-text.js";
import { cleanChangeRequest } from "../../shared/scene-code.js";
import { aspectOf } from "../../shared/image-size.js";
import { factsOfScene, hasSomethingToShow } from "../../shared/scene-facts.js";
import { TOUR_LIMITS, validateTour } from "../../shared/tour-schema.js";
import { styleBrief } from "../../shared/styles.js";
import { skillsBrief } from "./skills.js";
import { cuesBrief, cuesFromWords, heardMs } from "../../shared/narration-cues.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SCENE_KEY = /^[a-z0-9][a-z0-9_-]{0,39}$/;
/** Models the account's promotional credits cover: not sold through the AWS Marketplace. Claude and anything else is refused. */
const CREDIT_SAFE = /^(?:(?:us|global|eu|apac)\.)?(?:amazon|qwen|mistral|zai|deepseek|moonshotai|moonshot|minimax|nvidia|google|meta)\./;
const NEVER = /anthropic|claude|ai21|cohere|stability|writer|luma|twelvelabs/i;
export const DEFAULT_SECONDS = 10;

/** The text of the kit's API, which the model is shown. Read from the package next to the code (the build copies it) or from the repository. */
export function kitApiText() {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [process.env.KIT_API_FILE, join(process.env.LAMBDA_TASK_ROOT ?? "/var/task", "kit-api.md"), join(here, "..", "..", "video", "src", "kit", "API.md"), join(here, "kit-api.md")].filter(Boolean);
  for (const path of candidates) {
    try {
      return readFileSync(path, "utf8");
    } catch {
      // try the next place
    }
  }
  throw new Error("The design kit's description (kit-api.md) is missing from the worker package.");
}

/** How long the scene lasts, in seconds: its own length, its recording's, or ten, kept between 3 and 30. */
export function secondsOf(scene) {
  // What the viewer hears: the recording after its trim and cuts, so the animation is timed to the narration that plays.
  const ms = scene.duration_ms ?? heardMs(scene) ?? scene.recording?.duration_ms ?? DEFAULT_SECONDS * 1000;
  return Math.min(Math.max(Math.round(ms / 1000), 3), 30);
}

/** The phrases of a scene's narration with their times. Nothing when the scene has no recording or no transcript yet: it is timed by its length alone. */
export async function narrationCues(client, ownerId, scene) {
  const id = scene.recording?.id;
  if (typeof id !== "string" || !UUID.test(id)) return [];
  const row = must(await client.from("transcripts").select("words").eq("recording_id", id).eq("owner_id", ownerId).maybeSingle(), "load transcript");
  return cuesFromWords(row?.words, scene);
}

export async function writeSceneCodeJob({ client, storage, job, report, bedrock, sceneChecker, kitApi = null }) {
  const { tour_id: tourId, scene_key: sceneKey, change: rawChange } = job.input ?? {};
  if (typeof tourId !== "string" || !UUID.test(tourId) || typeof sceneKey !== "string" || !SCENE_KEY.test(sceneKey)) throw new UserError("Choose a scene of one of your tours.");
  let change = null;
  try {
    change = cleanChangeRequest(rawChange);
  } catch (error) {
    throw new UserError(error.message);
  }
  const modelId = process.env.SCENE_CODE_MODEL_ID;
  if (!modelId || !bedrock || !sceneChecker) throw new Error("The scene designer is not configured.");
  if (NEVER.test(modelId) || !CREDIT_SAFE.test(modelId)) throw new Error(`The scene designer refuses model ${modelId}: it is not on the list the account's credits cover.`);
  const draft = must(await client.from("tour_drafts").select("content").eq("tour_id", tourId).eq("owner_id", job.owner_id).maybeSingle(), "load draft");
  if (!draft) throw new UserError("That tour wasn't found.");
  const scenes = draft.content?.scenes ?? [];
  const scene = scenes.find((item) => item.key === sceneKey);
  if (!scene) throw new UserError("That scene isn't in the tour any more.");
  const others = scenes.filter((item) => item.key !== sceneKey && item.composition).length;
  if (others >= TOUR_LIMITS.maxCompositions) throw new UserError(`A tour can have at most ${TOUR_LIMITS.maxCompositions} designed scenes. Switch one back to the simple version first.`);
  // A change starts from the scene's designed version, with the facts and pictures it was made from. A first design starts from the scene's layers.
  let current = null;
  let facts;
  let pictures;
  if (change) {
    if (!scene.composition) throw new UserError("This scene has no designed version to change. Design it first.");
    try {
      current = decodeCode(scene.composition.source);
    } catch {
      throw new UserError("The designed version of this scene can't be read. Design it again.");
    }
    facts = structuredClone(scene.composition.facts ?? {});
    pictures = Object.entries(scene.composition.pictures ?? {}).map(([key, item]) => ({ key, asset: item.asset }));
  } else if (scene.plan) {
    // A scene made from a written idea: its plan (idea, skills, facts) is all there is. Nothing in it comes from a repository.
    facts = structuredClone(scene.plan.facts ?? {});
    // A picture of the project itself, copied into the tour when the film was made (its path names what it is).
    pictures = scene.plan.picture?.asset ? [{ key: scene.plan.picture.path, asset: scene.plan.picture.asset }] : [];
  } else {
    ({ facts, pictures } = factsOfScene(scene));
    if (!hasSomethingToShow(facts)) throw new UserError("This scene has no text to design yet. Add a headline or a line first.");
  }

  // The picture, if the scene has one: it must be this creator's own, and its size gives the aspect ratio the scene is laid out for.
  const images = {};
  const used = {};
  for (const picture of pictures.slice(0, 1)) {
    const row = must(await client.from("recordings").select("id,owner_id,kind,status").eq("id", picture.asset).maybeSingle(), "load picture");
    if (!row || row.owner_id !== job.owner_id || row.kind !== "image" || row.status !== "ready") continue;
    const bytes = await storage.get(`recordings/${row.owner_id}/${row.id}`);
    const aspect = aspectOf(bytes) ?? 1;
    images[picture.key] = { aspect };
    used[picture.key] = { asset: row.id, aspect };
  }
  if (facts.picture && !images[facts.picture.key]) delete facts.picture;

  const seconds = secondsOf(scene);
  // When the narrator says what (Amazon Transcribe for a recording, Amazon Polly for an AI voice), so things arrive as they are named.
  const cues = cuesBrief(await narrationCues(client, job.owner_id, scene));
  const index = scenes.findIndex((item) => item.key === sceneKey) + 1;
  await report(10, change ? "Changing the scene" : "Designing the scene");
  const result = await writeSceneCode({
    converse: bedrock,
    check: async (input) => {
      await report(30, "Checking the layout");
      return sceneChecker(input);
    },
    modelId,
    kitApi: kitApi ?? kitApiText(),
    purpose: scene.plan ? `Scene ${index} of ${scenes.length} of a film: "${scene.title}". ${scene.notes ? `What the narrator says over it: ${String(scene.notes).slice(0, 500)}` : ""}`.trim() : `Design this scene of a video about a code repository: "${facts.title}". ${scene.notes ? `What the narrator says over it: ${String(scene.notes).slice(0, 500)}` : ""}`.trim(),
    // A written-idea scene is a cinema scene: placed and moving pieces, the idea it was given, and the direction skills the director chose.
    cinema: Boolean(scene.plan),
    direction: scene.plan ? [scene.plan.metaphor ? `This scene is a picture of: ${scene.plan.metaphor}. Draw THAT, with props, a backdrop and a material. Do not turn it into a diagram of boxes.` : "", scene.plan.signature ? `The one move the viewer remembers (build the scene around it, and let it last most of the scene): ${scene.plan.signature}` : "", ...(Object.keys(images).length ? [`A real picture from the project is available as images[${JSON.stringify(Object.keys(images)[0])}]. Make it the hero: show it large in a Frame (h 560 to 720) with a slow push, and build the rest of the scene around it with props, a backdrop and a short caption. It is evidence of what the project looks like: do not say more about what it shows than the facts do.`] : []), `The idea for this scene: ${scene.plan.idea}`, skillsBrief(scene.plan.skills, { scope: "scene" })].filter(Boolean).join("\n\n") : "",
    facts,
    images,
    seconds,
    index,
    count: scenes.length,
    sampling: /kimi/.test(modelId) ? {} : { temperature: 0.2 },
    current,
    change,
    // The look of the whole video, so every designed scene belongs to it. The kit draws the colours and type; the writer composes.
    style: styleBrief(draft.content?.style),
    cues,
  });
  if (!result.ok) {
    // The last file the model wrote, so a layout the checker keeps refusing can be looked at (CloudWatch keeps it for the log's retention).
    console.error(JSON.stringify({ message: "Scene code refused", sceneKey, attempts: result.attempts, problems: (result.problems ?? []).slice(0, 3), code: String(result.code ?? "").slice(0, 7000) }));
    throw Object.assign(new UserError(`${change ? "The change" : "The designed version"} didn't pass the layout checks after ${result.attempts} tries (${String(result.problems[0] ?? "").slice(0, 160)}). Your scene is unchanged.`), { retryable: true });
  }
  // The code travels and is stored as base64: the data API's firewall refuses "../" and HTML-like tags, which every scene contains.
  const composition = { source: encodeCode(result.code), js: encodeCode(result.js), facts, ...(Object.keys(used).length ? { pictures: used } : {}), model: modelId };
  // The result must fit the tour format, or the browser could not save it.
  const fits = validateTour({ schema: 2, scenes: [{ key: "check", title: "check", notes: "", recording: null, diagram_id: null, highlights: [], composition }] });
  if (!fits.ok) throw new UserError(`The designed version is too large to keep (${fits.errors[0].message}). Your scene is unchanged.`);
  await report(95, "Saving");
  return { composition, attempts: result.attempts, input_tokens: result.inputTokens, output_tokens: result.outputTokens };
}
