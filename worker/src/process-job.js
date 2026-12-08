// Runs one job row from claim to finish. Used by the Lambda and by local development.
import { must } from "./data.js";
import { JobCancelled, importRepository } from "./import-repo.js";
import { UserError } from "./limits.js";

const STALE_AFTER_MS = 20 * 60 * 1000; // longer than the Lambda's 15 minute limit

const HANDLERS = {
  import_repo: importRepository,
};

const GENERIC_FAILURE = "Something went wrong on our side while importing. Try again in a minute.";

export async function processJob({ client, storage, jobId, log = console, fetchImpl }) {
  const job = must(await client.from("jobs").select("*").eq("id", jobId).maybeSingle(), "load job");
  if (!job) {
    log.warn?.(JSON.stringify({ message: "No such job", jobId }));
    return { status: "missing" };
  }
  const startedAt = job.started_at ? new Date(job.started_at).getTime() : 0;
  const claimable = job.status === "queued" || (job.status === "running" && Date.now() - startedAt > STALE_AFTER_MS);
  if (!claimable) return { status: "skipped", reason: `job is ${job.status}` };

  const claimed = must(
    await client.from("jobs").update({ status: "running", started_at: new Date().toISOString(), progress: 1, message: "Starting", error: null }).eq("id", jobId).in("status", ["queued", "running"]).select("id"),
    "claim job",
  );
  if (!claimed.length) return { status: "skipped", reason: "job was cancelled" };

  // Each update only applies while the job is still queued or running, so a cancel
  // by the user (status = cancelled) is noticed at the next progress report.
  const report = async (progress, message) => {
    const rows = must(await client.from("jobs").update({ progress, message }).eq("id", jobId).in("status", ["queued", "running"]).select("id"), "report progress");
    if (!rows.length) throw new JobCancelled();
  };

  const run = HANDLERS[job.type];
  const finish = (patch) => client.from("jobs").update({ ...patch, finished_at: new Date().toISOString() }).eq("id", jobId).eq("status", "running");

  try {
    if (!run) throw new UserError("This kind of job isn't supported yet.");
    const result = await run({ client, storage, job, report, fetchImpl });
    must(await finish({ status: "succeeded", progress: 100, message: "Done", result }), "finish job");
    return { status: "succeeded", result };
  } catch (error) {
    if (error instanceof JobCancelled) return { status: "cancelled" };
    const known = error instanceof UserError;
    log.error?.(JSON.stringify({ message: "Job failed", jobId, type: job.type, error: String(error?.stack ?? error).slice(0, 1500) }));
    await finish({ status: "failed", message: "Failed", error: known ? error.message : GENERIC_FAILURE, result: known && error.retryable ? { retryable: true } : null });
    // Expected failures (a private repository, a limit) are reported to the user and end here.
    // Anything else is rethrown so the Lambda alarm and failure email fire.
    if (known) return { status: "failed", error: error.message };
    throw error;
  }
}
