// Runs one "export a video" job row from claim to finish. Used by the Lambda and by local development.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { must } from "./data.mjs";
import { ExportError, renderTour } from "./render.mjs";
import { renderWithRemotion } from "./remotion.mjs";
import { addStoryMusic } from "./story-mix.mjs";

export const MAX_VIDEO_MS = 150_000; // two and a half minutes: what fits in one 15 minute run with room to spare
const STALE_AFTER_MS = 20 * 60 * 1000; // longer than the Lambda's 15 minute limit
const SLUG = /^[0-9a-f]{12}$/;
const GENERIC_FAILURE = "Something went wrong on our side while making the video. Try again in a minute.";

/** The job's own input, checked. Returns null when it is not an export job's input. */
export function exportInput(input) {
  const slug = input?.slug;
  const tourId = input?.tour_id;
  if (typeof slug !== "string" || !SLUG.test(slug) || typeof tourId !== "string") return null;
  // `publish`: the video is kept for the share link (published/<slug>/<version>.mp4), which needs the version it was made from.
  const version = Number.isInteger(input.version) && input.version > 0 && input.version <= 999999 ? input.version : null;
  return { slug, tourId, version, publish: input.publish === true && version !== null };
}

/**
 * @param {object} o
 * @param {object} o.client       the Data API client (service role)
 * @param {object} o.storage      createStorage(...)
 * @param {string} o.jobId
 * @param {string} o.siteUrl      the site whose public page is rendered
 * @param {{executablePath: string, args?: string[]}} o.chrome
 * @param {string} [o.ffmpeg]
 * @param {number} [o.workers]
 * @param {number|null} [o.deadline]
 */
export async function processExport({ client, storage, jobId, siteUrl, chrome, ffmpeg = "ffmpeg", workers = 1, deadline = null, log = console }) {
  const job = must(await client.from("jobs").select("*").eq("id", jobId).maybeSingle(), "load job");
  if (!job) {
    log.warn?.(JSON.stringify({ message: "No such job", jobId }));
    return { status: "missing" };
  }
  if (job.type !== "export_video") return { status: "skipped", reason: `job is a ${job.type}` };
  const startedAt = job.started_at ? new Date(job.started_at).getTime() : 0;
  const claimable = job.status === "queued" || (job.status === "running" && Date.now() - startedAt > STALE_AFTER_MS);
  if (!claimable) return { status: "skipped", reason: `job is ${job.status}` };
  const claimed = must(await client.from("jobs").update({ status: "running", started_at: new Date().toISOString(), progress: 1, message: "Starting", error: null }).eq("id", jobId).in("status", ["queued", "running"]).select("id"), "claim job");
  if (!claimed.length) return { status: "skipped", reason: "job was cancelled" };
  // Each update only applies while the job is still queued or running, so a cancel by the person is noticed at the next report.
  let cancelled = false;
  const report = (progress, message) => {
    client
      .from("jobs")
      .update({ progress, message })
      .eq("id", jobId)
      .in("status", ["queued", "running"])
      .select("id")
      .then((answer) => {
        if (!answer.error && !answer.data?.length) cancelled = true;
      })
      .catch(() => {});
  };
  const finish = (patch) => client.from("jobs").update({ ...patch, finished_at: new Date().toISOString() }).eq("id", jobId).eq("status", "running");
  const work = mkdtempSync(join(tmpdir(), "snow-job-"));
  try {
    const input = exportInput(job.input);
    if (!input) throw new ExportError("This video can't be exported: its details are missing.");
    const out = join(work, "video.mp4");
    let last = -1;
    // Which drawing engine: Remotion (the same components as the studio's Player) in the cloud, the site's public page on a developer's
    // computer. "auto" tries Remotion and, if it breaks for a reason of ours, draws the page the old way instead.
    const engine = process.env.EXPORT_ENGINE ?? (storage.hasBucket ? "remotion" : "browser");
    const withBrowser = async () =>
      renderTour({
        siteUrl,
        slug: input.slug,
        out,
        // The browser for the page renderer is only set up when that renderer is used (it unpacks about 60 MB).
        chrome: typeof chrome === "function" ? await chrome() : chrome,
        ffmpeg,
        workers,
        maxMs: MAX_VIDEO_MS,
        deadline,
        stopped: () => cancelled,
        onProgress: ({ done, total, scene, scenes, stage }) => {
          // Drawing the pictures is most of the work (up to 92 percent), joining them is the rest.
          const percent = stage === "encoding" ? 93 : Math.min(92, 2 + Math.floor((done / Math.max(total, 1)) * 90));
          if (percent === last) return;
          last = percent;
          report(percent, stage === "encoding" ? "Putting the picture and sound together" : `Drawing scene ${scene} of ${scenes}: frame ${done} of ${total}`);
        },
        log: (line) => log.log?.(line),
      });
    const withRemotion = () =>
      renderWithRemotion({
        client,
        storage,
        slug: input.slug,
        ownerId: job.owner_id,
        out,
        maxMs: MAX_VIDEO_MS,
        concurrency: workers,
        deadline,
        stopped: () => cancelled,
        onProgress: ({ done, total }) => {
          const percent = Math.min(92, 2 + Math.floor((done / Math.max(total, 1)) * 90));
          if (percent === last) return;
          last = percent;
          report(percent, `Drawing frame ${done} of ${total}`);
        },
        log: (line) => log.log?.(line),
      });
    let summary;
    if (engine === "browser") summary = await withBrowser();
    else if (engine === "auto") {
      try {
        summary = await withRemotion();
      } catch (error) {
        if (error instanceof ExportError || error?.stopped) throw error;
        log.error?.(JSON.stringify({ message: "Remotion export failed, drawing the page instead", jobId, error: String(error?.stack ?? error).slice(0, 1200) }));
        summary = await withBrowser();
      }
    } else summary = await withRemotion();
    if (cancelled) return { status: "cancelled" };
    await addStoryMusic({ client, ownerId: job.owner_id, slug: input.slug, version: input.version, video: out, work, durationMs: summary.totalMs, ffmpeg, log: (line) => log.log?.(line) });
    const key = input.publish ? `published/${input.slug}/${input.version}.mp4` : `exports/${job.owner_id}/${jobId}.mp4`;
    report(96, "Saving the video");
    const size = await storage.putFile(key, out);
    must(await finish({ status: "succeeded", progress: 100, message: "Done", result: { key, size_bytes: size, duration_ms: summary.totalMs, width: summary.width, height: summary.height, frames: summary.frames, scenes: summary.scenes, transition: summary.transition, tour_id: input.tourId, version: input.version, render_seconds: summary.seconds } }), "finish job");
    return { status: "succeeded", size };
  } catch (error) {
    if (error?.stopped) return { status: "cancelled" };
    const known = error instanceof ExportError;
    log.error?.(JSON.stringify({ message: "Export failed", jobId, error: String(error?.stack ?? error).slice(0, 1500) }));
    await finish({ status: "failed", message: "Failed", error: known ? error.message : GENERIC_FAILURE });
    // A message for the person ends here. Anything else is rethrown so the Lambda alarm and failure email fire.
    if (known) return { status: "failed", error: error.message };
    throw error;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}