// Spike for task 50a: can a model WRITE a Remotion scene from the repository's real material, using our design kit?
// For each model: ask for one TSX file, check it (imports, banned calls, grounded numbers, tsc), render stills with Remotion, and send
// any error back to the model (at most MAX_ATTEMPTS tries). Everything lands in video/spike/runs/<model>/ for a look by eye.
//
//   AWS_PROFILE=snow node video/spike/run.mjs [model-slug ...]
//
// CREDIT GUARD (the owner's rule: nothing may be charged outside the AWS credits):
//   - only models of providers AWS documents as NOT sold through the AWS Marketplace (Amazon, Qwen, Mistral, Z.AI, OpenAI gpt-oss,
//     DeepSeek, Moonshot, MiniMax, NVIDIA, Google, Meta). Claude and anything else is refused before any call is made.
//   - a ceiling on the estimated cost of the whole run, with deliberately pessimistic prices where the real one is not known.
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const here = dirname(fileURLToPath(import.meta.url));
const videoDir = resolve(here, "..");
const requireWorker = createRequire(resolve(videoDir, "..", "worker", "package.json"));
const { BedrockRuntimeClient, ConverseCommand } = requireWorker("@aws-sdk/client-bedrock-runtime");
const { bundle } = await import("@remotion/bundler");
const { renderStill, selectComposition } = await import("@remotion/renderer");

export const MAX_ATTEMPTS = 3;
const BUDGET_USD = 1.5;
export const FRAMES = [20, 90, 180, 270];
const PESSIMISTIC = { in: 2, out: 8 }; // per million tokens, used where the real price is not known
const MODELS = [
  { slug: "nova-pro", id: "us.amazon.nova-pro-v1:0", price: { in: 0.8, out: 3.2 } },
  { slug: "nova-2-lite", id: "us.amazon.nova-2-lite-v1:0", price: null },
  { slug: "qwen3-coder-next", id: "qwen.qwen3-coder-next", price: null },
  { slug: "qwen3-coder-30b", id: "qwen.qwen3-coder-30b-a3b-v1:0", price: null },
  { slug: "devstral-2", id: "mistral.devstral-2-123b", price: { in: 0.4, out: 2.0 } },
  { slug: "glm-5", id: "zai.glm-5", price: null },
  { slug: "gpt-oss-120b", id: "openai.gpt-oss-120b-1:0", price: { in: 0.15, out: 0.6 } },
];
const NOT_MARKETPLACE = /^(?:(?:us|global|eu|apac)\.)?(?:amazon|qwen|mistral|zai|deepseek|moonshotai|moonshot|minimax|nvidia|google|meta)\./;
const guard = (id) => {
  if (/anthropic|claude|ai21|cohere|stability|writer|luma|twelvelabs/i.test(id)) return false;
  if (/^(?:(?:us|global)\.)?openai\./.test(id)) return /gpt-oss/.test(id);
  return NOT_MARKETPLACE.test(id);
};

const client = new BedrockRuntimeClient({ region: "us-east-1" });
const apiDoc = readFileSync(join(videoDir, "src", "kit", "API.md"), "utf8");
const data = JSON.parse(readFileSync(join(here, "data.json"), "utf8"));
const IMAGE_ASPECT = 354 / 442;

export const SYSTEM = [
  "You are the scene writer of a video tool. You write ONE Remotion scene, as a single TSX file, for a short explainer video about a code repository.",
  "The scene is composed from the design kit below. You decide what goes where and when, from the scene's purpose and the repository facts you are given.",
  "",
  apiDoc.trim(),
  "",
  "The file you write:",
  '- starts with imports only from "react", "remotion" and "../../../src/kit".',
  "- exports a named component `Scene` with props { data, image, imageAspect }: `data` is the facts object you are given (same keys), `image` is the picture's URL, `imageAspect` is its width divided by its height.",
  "- the scene is 300 frames at 30 fps (10 seconds), 1920 x 1080.",
  "",
  "Rules, all checked by code, and a file that breaks one is sent back to you:",
  "1. Every number and name on screen comes from `data`. Never invent a figure, a name or a claim. Write numbers by reading them from data (for example data.answer.confidence_percent), not by typing them.",
  "2. Label things as the facts say. The per-model figures are TEST ACCURACY of each model on its test set, not scores for this picture.",
  "3. No network, no document or window, no eval, no dynamic import, no timers. Only the kit and Remotion.",
  "4. No dashes used as punctuation in text (no long dash). Plain words.",
  "5. Text is large enough to read on a phone: nothing under 17px, body text 20 to 24px, key figures large.",
  "6. Nothing may run off the stage or overlap other things. Give the scene a clear reading order and stagger the entrances.",
  "",
  "Answer with ONE ```tsx code block and nothing else.",
].join("\n");

