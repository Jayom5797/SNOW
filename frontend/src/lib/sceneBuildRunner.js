// The network side of building a video scene by scene: starting one run per scene, and reading how all of them are doing in one pass
// (three requests however many scenes there are). What a run's state means is decided by classifyRun in sceneBuilds.js.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const JOB_COLUMNS = "id,status,progress,message,error,created_at";
const RUN_COLUMNS = "id,job_id,status,stop_reason,step_count,error,summary,repository_id,snapshot_id";

/**
 * Starts the run that builds scene `index` of the confirmed outline.
 * @returns {Promise<{ok: true, id: string} | {ok: false, message: string, retry: boolean}>} `retry` is true when it is only a limit that
 *   will pass (too many at once), so the scene stays waiting instead of being marked as failed
 */
export async function startSceneBuild(apiFetch, { repositoryId, brief, outline, index }) {
  const answer = await apiFetch("/api/jobs", { method: "POST", body: { type: "run_agent", agent: "tour_builder", mode: "scene", repositoryId, goal: brief, outline, index } });
  if (answer.ok && UUID.test(answer.data?.id ?? "")) return { ok: true, id: answer.data.id };
  const message = answer.data?.error ?? "This scene couldn't be started. Try again in a moment.";
  return { ok: false, message, retry: answer.status === 429 };
}

/** Starts the outline run for a brief. */
export async function startOutline(apiFetch, { repositoryId, brief, seconds = null, style = null }) {
  const answer = await apiFetch("/api/jobs", { method: "POST", body: { type: "run_agent", agent: "tour_builder", mode: "outline", repositoryId, goal: brief, ...(seconds ? { seconds } : {}), ...(style ? { style } : {}) } });
  if (answer.ok && UUID.test(answer.data?.id ?? "")) return { ok: true, id: answer.data.id };
  return { ok: false, message: answer.data?.error ?? "The helper couldn't be started. Try again in a moment." };
}

/**
 * Reads the jobs, runs and suggestions of the given scene builds.
 * @param {{from: Function}} backend
 * @param {string[]} jobIds
 * @returns {Promise<Map<string, {job: object, run: object|null, suggestions: object[]}> | null>} null when the reading failed
 */
export async function readBuilds(backend, jobIds) {
  const ids = [...new Set(jobIds.filter((id) => UUID.test(id ?? "")))];
  if (ids.length === 0) return new Map();
  const jobs = await backend.from("jobs").select(JOB_COLUMNS).in("id", ids);
  if (jobs.error) return null;
  const runs = await backend.from("agent_runs").select(RUN_COLUMNS).in("job_id", ids);
  if (runs.error) return null;
  const runIds = (runs.data ?? []).map((run) => run.id);
  const suggestions = runIds.length ? await backend.from("agent_suggestions").select("id,run_id,proposal,status,created_at").in("run_id", runIds).order("created_at") : { data: [] };
  if (suggestions.error) return null;
  const byJob = new Map();
  for (const job of jobs.data ?? []) byJob.set(job.id, { job, run: null, suggestions: [] });
  for (const run of runs.data ?? []) {
    const entry = byJob.get(run.job_id);
    if (entry) entry.run = run;
  }
  for (const suggestion of suggestions.data ?? []) {
    const entry = [...byJob.values()].find((item) => item.run?.id === suggestion.run_id);
    if (entry) entry.suggestions.push(suggestion);
  }
  return byJob;
}
