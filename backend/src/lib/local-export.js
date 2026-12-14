// Development only: renders a video in this process instead of in the exporter Lambda. Used when no BUCKET_NAME is set. It needs Chrome
// and ffmpeg on the computer, and the app running at SITE_URL (the local app by default). The exporter package is imported by a computed
// path so a deployed build, which has no exporter package, never tries to bundle it.
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const exporterSrc = resolve(import.meta.dirname, "../../../exporter/src");
const load = (file) => import(pathToFileURL(resolve(exporterSrc, file)).href);

function findChrome() {
  return [process.env.CHROME_PATH, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe", "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((candidate) => candidate && existsSync(candidate));
}

export function runExportLocally(jobId) {
  (async () => {
    const [{ processExport }, { createDataClient }, { createStorage }] = await Promise.all([load("process-export.mjs"), load("data.mjs"), load("storage.mjs")]);
    const executablePath = findChrome();
    const client = createDataClient(process.env.AMPLIFY_BACKEND_URL);
    const storage = createStorage({ localDir: resolve(import.meta.dirname, "../../../.local-storage") });
    if (!executablePath) {
      // Say so on the job instead of leaving it queued for ever.
      await client.from("jobs").update({ status: "failed", message: "Failed", error: "Chrome was not found on this computer. Set CHROME_PATH to its executable.", finished_at: new Date().toISOString() }).eq("id", jobId);
      return;
    }
    const outcome = await processExport({ client, storage, jobId, siteUrl: process.env.SITE_URL ?? "http://localhost:3000", chrome: { executablePath }, workers: Number(process.env.EXPORT_WORKERS ?? 2) });
    console.log(`Local export ${jobId}: ${outcome.status}`);
  })().catch((error) => console.error(`Local export ${jobId} crashed:`, error));
}