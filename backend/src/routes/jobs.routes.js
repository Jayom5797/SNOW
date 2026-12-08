import { Router } from "express";
import { parseRepositoryUrl } from "../lib/github-url.js";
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
