// Development only: runs a job in this process instead of through S3 and a Lambda.
// Used when no BUCKET_NAME is set. The worker package is imported by a computed path so
// a deployed build, which has no worker package, never tries to bundle it.
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const workerSrc = resolve(import.meta.dirname, "../../../worker/src");
const load = (file) => import(pathToFileURL(resolve(workerSrc, file)).href);

export function runJobLocally(jobId) {
  (async () => {
    const [{ processJob }, { createDataClient }, { createStorage }] = await Promise.all([load("process-job.js"), load("data.js"), load("storage.js")]);
    const client = createDataClient(process.env.AMPLIFY_BACKEND_URL);
    const storage = createStorage({ localDir: resolve(import.meta.dirname, "../../../.local-storage") });
    const outcome = await processJob({ client, storage, jobId });
    console.log(`Local job ${jobId}: ${outcome.status}`);
  })().catch((error) => console.error(`Local job ${jobId} crashed:`, error));
}
