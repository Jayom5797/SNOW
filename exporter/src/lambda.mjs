// Lambda entry point. S3 calls it when the app writes export-jobs/<uuid>.json.
//
// The file name is the job id. The file's content is not trusted: the job's type and input come from the database row, which only the
// signed-in owner could create. The page that is drawn is always this environment's own site (SITE_URL), never an address from input.
import chromium from "@sparticuz/chromium";
import { createDataClient } from "./data.mjs";
import { processExport } from "./process-export.mjs";
import { createStorage } from "./storage.mjs";

const KEY_PATTERN = /^export-jobs\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.json$/;
const STOP_BEFORE_TIMEOUT_MS = 150_000; // leave time to join the video and save it

export async function handler(event, context) {
  const client = createDataClient();
  const storage = createStorage({ bucket: process.env.BUCKET_NAME, region: process.env.AWS_REGION });
  // Set up only if the page renderer is needed (EXPORT_ENGINE=auto falling back, or browser). Remotion brings its own browser.
  const chrome = async () => ({ executablePath: await chromium.executablePath(), args: chromium.args });
  for (const record of event.Records) {
    const key = decodeURIComponent(record.s3.object.key.replace(/\+/g, " "));
    const match = KEY_PATTERN.exec(key);
    if (!match) {
      console.warn(JSON.stringify({ message: "Ignored an object that is not an export job file", key }));
      continue;
    }
    const started = Date.now();
    const outcome = await processExport({
      client,
      storage,
      jobId: match[1],
      siteUrl: process.env.SITE_URL,
      chrome,
      ffmpeg: "/usr/local/bin/ffmpeg",
      workers: Number(process.env.EXPORT_WORKERS ?? 2),
      deadline: Date.now() + context.getRemainingTimeInMillis() - STOP_BEFORE_TIMEOUT_MS,
    });
    console.log(JSON.stringify({ message: "Export finished", jobId: match[1], status: outcome.status, durationMs: Date.now() - started }));
  }
}