export const BRIEF = [
  "Scene 3 of 8, about 10 seconds.",
  "Purpose: show one sample scan being answered by NeuraSight's brain MRI module: the picture itself, what the module predicted and how sure it is, and how its four CNNs and the stacking ensemble that combines them compare.",
  "The viewer is a developer or recruiter meeting the project for the first time. Make it feel designed for this content, not a slide.",
  "",
  "Facts (data), in JSON:",
  JSON.stringify(data, null, 2),
  "",
  `The picture is ${data.image_note}. imageAspect is ${IMAGE_ASPECT.toFixed(4)}.`,
].join("\n");

// ---- checks ------------------------------------------------------------------------------------------------------------------------
const ALLOWED_IMPORTS = new Set(["react", "remotion", "../../../src/kit"]);
const BANNED = /\b(fetch|eval|XMLHttpRequest|WebSocket|localStorage|sessionStorage|document|window|process|require|setTimeout|setInterval|globalThis)\b|\bimport\s*\(|\bnew\s+Function\b/;
const numbersAllowed = new Set();
(function collect(value) {
  if (typeof value === "number") numbersAllowed.add(String(value));
  else if (Array.isArray(value)) value.forEach(collect);
  else if (value && typeof value === "object") Object.values(value).forEach(collect);
})(data);
export const extractCode = (text) => {
  const blocks = [...String(text).matchAll(/```(?:tsx|typescript|ts|jsx|js)?\s*\n([\s\S]*?)```/g)].map((match) => match[1]);
  return blocks.sort((a, b) => b.length - a.length)[0] ?? null;
};
export function staticProblems(code, allowedNumbers = numbersAllowed, { keep = [] } = {}) {
  const problems = [];
  for (const match of code.matchAll(/(?:import|export)[^;]*?from\s+["']([^"']+)["']/g)) if (!ALLOWED_IMPORTS.has(match[1])) problems.push(`import from "${match[1]}" is not allowed. Only "react", "remotion" and "../../../src/kit".`);
  const banned = code.match(BANNED);
  if (banned) problems.push(`"${banned[0]}" is not allowed in a scene.`);
  if (!/export\s+(const|function)\s+Scene\b/.test(code)) problems.push("The file must export a named component `Scene`.");
  if (/[\u2013\u2014]/.test(keep.reduce((text, line) => text.split(line).join(""), code))) problems.push("Do not use long dashes in the text.");
  const late = [...code.matchAll(/\b(?:at|gap|over)=\{\s*(\d+(?:\.\d+)?)\s*\}/g)].filter((match) => (match[0].startsWith("gap") ? Number(match[1]) > 1 : Number(match[1]) > 8)).map((match) => match[0]);
  if (late.length) problems.push(`These times are in SECONDS and the scene lasts 10: ${late.join(", ")}. Things must be on screen by 8 seconds; a gap between rows is at most 1 second.`);
  if (code.length > 30000) problems.push("The file is too long (at most 30,000 characters).");
  // Numbers typed into text: a string literal or JSX text that holds a figure which is not in the facts.
  const typed = new Set();
  for (const match of code.matchAll(/(["'`])((?:\\.|(?!\1).)*?)\1|>([^<>{}]+)</g)) {
    const text = match[2] ?? match[3] ?? "";
    if (/rgba?\(|hsla?\(|gradient|translate|scale|rotate|cubic|blur|shadow|calc\(|var\(|px\b|em\b|\bms\b/i.test(text) && !/%/.test(text)) continue;
    if (/rgba?\(|hsla?\(|gradient|translate|scale|rotate|cubic|blur|shadow|calc\(|var\(/i.test(text)) continue;
    for (const number of text.match(/\d+(?:\.\d+)?/g) ?? []) typed.add(number);
  }
  const ungrounded = [...typed].filter((number) => number.replace(/\D/g, "").length > 1 && !allowedNumbers.has(number) && !["1920", "1080", "300"].includes(number) && number.includes("."));
  if (ungrounded.length) problems.push(`These figures are typed into the text but are not in the facts: ${ungrounded.join(", ")}. Read figures from data.`);
  return problems;
}

export function runTsc(dir) {
  const result = spawnSync("npx", ["tsc", "-p", join(dir, "tsconfig.json"), "--noEmit", "--pretty", "false"], { cwd: videoDir, encoding: "utf8", shell: true });
  const out = `${result.stdout ?? ""}${result.stderr ?? ""}`.split("\n").filter((line) => /error TS/.test(line)).map((line) => line.replace(/^.*Scene\.tsx/, "Scene.tsx")).slice(0, 8);
  return out;
}

export async function renderStills(dir) {
  const entryPoint = join(dir, "entry.tsx");
  const logs = [];
  const serveUrl = await bundle({ entryPoint, publicDir: join(here, "public") });
  const composition = await selectComposition({ serveUrl, id: "SpikeScene", onBrowserLog: (log) => log.type === "error" && logs.push(log.text) });
  for (const frame of FRAMES) {
    await renderStill({ composition, serveUrl, frame, output: join(dir, `still-${String(frame).padStart(3, "0")}.png`), imageFormat: "png", onBrowserLog: (log) => log.type === "error" && logs.push(log.text) });
  }
  return [...new Set(logs)].slice(0, 5);
}

export function writeHarness(dir, code) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "Scene.tsx"), code);
  writeFileSync(
    join(dir, "entry.tsx"),
    [
      'import React from "react";',
      'import { Composition, registerRoot, staticFile } from "remotion";',
      'import { loadVideoFonts } from "../../../src/fonts";',
      'import { Scene } from "./Scene";',
      'import data from "../../data.json";',
      "loadVideoFonts();",
      `const Wrapper: React.FC = () => <Scene data={data as unknown as React.ComponentProps<typeof Scene>["data"]} image={staticFile("glioma_sample.jpg")} imageAspect={${IMAGE_ASPECT}} />;`,
      'const Root: React.FC = () => <Composition id="SpikeScene" component={Wrapper} durationInFrames={300} fps={30} width={1920} height={1080} />;',
      "registerRoot(Root);",
      "",
    ].join("\n"),
  );
  writeFileSync(join(dir, "tsconfig.json"), JSON.stringify({ extends: "../../../tsconfig.json", include: ["./Scene.tsx", "./entry.tsx", "../../../src/kit/*.tsx", "../../data.json"] }, null, 2));
}

// Everything below runs only when this file is started directly, so other scripts can import the checks above.
const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
// ---- smoke test: a hand-written scene through the same checks and render, with no model call (proves the harness) ----------------
if (process.argv.includes("--smoke")) {
  const dir = join(here, "runs", "_smoke");
  const code = readFileSync(join(here, "smoke-scene.tsx"), "utf8");
  const problems = staticProblems(code);
  console.log("static problems:", problems);
  writeHarness(dir, code);
  console.log("tsc problems:", runTsc(dir));
  const started = Date.now();
  console.log("browser errors:", await renderStills(dir), `(${Math.round((Date.now() - started) / 1000)} s for bundle and ${FRAMES.length} stills)`);
  process.exit(0);
}
// ---- the run -----------------------------------------------------------------------------------------------------------------------
let spent = 0;
const summary = [];
const wanted = process.argv.slice(2);
for (const model of MODELS.filter((entry) => wanted.length === 0 || wanted.includes(entry.slug))) {
  if (!guard(model.id)) {
    console.log(`REFUSED ${model.id}: not on the no-Marketplace list, so AWS credits might not cover it.`);
    summary.push({ model: model.slug, status: "refused" });
    continue;
  }
  const price = model.price ?? PESSIMISTIC;
  const dir = join(here, "runs", model.slug);
  mkdirSync(dir, { recursive: true });
  const messages = [{ role: "user", content: [{ text: BRIEF }] }];
  const record = { model: model.slug, id: model.id, priceKnown: Boolean(model.price), attempts: [], inputTokens: 0, outputTokens: 0, status: "failed" };
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    if (spent >= BUDGET_USD) {
      record.status = "stopped-budget";
      break;
    }
    const started = Date.now();
    let reply;
    try {
      reply = await client.send(new ConverseCommand({ modelId: model.id, system: [{ text: SYSTEM }], messages, inferenceConfig: { maxTokens: 10000, temperature: 0.2 } }), { abortSignal: AbortSignal.timeout(300000) });
    } catch (error) {
      record.attempts.push({ attempt, problems: [`call failed: ${String(error?.message ?? error).slice(0, 200)}`] });
      record.status = "call-failed";
      break;
    }
    const usage = reply.usage ?? {};
    record.inputTokens += usage.inputTokens ?? 0;
    record.outputTokens += usage.outputTokens ?? 0;
    spent += ((usage.inputTokens ?? 0) * price.in + (usage.outputTokens ?? 0) * price.out) / 1e6;
    const text = (reply.output?.message?.content ?? []).map((block) => block.text ?? "").join("");
    messages.push({ role: "assistant", content: [{ text: text || "(no text)" }] });
    const seconds = Math.round((Date.now() - started) / 1000);
    const code = extractCode(text);
    let problems = code ? staticProblems(code) : ["No ```tsx code block in the answer. Send the complete file in one ```tsx block."];
    let logs = [];
    if (code && problems.length === 0) {
      writeHarness(dir, code);
      problems = runTsc(dir);
    }
    if (code && problems.length === 0) {
      try {
        logs = await renderStills(dir);
        if (logs.length) problems = [`The browser reported errors while drawing: ${logs.join(" | ")}`];
      } catch (error) {
        problems = [`Rendering failed: ${String(error?.message ?? error).slice(0, 400)}`];
      }
    }
    record.attempts.push({ attempt, seconds, outputTokens: usage.outputTokens, problems });
    console.log(`${model.slug} attempt ${attempt}: ${seconds}s, ${usage.inputTokens}/${usage.outputTokens} tokens, ${problems.length ? `PROBLEMS: ${problems.join(" ; ").slice(0, 300)}` : "OK"}`);
    if (code) {
      mkdirSync(join(dir, "attempts"), { recursive: true });
      writeFileSync(join(dir, "attempts", `attempt-${attempt}.tsx`), code);
    }
    if (problems.length === 0) {
      record.status = "ok";
      break;
    }
    messages.push({ role: "user", content: [{ text: `The file did not pass:\n- ${problems.join("\n- ")}\nSend the complete corrected file in one \`\`\`tsx block.` }] });
  }
  record.estimatedUsd = Number(((record.inputTokens * price.in + record.outputTokens * price.out) / 1e6).toFixed(4));
  summary.push(record);
  writeFileSync(join(dir, "result.json"), JSON.stringify(record, null, 2));
  console.log(`== ${model.slug}: ${record.status}, ${record.inputTokens} in / ${record.outputTokens} out, about $${record.estimatedUsd}${model.price ? "" : " (price assumed high: not known)"}; total so far about $${spent.toFixed(4)}`);
}
writeFileSync(join(here, "runs", "summary.json"), JSON.stringify({ spentEstimateUsd: Number(spent.toFixed(4)), summary }, null, 2));
console.log(`\nDone. Estimated spend (pessimistic where the price is unknown): $${spent.toFixed(4)}. Results: video/spike/runs/`);
}
