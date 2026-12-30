// Runs one job row from claim to finish. Used by the Lambda and by local development.
import { must } from "./data.js";
import { JobCancelled, importRepository } from "./import-repo.js";
import { UserError } from "./limits.js";
import { runAgent } from "./agent/run-agent.js";
import { transcribeScene } from "./transcribe-scene.js";
import { synthesizeScene } from "./synthesize-scene.js";
import { writeSceneCodeJob } from "./write-scene-code.js";
import { deleteAccount } from "./delete-account.js";

const STALE_AFTER_MS = 20 * 60 * 1000; // longer than the Lambda's 15 minute limit

const HANDLERS = {
  import_repo: importRepository,
  transcribe_scene: transcribeScene,
  synthesize_scene: synthesizeScene,
  run_agent: runAgent,
  write_scene_code: writeSceneCodeJob,
  delete_account: deleteAccount,
};

const GENERIC_FAILURE = {
  import_repo: "Something went wrong on our side while importing. Try again in a minute.",
  transcribe_scene: "Something went wrong on our side while writing the transcript. Try again in a minute.",
  run_agent: "Something went wrong on our side while the Tour Builder was working. Try again in a minute.",
  synthesize_scene: "Something went wrong on our side while making the voice. Try again in a minute.",
  write_scene_code: "Something went wrong on our side while designing the scene. Your scene is unchanged. Try again in a minute.",
  delete_account: "Something went wrong on our side while deleting your account. Nothing more is lost by trying again: press Delete again.",
};

export async function processJob({ client, storage, jobId, log = console, fetchImpl, transcriber, bedrock, speaker, sceneChecker, account }) {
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
    const result = await run({ client, storage, job, report, fetchImpl, transcriber, bedrock, speaker, sceneChecker, account });
    must(await finish({ status: "succeeded", progress: 100, message: "Done", result }), "finish job");
    return { status: "succeeded", result };
  } catch (error) {
    if (error instanceof JobCancelled) return { status: "cancelled" };
    const known = error instanceof UserError;
    log.error?.(JSON.stringify({ message: "Job failed", jobId, type: job.type, error: String(error?.stack ?? error).slice(0, 1500) }));
    await finish({ status: "failed", message: "Failed", error: known ? error.message : (GENERIC_FAILURE[job.type] ?? "Something went wrong on our side. Try again in a minute."), result: known && error.retryable ? { retryable: true } : null });
    // Expected failures (a private repository, a limit) are reported to the user and end here.
    // Anything else is rethrown so the Lambda alarm and failure email fire.
    if (known) return { status: "failed", error: error.message };
    throw error;
  }
}
