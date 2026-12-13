import { Router } from "express";
import { parseRepositoryUrl } from "../lib/github-url.js";
import { MAX_SCRIPT_CHARS, isVoice } from "../lib/voices.js";
import { runJobLocally } from "../lib/local-worker.js";
import { putObject, usesS3 } from "../lib/storage.js";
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
const AGENT_GOAL_MAX = 500;
const STORYBOARD_GOAL_MAX = 800;
const AGENTS = ["tour_builder"];

// Starts one agent run over one imported repository. The agent can only read the code and
// propose; the worker takes the repository and goal from the job row.
async function startAgent(request, response) {
  const { agent, repositoryId, goal: rawGoal, mode, seconds } = request.body ?? {};
  const goal = typeof rawGoal === "string" ? rawGoal.trim() : "";
  if (mode !== undefined && mode !== "storyboard" && mode !== "chat") {
    response.status(400).json({ error: "That kind of agent run isn't supported." });
    return;
  }
  const goalMax = mode === "storyboard" ? STORYBOARD_GOAL_MAX : AGENT_GOAL_MAX;
  // A storyboard may ask for a short video (the first-video walk asks for 10 seconds).
  if (seconds !== undefined && (mode !== "storyboard" || !Number.isInteger(seconds) || seconds < 6 || seconds > 180)) {
    response.status(400).json({ error: "The length of a video is a whole number of seconds from 6 to 180." });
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
    response.status(400).json({ error: mode === "storyboard" ? `Describe the video in 1 to ${goalMax} characters.` : `Describe what the tour should explain, in 1 to ${goalMax} characters.` });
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
  const active = await db
    .from("jobs")
    .select("id", { count: "exact", head: true })
    .eq("type", "run_agent")
    .in("status", ["queued", "running"])
    .gte("created_at", new Date(Date.now() - ACTIVE_WINDOW_MS).toISOString());
  if (active.error) return sendDataError(response, active.error);
  if ((active.count ?? 0) >= MAX_ACTIVE_AGENT_RUNS) {
    response.status(429).json({ error: "An agent run is already going. Wait for it to finish." });
    return;
  }
  const today = await db
    .from("jobs")
    .select("id", { count: "exact", head: true })
    .eq("type", "run_agent")
    .gte("created_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
  if (today.error) return sendDataError(response, today.error);
  if ((today.count ?? 0) >= MAX_AGENT_RUNS_PER_DAY) {
    response.status(429).json({ error: `You've started ${MAX_AGENT_RUNS_PER_DAY} agent runs today, which is the daily limit. Try again tomorrow.` });
    return;
  }
  const created = await db.from("jobs").insert({ type: "run_agent", input: { agent, repository_id: repositoryId, goal, ...(mode === "storyboard" || mode === "chat" ? { mode } : {}), ...(seconds !== undefined ? { seconds } : {}) } }).select("id").single();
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
