import { Router } from "express";
import { parseRepositoryUrl } from "../lib/github-url.js";
import { MAX_SCRIPT_CHARS, isVoice } from "../lib/voices.js";
import { checkStyleRequest } from "../lib/style-request.js";
import { runExportLocally } from "../lib/local-export.js";
import { runJobLocally } from "../lib/local-worker.js";
import { localPathFor, presignGet, putObject, usesS3 } from "../lib/storage.js";
import { requireUser, sendDataError } from "../middleware/auth.middleware.js";

export const jobsRouter = Router();

const MAX_ACTIVE_JOBS = 2;
const MAX_JOBS_PER_DAY = 20;
// A job that has been queued or running for longer than this no longer blocks new ones.
const ACTIVE_WINDOW_MS = 30 * 60 * 1000;

// Starts an import. The job row is created as the signed-in user (so it belongs to them),
// then a small trigger file is written to storage. That file only carries the job id: the
// worker reads the job's type and input from the database row, never from the file.
jobsRouter.post("/jobs", requireUser, async (request, response) => {
  const { type, url } = request.body ?? {};
  if (type === "transcribe_scene") return startTranscription(request, response);
  if (type === "run_agent") return startAgent(request, response);
  if (type === "synthesize_scene") return startVoice(request, response);
  if (type === "write_scene_code") return startDesign(request, response);
  if (type === "export_video") return startExport(request, response);
  if (type === "delete_account") return startAccountDeletion(request, response);
  if (type !== "import_repo") {
    response.status(400).json({ error: "That kind of job isn't supported." });
    return;
  }
  const repository = parseRepositoryUrl(url);
  if (!repository) {
    response.status(400).json({ error: "Enter a GitHub repository address, like https://github.com/owner/name." });
    return;
  }

  const db = request.db;
  const active = await db
    .from("jobs")
    .select("id", { count: "exact", head: true })
    .in("status", ["queued", "running"])
    .gte("created_at", new Date(Date.now() - ACTIVE_WINDOW_MS).toISOString());
  if (active.error) return sendDataError(response, active.error);
  if ((active.count ?? 0) >= MAX_ACTIVE_JOBS) {
    response.status(429).json({ error: "Two imports are already running. Wait for one to finish." });
    return;
  }
  const today = await db
    .from("jobs")
    .select("id", { count: "exact", head: true })
    .gte("created_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
  if (today.error) return sendDataError(response, today.error);
  if ((today.count ?? 0) >= MAX_JOBS_PER_DAY) {
    response.status(429).json({ error: `You've started ${MAX_JOBS_PER_DAY} imports today, which is the daily limit. Try again tomorrow.` });
    return;
  }

  const created = await db
    .from("jobs")
    .insert({ type, input: { url: `https://github.com/${repository.owner}/${repository.name}`, owner: repository.owner, name: repository.name } })
    .select("id")
    .single();
  if (created.error) return sendDataError(response, created.error);
  const jobId = created.data.id;

  try {
    if (usesS3()) await putObject(`jobs/${jobId}.json`, JSON.stringify({ jobId }));
    else runJobLocally(jobId);
  } catch (error) {
    console.error("Could not start the worker:", error);
    // Cancelling is the one change a user may make to their own job, and it keeps the
    // job from sitting in "queued" forever.
    await db.from("jobs").update({ status: "cancelled" }).eq("id", jobId);
    response.status(502).json({ error: "The import couldn't be started. Try again in a moment." });
    return;
  }
  response.status(202).json({ id: jobId });
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_ACTIVE_TRANSCRIPTIONS = 3;
const MAX_TRANSCRIPTIONS_PER_DAY = 100;

// Starts the written transcript of one saved recording. Same shape as an import: a job row as
// the user, then the trigger file. The worker takes the recording id from the row.
async function startTranscription(request, response) {
  const recordingId = request.body?.recordingId;
  if (typeof recordingId !== "string" || !UUID.test(recordingId)) {
    response.status(400).json({ error: "Choose a saved recording to transcribe." });
    return;
  }
  const db = request.db;
  const recording = await db.from("recordings").select("id,status").eq("id", recordingId).maybeSingle();
  if (recording.error) return sendDataError(response, recording.error);
  if (!recording.data) {
    response.status(404).json({ error: "That recording wasn't found." });
    return;
  }
  if (recording.data.status !== "ready") {
    response.status(409).json({ error: "That recording hasn't finished uploading." });
    return;
  }
  const active = await db
    .from("jobs")
    .select("id", { count: "exact", head: true })
    .eq("type", "transcribe_scene")
    .in("status", ["queued", "running"])
    .gte("created_at", new Date(Date.now() - ACTIVE_WINDOW_MS).toISOString());
  if (active.error) return sendDataError(response, active.error);
  if ((active.count ?? 0) >= MAX_ACTIVE_TRANSCRIPTIONS) {
    response.status(429).json({ error: "Three transcripts are already being written. Wait for one to finish." });
    return;
  }
  const today = await db
    .from("jobs")
    .select("id", { count: "exact", head: true })
    .eq("type", "transcribe_scene")
    .gte("created_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
  if (today.error) return sendDataError(response, today.error);
  if ((today.count ?? 0) >= MAX_TRANSCRIPTIONS_PER_DAY) {
    response.status(429).json({ error: `You've started ${MAX_TRANSCRIPTIONS_PER_DAY} transcripts today, which is the daily limit. Try again tomorrow.` });
    return;
  }
  const created = await db.from("jobs").insert({ type: "transcribe_scene", input: { recording_id: recordingId } }).select("id").single();
  if (created.error) return sendDataError(response, created.error);
  const jobId = created.data.id;
  try {
    if (usesS3()) await putObject(`jobs/${jobId}.json`, JSON.stringify({ jobId }));
    else runJobLocally(jobId);
  } catch (error) {
    console.error("Could not start the worker:", error);
    await db.from("jobs").update({ status: "cancelled" }).eq("id", jobId);
    response.status(502).json({ error: "The transcript couldn't be started. Try again in a moment." });
    return;
  }
  response.status(202).json({ id: jobId });
}

const MAX_ACTIVE_AGENT_RUNS = 1;
const MAX_AGENT_RUNS_PER_DAY = 30;
// A video made scene by scene starts one small run for each scene, several at a time, so those are counted on their own.
const MAX_ACTIVE_SCENE_RUNS = 6;
const MAX_SCENE_RUNS_PER_DAY = 80;
const AGENT_MODES = ["storyboard", "chat", "outline", "scene", "direct", "story"];
// A story sends the creator's answers with the job. Only their shape and size are checked here; the worker checks them again.
const STORY_AUDIENCES = ["family", "recruiter", "developers"];
const storyOf = (value) => {
  const answers = value?.answers;
  if (!answers || typeof answers !== "object" || Array.isArray(answers) || !STORY_AUDIENCES.includes(value.audience)) return null;
  const entries = Object.entries(answers);
  if (!entries.length || entries.length > 12 || entries.some(([key, text]) => key.length > 20 || typeof text !== "string" || text.length > 600)) return null;
  return { answers: Object.fromEntries(entries), audience: value.audience };
};
// A film planned from the creator's own words (no repository is read) may be described at more length than a brief about code.
const DIRECT_PROMPT_MAX = 4000;
const OUTLINE_BYTES = 24 * 1024;
const AGENT_GOAL_MAX = 500;
const STORYBOARD_GOAL_MAX = 800;
const AGENTS = ["tour_builder"];

// Starts one agent run over one imported repository. The agent can only read the code and
// propose; the worker takes the repository and goal from the job row.
async function startAgent(request, response) {
  const { agent, repositoryId, goal: rawGoal, mode, seconds, outline, index, style } = request.body ?? {};
  const goal = typeof rawGoal === "string" ? rawGoal.trim() : "";
  if (mode !== undefined && !AGENT_MODES.includes(mode)) {
    response.status(400).json({ error: "That kind of agent run isn't supported." });
    return;
  }
  const video = mode === "storyboard" || mode === "outline" || mode === "scene";
  const goalMax = mode === "direct" ? DIRECT_PROMPT_MAX : video ? STORYBOARD_GOAL_MAX : AGENT_GOAL_MAX;
  // A storyboard may ask for a short video (the first-video walk asks for 10 seconds).
  if (seconds !== undefined && ((mode !== "storyboard" && mode !== "outline" && mode !== "direct") || !Number.isInteger(seconds) || seconds < 6 || seconds > 90)) {
    response.status(400).json({ error: "The length of a video is a whole number of seconds from 6 to 90." });
    return;
  }
  if (!AGENTS.includes(agent)) {
    response.status(400).json({ error: "That kind of agent isn't supported." });
    return;
  }
  if (typeof repositoryId !== "string" || !UUID.test(repositoryId)) {
    response.status(400).json({ error: "Choose one of your imported repositories." });
    return;
  }
  if (!goal || goal.length > goalMax) {
    response.status(400).json({ error: video ? `Describe the video in 1 to ${goalMax} characters.` : `Describe what the tour should explain, in 1 to ${goalMax} characters.` });
    return;
  }
  // A scene is built from the outline the creator confirmed. Only its shape is checked here; the worker checks every field again.
  if (mode === "scene") {
    const scenes = Array.isArray(outline?.scenes) ? outline.scenes : null;
    if (!scenes || scenes.length < 3 || scenes.length > 10 || Buffer.byteLength(JSON.stringify(outline)) > OUTLINE_BYTES) {
      response.status(400).json({ error: "The outline of the video is missing or not valid." });
      return;
    }
    if (!Number.isInteger(index) || index < 0 || index >= scenes.length) {
      response.status(400).json({ error: "Choose a scene that is in the outline." });
      return;
    }
  } else if (outline !== undefined || index !== undefined) {
    response.status(400).json({ error: "An outline is only sent to build a scene." });
    return;
  }
  // The look of the video is asked for with the outline only (a scene is built in the look its outline carries).
  const styleRequest = checkStyleRequest(style);
  if (!styleRequest.ok || (styleRequest.request && mode !== "outline" && mode !== "direct")) {
    response.status(400).json({ error: styleRequest.ok ? "A style is only chosen when the outline is started." : styleRequest.message });
    return;
  }
  const story = mode === "story" ? storyOf(request.body.story) : null;
  if (mode === "story" && !story) {
    response.status(400).json({ error: "Answer the questions first, then ask for the script." });
    return;
  }
  const db = request.db;
  const repository = await db.from("repositories").select("id").eq("id", repositoryId).maybeSingle();
  if (repository.error) return sendDataError(response, repository.error);
  if (!repository.data) {
    response.status(404).json({ error: "That repository wasn't found." });
    return;
  }
  const snapshot = await db.from("snapshots").select("id", { count: "exact", head: true }).eq("repository_id", repositoryId).eq("status", "ready");
  if (snapshot.error) return sendDataError(response, snapshot.error);
  if ((snapshot.count ?? 0) === 0) {
    response.status(409).json({ error: "That repository has no finished import yet." });
    return;
  }
  // The day's agent runs, counted here: a run of the scene-by-scene builder starts one small run for every scene, several at a time, so
  // those are counted on their own and do not use up the one-run-at-a-time rule of the others.
  const recent = await db
    .from("jobs")
    .select("id,status,input,created_at")
    .eq("type", "run_agent")
    .gte("created_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
    .limit(500);
  if (recent.error) return sendDataError(response, recent.error);
  const isScene = mode === "scene";
  const same = (recent.data ?? []).filter((row) => (row.input?.mode === "scene") === isScene);
  const since = Date.now() - ACTIVE_WINDOW_MS;
  const running = same.filter((row) => ["queued", "running"].includes(row.status) && new Date(row.created_at).getTime() >= since).length;
  if (running >= (isScene ? MAX_ACTIVE_SCENE_RUNS : MAX_ACTIVE_AGENT_RUNS)) {
    response.status(429).json({ error: isScene ? "Scenes are already being built. Wait for some to finish." : "An agent run is already going. Wait for it to finish." });
    return;
  }
  const dayLimit = isScene ? MAX_SCENE_RUNS_PER_DAY : MAX_AGENT_RUNS_PER_DAY;
  if (same.length >= dayLimit) {
    response.status(429).json({ error: `You've started ${dayLimit} ${isScene ? "scene builds" : "agent runs"} today, which is the daily limit. Try again tomorrow.` });
    return;
  }
  const created = await db.from("jobs").insert({ type: "run_agent", input: { agent, repository_id: repositoryId, goal, ...(AGENT_MODES.includes(mode) ? { mode } : {}), ...(seconds !== undefined ? { seconds } : {}), ...(styleRequest.request ? { style: styleRequest.request } : {}), ...(mode === "scene" ? { outline, index } : {}), ...(story ? { story } : {}) } }).select("id").single();
  if (created.error) return sendDataError(response, created.error);
  const jobId = created.data.id;
  try {
    if (usesS3()) await putObject(`jobs/${jobId}.json`, JSON.stringify({ jobId }));
    else runJobLocally(jobId);
  } catch (error) {
    console.error("Could not start the worker:", error);
    await db.from("jobs").update({ status: "cancelled" }).eq("id", jobId);
    response.status(502).json({ error: "The agent run couldn't be started. Try again in a moment." });
    return;
  }
  response.status(202).json({ id: jobId });
}

const MAX_ACTIVE_VOICES = 2;
const MAX_VOICES_PER_DAY = 60;
const SCENE_KEY = /^[a-z0-9][a-z0-9_-]{0,39}$/;
// The most designed scenes a tour may hold (shared/tour-schema.js, TOUR_LIMITS.maxCompositions: the deployed API is built from backend/ alone).
const MAX_DESIGNED_SCENES = 10;
// The longest "change this scene" request (shared/scene-code.js, MAX_CHANGE_CHARS: the deployed API is built from backend/ alone).
const MAX_CHANGE_CHARS = 300;

// Starts a made voice for one scene: its script (the scene's notes in the creator's draft) is read aloud by a speech service.
// The worker reads the script from the draft itself, so only the tour, the scene and a voice from the list travel in the job.
async function startVoice(request, response) {
  const { tourId, sceneKey, voice, script: sentScript } = request.body ?? {};
  if (typeof tourId !== "string" || !UUID.test(tourId) || typeof sceneKey !== "string" || !SCENE_KEY.test(sceneKey)) {
    response.status(400).json({ error: "Choose a scene of one of your tours." });
    return;
  }
  if (sentScript !== undefined && typeof sentScript !== "string") {
    response.status(400).json({ error: "The script must be text." });
    return;
  }
  if (!isVoice(voice)) {
    response.status(400).json({ error: "Choose one of the voices in the list." });
    return;
  }
  const db = request.db;
  const draft = await db.from("tour_drafts").select("id,content").eq("tour_id", tourId).maybeSingle();
  if (draft.error) return sendDataError(response, draft.error);
  const scene = draft.data?.content?.scenes?.find((item) => item.key === sceneKey);
  if (!scene) {
    response.status(404).json({ error: "That scene wasn't found." });
    return;
  }
  // The page sends the script it shows, because the draft saves a moment after typing. It is the creator's own text either way.
  // eslint-disable-next-line no-control-regex
  const script = String(sentScript ?? scene.notes ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
  if (!script) {
    response.status(409).json({ error: "This scene has no script yet. Write what the voice should say first." });
    return;
  }
  if (script.length > MAX_SCRIPT_CHARS) {
    response.status(400).json({ error: `The script is ${script.length} characters. A made voice can read at most ${MAX_SCRIPT_CHARS}. Shorten it.` });
    return;
  }
  const active = await db
    .from("jobs")
    .select("id", { count: "exact", head: true })
    .eq("type", "synthesize_scene")
    .in("status", ["queued", "running"])
    .gte("created_at", new Date(Date.now() - ACTIVE_WINDOW_MS).toISOString());
  if (active.error) return sendDataError(response, active.error);
  if ((active.count ?? 0) >= MAX_ACTIVE_VOICES) {
    response.status(429).json({ error: "Two voices are already being made. Wait for one to finish." });
    return;
  }
  const today = await db
    .from("jobs")
    .select("id", { count: "exact", head: true })
    .eq("type", "synthesize_scene")
    .gte("created_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
  if (today.error) return sendDataError(response, today.error);
  if ((today.count ?? 0) >= MAX_VOICES_PER_DAY) {
    response.status(429).json({ error: `You've made ${MAX_VOICES_PER_DAY} voices today, which is the daily limit. Try again tomorrow.` });
    return;
  }
  const created = await db.from("jobs").insert({ type: "synthesize_scene", input: { tour_id: tourId, scene_key: sceneKey, voice, script } }).select("id").single();
  if (created.error) return sendDataError(response, created.error);
  const jobId = created.data.id;
  try {
    if (usesS3()) await putObject(`jobs/${jobId}.json`, JSON.stringify({ jobId }));
    else runJobLocally(jobId);
  } catch (error) {
    console.error("Could not start the worker:", error);
    await db.from("jobs").update({ status: "cancelled" }).eq("id", jobId);
    response.status(502).json({ error: "The voice couldn't be started. Try again in a moment." });
    return;
  }
  response.status(202).json({ id: jobId });
}

// ---- Designing a scene as code (task 50) -------------------------------------------------------------------------------------------------
// A model writes one built scene as a Remotion scene from the scene's own facts and a checker measures it (worker/src/write-scene-code.js).
// Each run costs a few cents of Bedrock (open models the account's credits cover) and some checker time, so it is limited like the voices:
// one at a time, and a number a day. Only the tour and the scene travel in the job; the worker reads the scene from the creator's draft.
const MAX_ACTIVE_DESIGNS = 3;
const MAX_DESIGNS_PER_DAY = 80;
async function startDesign(request, response) {
  const { tourId, sceneKey, change: sentChange } = request.body ?? {};
  if (typeof tourId !== "string" || !UUID.test(tourId) || typeof sceneKey !== "string" || !SCENE_KEY.test(sceneKey)) {
    response.status(400).json({ error: "Choose a scene of one of your tours." });
    return;
  }
  // A change to a designed scene: what the creator wants different, in their own words. The worker cleans it again; the same rules are checked here
  // first so a bad request fails before a job exists.
  let change;
  if (sentChange !== undefined && sentChange !== null) {
    // eslint-disable-next-line no-control-regex
    change = typeof sentChange === "string" ? sentChange.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim() : null;
    if (change === null) {
      response.status(400).json({ error: "The change must be written as text." });
      return;
    }
    if (change.length === 0) {
      response.status(400).json({ error: "Write what should change." });
      return;
    }
    if (change.length > MAX_CHANGE_CHARS) {
      response.status(400).json({ error: `Keep the change to ${MAX_CHANGE_CHARS} characters. It is ${change.length}.` });
      return;
    }
  }
  const db = request.db;
  const draft = await db.from("tour_drafts").select("id,content").eq("tour_id", tourId).maybeSingle();
  if (draft.error) return sendDataError(response, draft.error);
  const scene = draft.data?.content?.scenes?.find((item) => item.key === sceneKey);
  if (!scene) {
    response.status(404).json({ error: "That scene wasn't found." });
    return;
  }
  if (change !== undefined && !scene.composition) {
    response.status(409).json({ error: "This scene has no designed version to change. Design it first." });
    return;
  }
  // A scene made from a written idea has a plan (its idea and facts) instead of layers.
  if ((!Array.isArray(scene.layers) || scene.layers.length === 0) && !scene.plan) {
    response.status(409).json({ error: "This scene has no text or picture to design yet. Build it first, then design it." });
    return;
  }
  const designed = (draft.data.content.scenes ?? []).filter((item) => item.key !== sceneKey && item.composition).length;
  if (designed >= MAX_DESIGNED_SCENES) {
    response.status(409).json({ error: `A tour can have at most ${MAX_DESIGNED_SCENES} designed scenes. Switch one back to the simple version first.` });
    return;
  }
  const active = await db
    .from("jobs")
    .select("id", { count: "exact", head: true })
    .eq("type", "write_scene_code")
    .in("status", ["queued", "running"])
    .gte("created_at", new Date(Date.now() - ACTIVE_WINDOW_MS).toISOString());
  if (active.error) return sendDataError(response, active.error);
  if ((active.count ?? 0) >= MAX_ACTIVE_DESIGNS) {
    response.status(429).json({ error: "A scene is already being designed. Wait for it to finish." });
    return;
  }
  const today = await db
    .from("jobs")
    .select("id", { count: "exact", head: true })
    .eq("type", "write_scene_code")
    .gte("created_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
  if (today.error) return sendDataError(response, today.error);
  if ((today.count ?? 0) >= MAX_DESIGNS_PER_DAY) {
    response.status(429).json({ error: `You've designed ${MAX_DESIGNS_PER_DAY} scenes today, which is the daily limit. Try again tomorrow.` });
    return;
  }
  const created = await db.from("jobs").insert({ type: "write_scene_code", input: { tour_id: tourId, scene_key: sceneKey, ...(change !== undefined ? { change } : {}) } }).select("id").single();
  if (created.error) return sendDataError(response, created.error);
  const jobId = created.data.id;
  try {
    if (usesS3()) await putObject(`jobs/${jobId}.json`, JSON.stringify({ jobId }));
    else runJobLocally(jobId);
  } catch (error) {
    console.error("Could not start the worker:", error);
    await db.from("jobs").update({ status: "cancelled" }).eq("id", jobId);
    response.status(502).json({ error: "The design couldn't be started. Try again in a moment." });
    return;
  }
  response.status(202).json({ id: jobId });
}
// ---- Deleting the signed-in person's account -------------------------------------------------------------------------------------------------
// The browser cannot delete a user, so the worker does it: it removes everything the person owns (rows and stored files) and then their
// sign-in account. The request must carry the phrase the page makes the person type; the job row is made as the user, so it is theirs.
export const DELETE_PHRASE = "DELETE MY ACCOUNT";
async function startAccountDeletion(request, response) {
  if (request.body?.confirm !== DELETE_PHRASE) {
    response.status(400).json({ error: `Type ${DELETE_PHRASE} to confirm.` });
    return;
  }
  const db = request.db;
  const active = await db
    .from("jobs")
    .select("id", { count: "exact", head: true })
    .eq("type", "delete_account")
    .in("status", ["queued", "running"])
    .gte("created_at", new Date(Date.now() - ACTIVE_WINDOW_MS).toISOString());
  if (active.error) return sendDataError(response, active.error);
  if ((active.count ?? 0) > 0) {
    response.status(429).json({ error: "Your account is already being deleted. Wait for it to finish." });
    return;
  }
  const created = await db.from("jobs").insert({ type: "delete_account", input: {} }).select("id").single();
  if (created.error) return sendDataError(response, created.error);
  const jobId = created.data.id;
  try {
    if (usesS3()) await putObject(`jobs/${jobId}.json`, JSON.stringify({ jobId }));
    else runJobLocally(jobId);
  } catch (error) {
    console.error("Could not start the worker:", error);
    await db.from("jobs").update({ status: "cancelled" }).eq("id", jobId);
    response.status(502).json({ error: "The deletion couldn't be started. Try again in a moment." });
    return;
  }
  response.status(202).json({ id: jobId });
}// ---- Exporting a published video as an MP4 --------------------------------------------------------------------------------------------------
// The exporter opens the tour's public page like a visitor and draws it frame by frame, so only a tour that is shared by link (unlisted or
// public) and has a published version can be exported. The job row names the tour, its link name and the version; the exporter reads
// nothing else from the request.
const MAX_ACTIVE_EXPORTS = 1;
const MAX_EXPORTS_PER_DAY = 20;
async function startExport(request, response) {
  const { tourId, publish } = request.body ?? {};
  if (typeof tourId !== "string" || !UUID.test(tourId)) {
    response.status(400).json({ error: "Choose one of your tours." });
    return;
  }
  // `publish: true` makes the video the share link plays, kept next to the published version, instead of a file to download.
  const forLink = publish === true;
  // On a developer's computer a render means a whole Chrome and ffmpeg run for every publish, so the link video is only made in the cloud.
  if (forLink && !usesS3() && process.env.LOCAL_LINK_VIDEO !== "1") {
    response.status(409).json({ error: "The video for the link is made by the cloud exporter, so it isn't made on this computer." });
    return;
  }
  const db = request.db;
  const tour = await db.from("tours").select("id,slug,visibility").eq("id", tourId).maybeSingle();
  if (tour.error) return sendDataError(response, tour.error);
  if (!tour.data) {
    response.status(404).json({ error: "That tour wasn't found." });
    return;
  }
  const latest = await db.from("tour_versions").select("version").eq("tour_id", tourId).order("version", { ascending: false }).limit(1).maybeSingle();
  if (latest.error) return sendDataError(response, latest.error);
  if (!latest.data) {
    response.status(409).json({ error: "Publish this video first. Only a published version can be exported." });
    return;
  }
  if (tour.data.visibility === "private") {
    response.status(409).json({ error: "This video is not shared by link right now, so it can't be drawn. Publish it again, then export." });
    return;
  }
  const active = await db
    .from("jobs")
    .select("id", { count: "exact", head: true })
    .eq("type", "export_video")
    .in("status", ["queued", "running"])
    .gte("created_at", new Date(Date.now() - ACTIVE_WINDOW_MS).toISOString());
  if (active.error) return sendDataError(response, active.error);
  if ((active.count ?? 0) >= MAX_ACTIVE_EXPORTS) {
    response.status(429).json({ error: "A video is already being made. Wait for it to finish." });
    return;
  }
  const today = await db
    .from("jobs")
    .select("id", { count: "exact", head: true })
    .eq("type", "export_video")
    .gte("created_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
  if (today.error) return sendDataError(response, today.error);
  if ((today.count ?? 0) >= MAX_EXPORTS_PER_DAY) {
    response.status(429).json({ error: `You've exported ${MAX_EXPORTS_PER_DAY} videos today, which is the daily limit. Try again tomorrow.` });
    return;
  }
  const created = await db.from("jobs").insert({ type: "export_video", input: { tour_id: tourId, slug: tour.data.slug, version: latest.data.version, ...(forLink ? { publish: true } : {}) } }).select("id").single();
  if (created.error) return sendDataError(response, created.error);
  const jobId = created.data.id;
  try {
    if (usesS3()) await putObject(`export-jobs/${jobId}.json`, JSON.stringify({ jobId }));
    else runExportLocally(jobId);
  } catch (error) {
    console.error("Could not start the exporter:", error);
    await db.from("jobs").update({ status: "cancelled" }).eq("id", jobId);
    response.status(502).json({ error: "The video couldn't be started. Try again in a moment." });
    return;
  }
  response.status(202).json({ id: jobId, version: latest.data.version, publish: forLink });
}

// Where to download a finished video from: a signed address that saves the file under the tour's name, or, in development, this API.
async function findExport(request, response) {
  if (!UUID.test(request.params.id)) {
    response.status(404).json({ error: "That video wasn't found." });
    return null;
  }
  const job = await request.db.from("jobs").select("id,type,status,result").eq("id", request.params.id).maybeSingle();
  if (job.error) {
    sendDataError(response, job.error);
    return null;
  }
  if (!job.data || job.data.type !== "export_video") {
    response.status(404).json({ error: "That video wasn't found." });
    return null;
  }
  if (job.data.status !== "succeeded" || typeof job.data.result?.key !== "string" || !job.data.result.key.startsWith(`exports/`)) {
    response.status(409).json({ error: "That video isn't finished yet." });
    return null;
  }
  return job.data;
}
async function fileNameFor(request, job) {
  const tour = await request.db.from("tours").select("title").eq("id", job.result.tour_id).maybeSingle();
  const base = String(tour.data?.title ?? "video").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return `${base || "snow-video"}.mp4`;
}
jobsRouter.get("/exports/:id/url", requireUser, async (request, response) => {
  const job = await findExport(request, response);
  if (!job) return;
  const name = await fileNameFor(request, job);
  if (usesS3()) {
    response.json({ url: await presignGet(job.result.key, { downloadName: name, contentType: "video/mp4" }), name, size_bytes: job.result.size_bytes ?? null, direct: true });
    return;
  }
  response.json({ url: `/api/exports/${job.id}/media`, name, size_bytes: job.result.size_bytes ?? null, direct: false });
});
// Development only: serves the stored file.
jobsRouter.get("/exports/:id/media", requireUser, async (request, response) => {
  if (usesS3()) {
    response.status(404).json({ error: "Not found." });
    return;
  }
  const job = await findExport(request, response);
  if (!job) return;
  const name = await fileNameFor(request, job);
  response.set({ "Content-Type": "video/mp4", "Content-Disposition": `attachment; filename="${name}"`, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store" });
  response.sendFile(localPathFor(job.result.key), { dotfiles: "allow" }, (error) => {
    if (error && !response.headersSent) response.status(404).json({ error: "That video wasn't found." });
  });
});