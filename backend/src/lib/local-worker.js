// Development only: runs a job in this process instead of through S3 and a Lambda.
// Used when no BUCKET_NAME is set. The worker package is imported by a computed path so
// a deployed build, which has no worker package, never tries to bundle it.
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const workerSrc = resolve(import.meta.dirname, "../../../worker/src");
const load = (file) => import(pathToFileURL(resolve(workerSrc, file)).href);

export function runJobLocally(jobId) {
  (async () => {
    const [{ processJob }, { createDataClient }, { createStorage }, { createTranscriber }, { createSpeaker }] = await Promise.all([load("process-job.js"), load("data.js"), load("storage.js"), load("transcribe.js"), load("speech.js")]);
    const client = createDataClient(process.env.AMPLIFY_BACKEND_URL);
    const storage = createStorage({ localDir: resolve(import.meta.dirname, "../../../.local-storage") });
    // No Amazon Transcribe locally: the stand-in returns placeholder words, labelled "local-test".
    const outcome = await processJob({ client, storage, jobId, transcriber: createTranscriber(), speaker: createSpeaker({ enabled: false }) });
    console.log(`Local job ${jobId}: ${outcome.status}`);
  })().catch((error) => console.error(`Local job ${jobId} crashed:`, error));
}
