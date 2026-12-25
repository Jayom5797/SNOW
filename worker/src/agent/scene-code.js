// The scene code writer (task 50c): turns the facts of an already grounded scene into a designed Remotion scene, written as code by a model.
//
// The facts come from a scene run that has already passed the grounding checks (every figure was read in the repository, nothing is a
// placeholder), so this step only decides HOW the scene looks. It still may not add a figure or a name: the checker refuses any number
// that is not in the facts, and the layout probe sends back what it measured (text past the edge, overlaps, an empty stage).
//
// `converse` (one Bedrock Converse call) and `check` (the checker Lambda, or a local function) are passed in, so this file has no AWS code
// and is tested with stand-ins. Nothing here writes to the database.
import { extractCode } from "../../../shared/scene-code.js";

export const MAX_ATTEMPTS = 4;
/** A cap on what one scene may cost in tokens, a guard against a model that keeps rewriting a file it cannot fix. */
export const MAX_OUTPUT_TOKENS = 40000;

export const SCENE_CODE_SYSTEM = (kitApi) =>
  [
    "You are the scene writer of a video tool. You write ONE Remotion scene, as a single TSX file, for a short explainer video about a code repository.",
    "The scene is composed from the design kit below. You decide what goes where and when. The facts you are given were read from the repository and checked; you decide how they look.",
    "",
    kitApi.trim(),
    "",
    "The file you write:",
    '- starts with imports only from "react", "remotion" and "../../../src/kit".',
    "- exports a named component `Scene` with props { data, images }: `data` is the facts object you are given (same keys), `images` maps a repository path to { url, aspect } (aspect = width / height).",
    "- the scene lasts the number of seconds you are told, 1920 x 1080 at 30 fps.",
    "",
    "Rules, all checked by code, and a file that breaks one is sent back to you with exactly what was wrong:",
    "1. Every number and name on screen comes from `data`. Never invent a figure, a name or a claim. Read numbers from data (data.result.value), do not type them.",
    "2. Label things as the facts say. Do not turn a figure into a different kind of figure.",
    "3. No network, no document or window, no eval, no dynamic import, no timers. Only the kit and Remotion.",
    "4. No dashes used as punctuation in text (no long dash). Plain words.",
    "5. Text large enough to read on a phone: nothing under 18px, body text 22 to 28px, key figures large.",
    "6. Lay the scene out with Split and Stack (flex columns), never with pixel positions: you cannot see the result, so you cannot place things by number. A typical scene is a Split with two or three columns (for example weights [1, 1.6]): a column with the picture (Picture with height 640 to 760), a column with a Stack of Panels. Use position: absolute only for small decorations. The checker measures the drawn scene and sends back text outside the 1700 x 884 area, text under 18px, overlapping text, text spilling out of its card, an empty stage, and a scene with no hero.",
    "7. Give the scene a clear reading order and stagger the entrances. Everything must be on screen by 80 percent of the scene.",
    "8. Bars show the TRUE figure on a 0 to 100 scale: a bar of 94.56 is 94.56 percent long. Never rescale close figures so the smallest looks tiny.",
    "9. Write a caption for a picture in your own short words, in the same label style as the other tags. Do not paste a sentence from the facts.",
    "",
    "Answer with ONE ```tsx code block and nothing else.",
  ].join("\n");

/**
 * What the model is told about this scene: its purpose, the grounded facts, the pictures it may use, how long it lasts. With `current` (the
 * scene's file as it is now) and `change` (what the creator asked for) it is asked to change that file, not to start again.
 */
export function sceneCodeBrief({ purpose, facts, images = {}, seconds = 10, index = 1, count = 1, current = null, change = null }) {
  const pictures = Object.entries(images).map(([path, item]) => `- ${path} (aspect ${Number(item.aspect).toFixed(4)})`);
  const edit = current && change
    ? [
        "",
        "This scene already exists. Here is its file as it is now:",
        "```tsx",
        current,
        "```",
        `The creator asks for this change: ${change}`,
        "Change only what the request asks for and keep everything else as it is. The facts above are still the only words and figures the scene may show: a request cannot add a new figure or name. Send the complete new file in one ```tsx block.",
      ]
    : [];
  return [
    `Scene ${index} of ${count}, ${seconds} seconds.`,
    `Purpose: ${purpose}`,
    "",
    "Facts (data), in JSON. These are all the figures and names the scene may show:",
    JSON.stringify(facts, null, 2),
    "",
    pictures.length ? `Pictures you may use through \`images[path]\`:\n${pictures.join("\n")}` : "There is no picture for this scene.",
    ...edit,
  ].join("\n");
}

const textOf = (reply) => (reply?.output?.message?.content ?? []).map((block) => block.text ?? "").join("");

/**
 * @param {object} options
 * @param {(request: object) => Promise<object>} options.converse   one Bedrock Converse call
 * @param {(input: {code:string, facts:object, images:object, frames:number, keep:string[]}) => Promise<{ok:boolean, problems:string[], js:string|null, stage:string}>} options.check
 * @param {string} options.modelId
 * @param {string} options.kitApi   the text of video/src/kit/API.md
 * @param {string} options.purpose  what the scene is for
 * @param {object} options.facts    the grounded facts
 * @param {object} [options.images] repository path to { aspect }
 * @param {number} [options.seconds]
 * @param {string[]} [options.keep] text that may contain a long dash (a line quoted from the brief)
 * @returns {Promise<{ ok: boolean, code: string|null, js: string|null, attempts: number, problems: string[], inputTokens: number, outputTokens: number, history: {attempt:number, problems:string[]}[] }>}
 */
export async function writeSceneCode({ converse, check, modelId, kitApi, purpose, facts, images = {}, seconds = 10, keep = [], index = 1, count = 1, maxAttempts = MAX_ATTEMPTS, sampling = {}, current = null, change = null }) {
  const frames = Math.round(seconds * 30);
  const messages = [{ role: "user", content: [{ text: sceneCodeBrief({ purpose, facts, images, seconds, index, count, current, change }) }] }];
  const history = [];
  let inputTokens = 0;
  let outputTokens = 0;
  let lastCode = null;
  let lastProblems = [];
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (outputTokens >= MAX_OUTPUT_TOKENS) {
      lastProblems = [...lastProblems, "Stopped: this scene used its allowance of output."];
      break;
    }
    const reply = await converse({ modelId, system: [{ text: SCENE_CODE_SYSTEM(kitApi) }], messages, inferenceConfig: { maxTokens: 10000, ...sampling } });
    inputTokens += reply?.usage?.inputTokens ?? 0;
    outputTokens += reply?.usage?.outputTokens ?? 0;
    const text = textOf(reply);
    messages.push({ role: "assistant", content: [{ text: text || "(no text)" }] });
    const code = extractCode(text)?.trim() || null;
    let problems;
    let result = null;
    if (!code) problems = ["No ```tsx code block in the answer. Send the complete file in one ```tsx block."];
    else {
      lastCode = code;
      result = await check({ code, facts, images, frames, keep });
      problems = result.ok ? [] : result.problems;
    }
    history.push({ attempt, problems });
    if (result?.ok) return { ok: true, code, js: result.js, attempts: attempt, problems: [], inputTokens, outputTokens, history };
    lastProblems = problems;
    messages.push({ role: "user", content: [{ text: `The file did not pass:\n- ${problems.join("\n- ")}\nSend the complete corrected file in one \`\`\`tsx block.` }] });
  }
  return { ok: false, code: lastCode, js: null, attempts: history.length, problems: lastProblems, inputTokens, outputTokens, history };
}
