// Lambda entry point of the scene checker (task 50). The worker calls it directly (a synchronous invoke) while it loops with the model:
// it sends the TSX file the model wrote and the facts the scene may show, and gets back the problems to hand to the model, or the compiled
// code when there are none.
//
// This function holds nothing worth taking: no database access, no bucket, no secrets, and in the cloud it runs in a network with no route
// out (see infra/lib/worker-stack.ts). The scene it draws is untrusted code written by a model that has read repository text.
import { checkScene } from "./check-scene.mjs";
import { chooseBrowser } from "./remotion.mjs";

const BUNDLE = process.env.REMOTION_BUNDLE ?? "/opt/bundle";
const MAX_CODE = 40_000;
const MAX_FACTS_BYTES = 60_000;
const MAX_IMAGES = 12;

/** A bad request is answered, never thrown: the worker reads `error` and does not retry it. */
function refuse(message) {
  return { ok: false, error: message, problems: [], js: null, stage: "refused" };
}

export async function handler(event) {
  if (typeof event?.code !== "string" || event.code.length === 0 || event.code.length > MAX_CODE) return refuse("code must be a string of 1 to 40,000 characters.");
  const facts = event.facts ?? {};
  if (JSON.stringify(facts).length > MAX_FACTS_BYTES) return refuse("facts are too large.");
  const frames = Number.isInteger(event.frames) ? Math.min(Math.max(event.frames, 60), 900) : 300;
  const keep = Array.isArray(event.keep) ? event.keep.filter((line) => typeof line === "string").slice(0, 20) : [];
  // Pictures are only ever the checker's own placeholder, drawn at the aspect ratio of the real one. A scene never gets a real address here.
  const images = {};
  for (const [path, item] of Object.entries(event.images ?? {}).slice(0, MAX_IMAGES)) {
    const aspect = Number(item?.aspect);
    if (typeof path === "string" && path.length < 300 && aspect > 0.1 && aspect < 10) images[path] = { file: "check-picture.png", aspect };
  }
  const started = Date.now();
  const picked = await chooseBrowser((line) => console.log(line));
  const result = await checkScene({ code: event.code, facts, keep, images, frames, serveUrl: BUNDLE, browser: picked.options, index: Number(event.index) || 1, count: Number(event.count) || 1, timeoutMs: 40_000 });
  console.log(JSON.stringify({ message: "Scene checked", ok: result.ok, stage: result.stage, problems: result.problems.length, durationMs: Date.now() - started }));
  return { ok: result.ok, problems: result.problems, js: result.ok ? result.js : null, stage: result.stage };
}
