// A storyboard: the plan for a short video made of text cards and diagrams. The AI helper writes one,
// the code checks it (here), the creator reviews it, and accepting turns it into an ordinary tour that
// can be edited, narrated and exported. No dependencies, so the worker and the browser share it.
//
//   { title, scenes: [ { layout, seconds, lines: [text, ...], narration?: text, diagram?: {name, nodes, edges}, picture?: {path} } ] }
//
// A "picture" scene shows one image from the repository itself (a logo, a screenshot). `picture.path` is the image's path in the
// imported commit. The worker checks that it exists; accepting the plan copies it into the tour as a picture the creator owns.
//
// `narration` is what the presenter says over the scene, written to be read aloud. It becomes the scene's script: the creator reads it
// while recording, and a made voice could read it later.
//
// The model never chooses positions or sizes. It picks one of five layouts and writes the lines, and
// `storyboardToScenes` puts them where a title, a statement, a caption or an end card belongs.
import { HEAT_LIMITS, LAYER_CARD_LIMITS, TOUR_LIMITS } from "./tour-schema.js";
import { LEFT_ALIGNED, checkStyle } from "./styles.js";

// result: a picture with a result card beside it (bars and figures). steps: numbered step cards. stats: a row of big figures.
export const LAYOUTS = ["title", "statement", "diagram", "picture", "code", "end", "result", "steps", "stats"];
// How much the video moves. The model picks one word for the whole video; the code decides what that means (which entrances, how fast,
// whether pictures drift, whether the camera creeps in, how scenes give way to each other, how captions look).
export const LOOKS = ["calm", "lively", "punchy"];
export const DEFAULT_LOOK = "lively";
export const STORYBOARD_LIMITS = {
  minScenes: 3,
  maxScenes: 10,
  minSeconds: 2,
  maxSeconds: 20,
  maxTotalSeconds: 180,
  maxDiagrams: 3,
  maxPictures: 4,
  maxCodeScenes: 3,
  maxCodeSteps: 3,
  maxCodeFocusLines: 24,
  codeTextLength: 3800,
  titleLength: 120,
  firstLine: 70,
  otherLine: 120,
  narration: 600,
  wordsPerSecond: 3,
  lines: { title: [1, 2], statement: [1, 4], diagram: [1, 1], picture: [1, 2], code: [1, 1], end: [1, 3], result: [1, 2], steps: [1, 2], stats: [1, 2] },
  maxBlocks: 4,
};

// A dash used as a pause is a mark of machine-written text, and our writing rules forbid it.
const DASHES = /[\u2013\u2014]/;
// Words that mean "a figure goes here" or "not known yet". A video must not show them as if they were content.
const PLACEHOLDER = /\b(?:TBD|TBA|TODO|N\/A|lorem ipsum|to be determined|yet to be determined|coming soon|placeholder)\b/i;
// Pieces of the tool call that ended up inside the words ("picture={", "path="). Real lines and narration are plain words.
const LEAKED_SYNTAX = /[{}]|\b[a-z_]{2,}=/i;
const PLACEHOLDER_MESSAGE = "is a placeholder, not a fact. Leave out what the files do not state, or use a figure or claim that they do.";
// A file path on screen reads as a note to self. The diagram's code references carry the locations.
const FILE_PATH = /(?:^|\s)[\w.-]+(?:\/[\w.-]+)+\.[A-Za-z]{1,5}(?=$|[\s,.;:)])/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const clean = (value) => String(value ?? "").replace(CONTROL, "").replace(/\s+/g, " ").trim();

/**
 * The pieces of a brief that are in quotation marks and long enough to be a line the creator wants word for word ("End with: ...").
 * Quotes with fewer than 12 characters are emphasis, not a line to keep.
 */
export function quotedStrings(brief) {
  const found = [];
  for (const match of String(brief ?? "").matchAll(/["\u201c]([^"\u201c\u201d]{12,200})["\u201d]/g)) found.push(clean(match[1]));
  return [...new Set(found)];
}
/**
 * Checks words that are to be said aloud (a scene's narration, a chat answer's script). Returns the cleaned text and the problems found.
 * The same writing rules as the storyboard: no dashes as punctuation, no file path read aloud, a limit on length.
 */
export function checkNarration(value, where = "the script") {
  const text = clean(value);
  const problems = [];
  if (text.length > STORYBOARD_LIMITS.narration) problems.push(`${where} is at most ${STORYBOARD_LIMITS.narration} characters (it has ${text.length}). Shorten it.`);
  if (DASHES.test(text)) problems.push(`${where}: do not use dashes as punctuation. Use a comma or a full stop.`);
  if (FILE_PATH.test(text)) problems.push(`${where}: do not read a file path aloud. Say what the code does in words.`);
  return { text, problems };
}

// Numbers on screen must come from the repository. A figure the model made up is the worst mistake a video about results can make, so the
// worker passes `grounded(text)`, which returns the numbers of the text that appear nowhere in what the agent has read. Tests and the browser
// pass nothing and skip the check.
const NUMBER = /\d+(?:[.,]\d+)*/g;
export const numbersIn = (text) => String(text ?? "").match(NUMBER) ?? [];
/** The multi-digit numbers of `text` that do not occur in `corpus` (as the same digits, with or without a thousands comma). */
export function missingNumbers(text, corpus) {
  const body = String(corpus ?? "");
  const flat = body.replace(/(\d),(?=\d{3}\b)/g, "$1");
  // A whole figure: "85" is not found inside "0.85", "1985" or "85.5", which are other numbers.
  const found = (haystack, token) => new RegExp(`(?<!\\d)(?<!\\d\\.)${token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\d)(?!\\.\\d)`).test(haystack);
  // Digits that are part of a name (ResNet50, DenseNet121, EfficientNet-B0, VGG-16, COVID-19) are not figures: nobody can have made them up.
  const figures = [...String(text ?? "").matchAll(NUMBER)].filter((match) => !/[A-Za-z]-?$/.test(String(text).slice(Math.max(0, match.index - 2), match.index))).map((match) => match[0]);
  return figures.filter((token) => token.replace(/\D/g, "").length > 1 && !found(body, token) && !found(flat, token.replace(/(\d),(?=\d{3}\b)/g, "$1")));
}
const safePath = (value) => {
  const path = typeof value === "string" ? value.replace(CONTROL, "").trim() : "";
  return path && path.length <= 1024 && !path.startsWith("/") && !path.split("/").some((part) => part === ".." || part === ".") ? path : "";
};
/** Checks one piece of on-screen text of a block. Returns the cleaned text. */
function blockText(value, where, label, max, problems, { optional = false } = {}) {
  const text = clean(value);
  if (!text) {
    if (!optional) problems.push(`${where}: ${label} is missing.`);
    return "";
  }
  if (text.length > max) problems.push(`${where}: ${label} is at most ${max} characters (it has ${text.length}). Cut it to about ${Math.floor(max * 0.8)} characters; a count that is only close still fails. It was: "${text.slice(0, 160)}"`);
  if (DASHES.test(text)) problems.push(`${where}: ${label} must not use dashes as punctuation. Use a comma or a full stop.`);
  if (FILE_PATH.test(text)) problems.push(`${where}: ${label} must not be a file path.`);
  if (PLACEHOLDER.test(text)) problems.push(`${where}: ${label} ${PLACEHOLDER_MESSAGE}`);
  return text;
}
function readHeat(raw, where, problems) {
  if (raw === undefined || raw === null) return null;
  const { x, y, r } = raw;
  if (![x, y, r].every((n) => typeof n === "number" && Number.isFinite(n)) || x < 0 || x > 100 || y < 0 || y > 100 || r < HEAT_LIMITS.minRadius || r > HEAT_LIMITS.maxRadius) {
    problems.push(`${where}: picture.heat is {x, y, r}: x and y from 0 to 100 (percent of the picture), r from ${HEAT_LIMITS.minRadius} to ${HEAT_LIMITS.maxRadius}.`);
    return null;
  }
  return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, r: Math.round(r * 10) / 10 };
}
/**
 * Checks the shape of a storyboard. Diagrams inside it are only checked for being there: the worker checks
 * their code references against the repository.
 * @param {object} input
 * @param {{maxSeconds?: number | null, needDiagram?: boolean, grounded?: ((text: string) => string[]) | null, verbatim?: string[], single?: boolean}} [options]
 * @returns {{ok: true, storyboard: object} | {ok: false, problems: string[]}}
 */
export function checkStoryboard(input, { maxSeconds = null, needDiagram = false, grounded = null, verbatim = [], single = false } = {}) {
  const problems = [];
  // Words the creator put in quotes in the brief are theirs, so they are kept exactly, dash and all. Only these exact lines are exempt.
  const mine = new Set(verbatim.map(clean).filter(Boolean));
  const L = STORYBOARD_LIMITS;
  const title = clean(input?.title);
  if (!title) problems.push(`title is missing. Send a "title" field at the top level of the storyboard, next to "scenes": the name of the whole video, 1 to ${L.titleLength} characters.`);
  else if (title.length > L.titleLength) problems.push(`title must be 1 to ${L.titleLength} characters, it is ${title.length}.`);
  if (DASHES.test(title)) problems.push("title: do not use dashes as punctuation. Use a comma or a full stop.");
  const look = input?.look === undefined ? DEFAULT_LOOK : input.look;
  if (!LOOKS.includes(look)) problems.push(`look must be one of ${LOOKS.join(", ")}.`);
  const source = Array.isArray(input?.scenes) ? input.scenes : [];
  // `single` checks ONE scene of a larger video on its own: the count, and which scene is first or last, are the outline's business.
  if (!single && (source.length < L.minScenes || source.length > L.maxScenes)) problems.push(`Give ${L.minScenes} to ${L.maxScenes} scenes (you gave ${source.length}).`);
  const scenes = [];
  let total = 0;
  let diagrams = 0;
  let pictures = 0;
  let codeScenes = 0;
  let blocks = 0;
  const unread = (text, at) => {
    const missing = grounded ? grounded(text) : [];
    if (missing.length) problems.push(`${at}: ${missing.map((n) => `"${n}"`).join(", ")} ${missing.length === 1 ? "is" : "are"} not in anything you have read. Use only figures from the repository (read the file that has them), or leave the number out.`);
  };
  source.slice(0, L.maxScenes).forEach((scene, index) => {
    const where = `scene ${index + 1}`;
    const layout = scene?.layout;
    if (!LAYOUTS.includes(layout)) return problems.push(`${where}: layout must be one of ${LAYOUTS.join(", ")}.`);
    if (!single && layout === "title" && index !== 0) problems.push(`${where}: a title scene can only be the first scene.`);
    if (!single && layout === "end" && index !== source.length - 1) problems.push(`${where}: an end scene can only be the last scene.`);
    let seconds = Number(scene?.seconds);
    if (!Number.isFinite(seconds) || seconds < L.minSeconds || seconds > L.maxSeconds) problems.push(`${where}: seconds must be from ${L.minSeconds} to ${L.maxSeconds}.`);
    const lines = (Array.isArray(scene?.lines) ? scene.lines : []).map(clean).filter(Boolean);
    const [min, max] = L.lines[layout];
    if (lines.length < min || lines.length > max) problems.push(`${where}: a ${layout} scene needs ${min === max ? min : `${min} to ${max}`} line${max === 1 ? "" : "s"} (you gave ${lines.length}).`);
    lines.forEach((line, lineIndex) => {
      const limit = lineIndex === 0 ? L.firstLine : L.otherLine;
      if (line.length > limit) problems.push(`${where}, line ${lineIndex + 1}: at most ${limit} characters (it has ${line.length}). Cut it to about ${Math.floor(limit * 0.8)} characters; a count that is only close still fails.`);
      if (DASHES.test(line) && !mine.has(line)) problems.push(`${where}, line ${lineIndex + 1}: do not use dashes as punctuation. Use a comma or a full stop.`);
      if (LEAKED_SYNTAX.test(line)) problems.push(`${where}, line ${lineIndex + 1}: "${line.slice(0, 40)}" looks like part of the tool call, not words. Put picture, result and code in their own fields and keep the lines to plain words.`);
      if (PLACEHOLDER.test(line)) problems.push(`${where}, line ${lineIndex + 1}: "${line.slice(0, 60)}" ${PLACEHOLDER_MESSAGE}`);
      if (FILE_PATH.test(line)) problems.push(`${where}, line ${lineIndex + 1}: do not put a file path on screen. Say what the code does in words. The diagram's references already point at the file.`);
    });
    lines.forEach((line, lineIndex) => unread(line, `${where}, line ${lineIndex + 1}`));
    const narration = clean(scene?.narration);
    unread(narration, `${where}, the narration`);
    if (narration.length > L.narration) problems.push(`${where}: the narration is at most ${L.narration} characters (it has ${narration.length}). Shorten it.`);
    if (DASHES.test(narration)) problems.push(`${where}: do not use dashes as punctuation in the narration. Use a comma or a full stop.`);
    if (LEAKED_SYNTAX.test(narration)) problems.push(`${where}: the narration looks like part of the tool call, not words.`);
    if (PLACEHOLDER.test(narration)) problems.push(`${where}: the narration ${PLACEHOLDER_MESSAGE}`);
    if (FILE_PATH.test(narration)) problems.push(`${where}: do not read a file path aloud in the narration. Say what the code does in words.`);
    // About three words a second is a comfortable speaking pace. Much more than the scene allows cannot be said in time.
    const words = narration ? narration.split(" ").length : 0;
    // A scene that is too short for its words is made as long as the words need, not refused: the model gains nothing from being sent
    // back to do arithmetic, and each round trip costs tokens. Only words that cannot fit even the longest scene are refused. The total
    // length is checked below, so a video that must stay short still has to cut words.
    if (Number.isFinite(seconds) && words > Math.ceil(seconds * L.wordsPerSecond) + 6) {
      const needed = Math.ceil((words - 6) / L.wordsPerSecond);
      if (needed <= L.maxSeconds) seconds = Math.max(seconds, needed);
      else problems.push(`${where}: the narration has ${words} words, too many for one scene (the longest is ${L.maxSeconds} seconds). Shorten it or split it into two scenes.`);
    }
    const made = { layout, seconds: Math.round(seconds), lines, ...(narration ? { narration } : {}) };
    if (layout === "diagram") {
      diagrams += 1;
      if (!scene?.diagram || typeof scene.diagram !== "object") problems.push(`${where}: a diagram scene needs a diagram with nodes, edges and code references.`);
      else made.diagram = scene.diagram;
    }
    if (layout === "picture") {
      pictures += 1;
      const path = typeof scene?.picture?.path === "string" ? scene.picture.path.replace(CONTROL, "").trim() : "";
      if (!path || path.length > 1024 || path.startsWith("/") || path.split("/").some((part) => part === ".." || part === ".")) problems.push(`${where}: a picture scene needs picture.path, the path of an image from list_images.`);
      else made.picture = { path };
    }
    if (layout === "result") {
      blocks += 1;
      const raw = scene?.result ?? {};
      const C = LAYER_CARD_LIMITS;
      const at = `${where}, result`;
      const heading = blockText(raw.heading, at, "heading", C.heading, problems);
      const badge = blockText(raw.badge, at, "badge", C.badge, problems, { optional: true });
      const note = blockText(raw.note, at, "note", C.note, problems, { optional: true });
      for (const text of [heading, badge, note]) unread(text, at);
      const source_rows = Array.isArray(raw.rows) ? raw.rows : [];
      if (source_rows.length < 1 || source_rows.length > C.maxRows) problems.push(`${at}: give 1 to ${C.maxRows} rows (you gave ${source_rows.length}). Each row is {label, value, text}: the label, the bar length 0 to 100, and the figure as text.`);
      const rows = [];
      source_rows.slice(0, C.maxRows).forEach((row, i) => {
        const here = `${at} row ${i + 1}`;
        const label = blockText(row?.label, here, "label", C.label, problems);
        const text = blockText(row?.text, here, "text (the figure, like 96.75%)", C.figure, problems);
        if (text && !/\d/.test(text)) problems.push(`${here}: "${text}" is not a figure. A result row is a measured number from the files, such as 96.75%. If the files state no figures for this scene, do not make any up: send the scene again with layout "statement" and say what the files do say in 1 to 4 lines.`);
        const value = Number(row?.value);
        if (!Number.isFinite(value) || value < 0 || value > 100) problems.push(`${here}: value is the bar length, a number from 0 to 100.`);
        else if (/%\s*$/.test(text) && Math.abs(parseFloat(text) - value) > 0.6) problems.push(`${here}: the bar value ${value} does not match the figure ${text}. Use the same number.`);
        unread(text, here);
        if (Number.isFinite(value)) rows.push({ label, value: Math.round(value * 100) / 100, text });
      });
      made.result = { heading, ...(badge ? { badge } : {}), rows, ...(note ? { note } : {}) };
      if (scene?.picture !== undefined && scene?.picture !== null) {
        const path = safePath(scene.picture?.path);
        if (!path) problems.push(`${where}: picture.path must be the path of an image from list_images.`);
        else {
          pictures += 1;
          const heat = readHeat(scene.picture.heat, where, problems);
          made.picture = { path, ...(heat ? { heat } : {}) };
        }
      }
    }
    if (layout === "steps") {
      blocks += 1;
      const C = LAYER_CARD_LIMITS;
      const source_items = Array.isArray(scene?.steps) ? scene.steps : [];
      if (source_items.length < C.minSteps || source_items.length > C.maxSteps) problems.push(`${where}: give ${C.minSteps} to ${C.maxSteps} steps (you gave ${source_items.length}). Each step is {label, detail?}.`);
      const items = [];
      source_items.slice(0, C.maxSteps).forEach((item, i) => {
        const here = `${where}, step ${i + 1}`;
        const label = blockText(item?.label, here, "label", C.label, problems);
        const detail = blockText(item?.detail, here, "detail", C.detail, problems, { optional: true });
        unread(label, here);
        unread(detail, here);
        items.push({ label, ...(detail ? { detail } : {}) });
      });
      made.steps = items;
    }
    if (layout === "stats") {
      blocks += 1;
      const C = LAYER_CARD_LIMITS;
      const source_items = Array.isArray(scene?.stats) ? scene.stats : [];
      if (source_items.length < 1 || source_items.length > C.maxStats) problems.push(`${where}: give 1 to ${C.maxStats} stats (you gave ${source_items.length}). Each is {value, label}: the figure as text, and what it measures.`);
      const items = [];
      source_items.slice(0, C.maxStats).forEach((item, i) => {
        const here = `${where}, stat ${i + 1}`;
        const value = blockText(item?.value, here, "value (the figure, like 96.75%)", C.figure, problems);
        const label = blockText(item?.label, here, "label", C.label, problems);
        unread(value, here);
        unread(label, here);
        items.push({ value, label });
      });
      made.stats = items;
    }
    if (layout === "code") {      codeScenes += 1;
      const steps = Array.isArray(scene?.code) ? scene.code : [];
      if (steps.length < 1 || steps.length > L.maxCodeSteps) problems.push(`${where}: a code scene needs 1 to ${L.maxCodeSteps} code steps, each {path, from, to}.`);
      const made_steps = [];
      steps.slice(0, L.maxCodeSteps).forEach((step, i) => {
        const path = typeof step?.path === "string" ? step.path.replace(CONTROL, "").trim() : "";
        const from = Number(step?.from);
        const to = Number(step?.to);
        if (!path || path.length > 1024 || path.startsWith("/") || path.split("/").some((part) => part === ".." || part === ".")) return problems.push(`${where}, code step ${i + 1}: path must be a file path from the repository.`);
        if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from) return problems.push(`${where}, code step ${i + 1}: from and to must be whole line numbers with from at most to.`);
        if (to - from + 1 > L.maxCodeFocusLines) return problems.push(`${where}, code step ${i + 1}: show at most ${L.maxCodeFocusLines} lines in focus (this is ${to - from + 1}). Pick the lines that matter.`);
        const label = clean(step?.label).slice(0, 80);
        made_steps.push({ path, from, to, ...(label ? { label } : {}) });
      });
      if (made_steps.length === steps.length && made_steps.length > 0) made.code = made_steps;
      // The worker adds the lines themselves (code_steps) after it has read the files; a stored plan keeps them.
      if (made.code && Array.isArray(scene?.code_steps) && scene.code_steps.length === made.code.length) made.code_steps = scene.code_steps;
    }    total += Number.isFinite(seconds) ? Math.round(seconds) : 0;
    scenes.push(made);
  });
  if (needDiagram && diagrams === 0) problems.push("Make one of the middle scenes a diagram scene (layout diagram) with 3 or 4 boxes that have one or two word labels (a box for real code has a code reference; a box for an idea may have none). The video lights each box in turn, so put the boxes in the order the work happens. Shorten the other scenes to fit.");
  if (codeScenes > L.maxCodeScenes) problems.push(`Use at most ${L.maxCodeScenes} code scenes (you used ${codeScenes}).`);
  if (blocks > L.maxBlocks) problems.push(`Use at most ${L.maxBlocks} result, steps or stats scenes (you used ${blocks}).`);
  if (pictures > L.maxPictures) problems.push(`Use at most ${L.maxPictures} picture scenes (you used ${pictures}).`);
  if (diagrams > L.maxDiagrams) problems.push(`Use at most ${L.maxDiagrams} diagram scenes (you used ${diagrams}).`);
  const limit = Math.min(L.maxTotalSeconds, maxSeconds ?? L.maxTotalSeconds);
  // A made voice speaks about 2.5 words a second and the scene lasts as long as the voice, so for a short video the words are the length.
  if (maxSeconds) {
    const spoken = scenes.reduce((sum, scene) => sum + (scene.narration ? scene.narration.split(" ").length : 0), 0);
    const room = Math.ceil(maxSeconds * 3);
    if (spoken > room) problems.push(`The narration adds up to ${spoken} words, but a ${maxSeconds} second video can hold about ${room}. Cut at least ${spoken - room} ${spoken - room === 1 ? "word" : "words"} from the narration, from the longest scene first.`);
  }
  // Over the limit by a few seconds is the model's arithmetic, not a bad plan, so the scenes are shortened for it: one second at a time off
  // the scene with the most room left (its seconds minus what its own narration needs, and never under the shortest scene). Only a plan
  // that cannot fit even at the shortest is sent back, and then it is told to use fewer scenes.
  const floorOf = (scene) => Math.max(L.minSeconds, scene.narration ? Math.ceil((scene.narration.split(" ").length - 6) / L.wordsPerSecond) : 0);
  while (total > limit) {
    const room = scenes.map((scene, index) => ({ index, spare: scene.seconds - floorOf(scene) })).sort((x, y) => y.spare - x.spare)[0];
    if (!room || room.spare < 1) break;
    scenes[room.index].seconds -= 1;
    total -= 1;
  }
  if (total > limit) problems.push(`The scenes add up to ${total} seconds even at their shortest. Keep the whole video to ${limit} seconds or less: use fewer scenes or fewer words.`);
  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, storyboard: { title, scenes, look } };
}

/**
 * The look of the whole video, applied to the layers of one scene. "lively" is the base. "calm" fades everything in slowly and lets
 * pictures drift gently. "punchy" keeps the entrances but makes them quick with an overshoot, brings lines in sooner, and lets
 * pictures drift further.
 */
function styled(layers, look, scene) {
  if (look === "lively" || !LOOKS.includes(look)) return layers;
  return layers.map((layer) => {
    const at = layer.start_ms ?? 0;
    const start = look === "calm" ? Math.round(at * 1.3) : Math.round(at * 0.6);
    const base = { ...layer, ...(start > 0 ? { start_ms: start } : {}) };
    const animate = look === "calm" ? { in: "fade", ms: 1000, ease: "out" } : { ...layer.animate, ms: 450, ease: "back" };
    if (layer.kind === "image") animate.drift = look === "calm" ? { from: 100, to: 115, x: 0, y: 0 } : { from: 100, to: 125, x: 0, y: 0 };
    return { ...base, animate };
  });
}
/** A slow camera move for a scene, by the look of the video. "lively" has none. */
export function cameraFor(scene, look) {
  if (look === "calm") return scene.layout === "diagram" || scene.layout === "picture" ? { move: "push-in", amount: 6 } : null;
  if (look === "punchy") return scene.layout === "end" ? null : { move: "push-in", amount: 12 };
  return null;
}
/** What the whole tour gets from the look: how scenes give way to each other and how the captions are drawn. */
export function tourSettingsFor(look, styleId = "cinematic") {
  // The monitor frame, the depth backdrop, glow and light leaks belong to Cinematic Tech. The other styles draw their own backdrop and frame,
  // so the finishing effects that would paint over them are not switched on.
  if (styleId !== "cinematic") {
    const calm = look === "calm";
    const punchy = look === "punchy";
    return { ...(calm ? { transition: { type: "fade", ms: 700 } } : punchy ? { transition: { type: "slide", ms: 350 }, caption_style: "pop" } : {}), fx: { breathe: true, clean_boxes: true } };
  }
  // The finishing effects chosen here are the ones that cost almost nothing to export (see exporter/src/remotion.mjs, renderLimit): the
  // monitor frame and the "depth" backdrop are plain shapes. The other moving backdrops, grain and motion blur make a video slower to
  // draw, so those are the creator's choice in the studio.
  if (look === "calm") return { transition: { type: "fade", ms: 700 }, fx: { vignette: true, breathe: true, clean_boxes: true, hud: true, backdrop: "depth" } };
  if (look === "punchy") return { transition: { type: "slide", ms: 350 }, caption_style: "pop", fx: { vignette: true, glow: true, leaks: true, breathe: true, clean_boxes: true, hud: true, backdrop: "depth" } };
  return { fx: { vignette: true, glow: true, breathe: true, clean_boxes: true, hud: true, backdrop: "depth" } };
}
const text = (value, size, style, x, y, w, extra = {}) => ({ kind: "text", text: value, size, style, x, y, w, ...extra });
// The thin rule under a headline: a shape in the accent colour, centred, 30% of the stage wide.
// Where a display headline, the rule under it and the line below it go. The headline is large capitals in a wide serif, about 15
// characters to a line, so a long one wraps; the block is centred on the same spot whatever its length, and the rule follows its last line.
function lockup(headline, centre) {
  // A long headline (a whole closing line) is set smaller, so it takes two lines and not five.
  const size = headline.length > 36 ? "medium" : "large";
  const perLine = size === "large" ? 15 : 30;
  const lineHeight = size === "large" ? 900 : 560;
  const lines = Math.min(4, Math.max(1, Math.ceil(headline.length / perLine)));
  const top = Math.round(centre - (lines * lineHeight) / 2);
  const ruleY = top + lines * lineHeight + 250;
  return { top, ruleY, nextY: ruleY + 350, size };
}
const rule = (y, width = 3000) => ({ kind: "shape", shape: "rect", fill: "flame", x: width === 3000 ? 3500 : 800, y, w: width, h: 100, opacity: 70 });

/**
 * The layers of one scene, placed by layout, with how they come in. Positions are tenths of a percent of the stage.
 * Lines come in one after another (each a little later than the one before), so a viewer reads them in order.
 * `assetFor(path)` gives the id of the picture made from a repository image; with none, a picture scene shows only its caption.
 */
export function layersFor(scene, assetFor = () => null, look = DEFAULT_LOOK, index = 0) {
  return styled(plainLayersFor(scene, assetFor, index), look, scene);
}
function plainLayersFor(scene, assetFor, index = 0) {
  const [first, ...rest] = scene.lines;
  const come = (layer, preset, at = 0, ms = 700, ease = "out") => ({ ...layer, ...(at > 0 ? { start_ms: at } : {}), animate: { in: preset, ms, ease } });
  const step = 650;
  if (scene.layout === "picture") {
    const asset = scene.picture ? assetFor(scene.picture.path) : null;
    const name = scene.picture?.path.split("/").pop() ?? "picture";
    const wraps = first.length > 40;
    return [
      ...(asset ? [come({ kind: "image", asset, alt: `${name} from the repository`.slice(0, 200), x: 500, y: 500, w: 9000, fit_bottom: wraps ? 6700 : 7600 }, "zoom", 0, 900)] : []),
      // A caption of more than about 40 characters would wrap to two lines inside a big pill that covers the picture. It is set smaller,
      // the picture is made a little shorter, and the line under the pill moves down, so nothing overlaps and nothing runs off the bottom.
      come(text(first, wraps ? "small" : "medium", "pill", 1500, wraps ? 6950 : 7900, 7000, { align: "center" }), "slide-up", 500),
      ...rest.map((line, i) => come(text(line, "small", "plain", 1000, wraps ? 8450 : 8800, 8000, { align: "center", opacity: 80 }), "fade", 500 + (i + 1) * step)),
    ];
  }
  // A title lockup, as in a hand-made intro: the headline in the display serif, a rule that draws itself under it, then the line
  // below that comes in last. The rule sits below where a two line headline ends.
  if (scene.layout === "title") {
    const at = lockup(first, 4200);
    return [
      come(text(first, at.size, "display", 1000, at.top, 8000, { align: "center" }), "slide-up", 0, 1000),
      come(rule(at.ruleY), "wipe", 450, 900),
      ...rest.map((line, i) => come(text(line, "medium", "plain", 1500, at.nextY, 7000, { align: "center", opacity: 80 }), "fade", 1000 + i * step, 800)),
    ];
  }
  // The designed scenes read like a screen of a product: a headline at the top left, the block in the middle, a caption at the bottom.
  // The blocks draw their own staggered entrance from the moment their layer starts, so the layer itself only fades in.
  if (scene.layout === "result" || scene.layout === "steps" || scene.layout === "stats") {
    // A headline of more than about 34 characters wraps to a second line at this size; what is below it moves down to keep clear.
    const drop = first.length > 34 ? 900 : 0;
    const headline = come(text(first, "large", "plain", 600, scene.layout === "stats" ? 2500 : 600, 8800), "slide-up", 0, 800);
    const caption = rest.map((line, i) => come(text(line, "small", "plain", 600, 8650, 8800, { opacity: 80 }), "fade", 1500 + i * step));
    if (scene.layout === "steps") {
      return [headline, come({ kind: "steps", x: 600, y: 2800 + drop, w: 8800, items: scene.steps, columns: Math.min(Math.max(scene.steps.length <= 3 ? scene.steps.length : 4, 2), 4) }, "fade", 500, 500), ...caption];
    }
    if (scene.layout === "stats") return [headline, come({ kind: "stats", x: 600, y: 4500 + drop, w: 8800, items: scene.stats }, "fade", 500, 500), ...caption];
    const asset = scene.picture ? assetFor(scene.picture.path) : null;
    const name = scene.picture?.path.split("/").pop() ?? "picture";
    const card = { kind: "result", ...scene.result };
    return [
      headline,
      ...(asset ? [come({ kind: "image", asset, alt: `${name} from the repository`.slice(0, 200), x: 600, y: 2000 + drop, w: 3400, fit_bottom: 8350, ...(scene.picture.heat ? { heat: scene.picture.heat } : {}) }, "fade", 300, 700)] : []),
      come(asset ? { ...card, x: 4400, y: 2000 + drop, w: 5000 } : { ...card, x: 2000, y: 2300 + drop, w: 6000 }, "fade", 700, 500),
      ...caption,
    ];
  }
  if (scene.layout === "statement") {
    // Not a slide: a giant faint scene number stands behind the words, the headline reveals word by word, a rule draws itself under it,
    // and each supporting line arrives with its own marker. Nothing here is decoration the viewer has to read around.
    const wraps = first.length > 34 ? 900 : 0;
    const headline = come(text(first, "large", "plain", 800, 1500, 8400), "slide-up", 0, 900);
    headline.animate.text = "word";
    const numeral = index ? [{ ...come(text(String(index).padStart(2, "0"), "large", "numeral", 6000, 3400, 3800, { align: "right" }), "slide-left", 0, 1400), behind: true }] : [];
    const supporting = rest.flatMap((line, i) => {
      const y = 3700 + wraps + i * 1500;
      const at = 900 + i * step;
      return [come(text(line, "medium", "plain", 1150, y, 7800), "slide-right", at), come({ kind: "shape", shape: "diamond", fill: "flame", x: 650, y: y + 230, w: 140, h: 250 }, "pop", at, 500, "back")];
    });
    return [...numeral, headline, come(rule(3100 + wraps, 1200), "wipe", 500, 900), ...supporting];
  }
  if (scene.layout === "diagram") return [come(text(first, "medium", "pill", 2000, 7900, 6000, { align: "center" }), "pop", 600, 600, "back")];
  // A code scene is its code: the lines on screen are the code itself, so there is nothing to lay over it.
  if (scene.layout === "code") return [];
  // end card: name, one sentence, where to go next
  const [tagline, link] = rest;
  const at = lockup(first, 4000);
  return [
    come(text(first, at.size, "display", 1000, at.top, 8000, { align: "center" }), "pop", 0, 900, "back"),
    come(rule(at.ruleY), "wipe", 450, 900),
    ...(tagline ? [come(text(tagline, "medium", "plain", 1500, at.nextY, 7000, { align: "center", opacity: 80 }), "fade", 900, 800)] : []),
    ...(link ? [come(text(link, "small", "pill", 3000, 7300, 4000, { align: "center" }), "slide-up", 1500)] : []),
  ];
}
/** A layer set centred by the layouts, moved to the left margin for a style that sets its type flush left. Pictures, cards and the scene number stay where they are. */
function flushLeftLayer(layer) {
  if (layer.kind === "text" && layer.align === "center") return { ...layer, align: "left", x: 800, w: Math.min(layer.w, 8400) };
  if (layer.kind === "shape" && Math.abs(layer.x + layer.w / 2 - 5000) < 400) return { ...layer, x: 800 };
  return layer;
}
/**
 * Turns a checked storyboard into tour scenes. `diagramIds[i]` is the library diagram made for scene i (or null), and
 * `assetIds[path]` the picture made from the repository image at `path`.
 * Every scene gets a length of its own, so the tour plays by itself until the creator records over it.
 */
export function storyboardToScenes(storyboard, diagramIds = [], assetIds = {}, { offset = 0 } = {}) {
  const flushLeft = LEFT_ALIGNED.includes(storyboard.style?.id);
  // `offset` is how many scenes come before these ones in the finished video, so scene 4 built on its own is still called scene 4 and
  // gets the number 04 behind its words.
  return storyboard.scenes.map((scene, position) => {
    const index = position;
    const number = position + 1 + offset;
    const layers = layersFor(scene, (path) => assetIds[path] ?? null, storyboard.look ?? DEFAULT_LOOK, number).map((layer, i) => ({ key: `layer-${i + 1}`, ...(flushLeft ? flushLeftLayer(layer) : layer) }));
    const camera = cameraFor(scene, storyboard.look ?? DEFAULT_LOOK);
    const label = scene.layout === "diagram" ? scene.diagram?.name || scene.lines[0] : scene.lines[0];
    return {
      key: `scene-${number}`,
      title: clean(label).slice(0, TOUR_LIMITS.titleLength) || `Scene ${number}`,
      notes: (scene.narration ?? "").slice(0, TOUR_LIMITS.notesLength),
      recording: null,
      diagram_id: scene.layout === "diagram" ? (diagramIds[index] ?? null) : null,
      highlights: [],
      layers,
      duration_ms: scene.seconds * 1000,
      ...(scene.layout === "code" && Array.isArray(scene.code_steps) && scene.code_steps.length ? { code: scene.code_steps } : {}),
      ...(camera ? { camera } : {}),
    };
  });
}

// ---- The outline: step one of making a video ---------------------------------------------------------------------------------------------
// The helper first decides only WHAT the scenes are: for each, a layout, a length and one sentence saying what it is for. The creator
// reads and changes that list (it is short and plain), confirms it, and only then is each scene built, one at a time, in its own small
// step. A scene that fails to build can be built again without touching the others.
//
//   { title, look?, scenes: [ { layout, seconds, purpose, picture?: {path}, hints?: [path] } ] }
//
// `purpose` is for the builder and the creator, not for the screen. `picture.path` is an image the scene should use; `hints` are files
// worth reading for this scene (the builder reads them first and still checks every quote and figure against what it reads).
export const OUTLINE_LIMITS = { minScenes: 3, maxScenes: 10, minPurpose: 8, purpose: 220, hints: 3 };

/**
 * Checks an outline, whether the helper wrote it or the creator changed it. Returns the cleaned outline or what is wrong.
 * @returns {{ok: true, outline: object} | {ok: false, problems: string[]}}
 */
export function checkOutline(input, { maxSeconds = null } = {}) {
  const problems = [];
  const L = STORYBOARD_LIMITS;
  const O = OUTLINE_LIMITS;
  const title = clean(input?.title);
  if (!title) problems.push(`title is missing: the name of the whole video, 1 to ${L.titleLength} characters.`);
  else if (title.length > L.titleLength) problems.push(`title must be 1 to ${L.titleLength} characters, it is ${title.length}.`);
  const look = input?.look === undefined ? DEFAULT_LOOK : input.look;
  if (!LOOKS.includes(look)) problems.push(`look must be one of ${LOOKS.join(", ")}.`);
  const source = Array.isArray(input?.scenes) ? input.scenes : [];
  if (source.length < O.minScenes || source.length > O.maxScenes) problems.push(`Give ${O.minScenes} to ${O.maxScenes} scenes (there are ${source.length}).`);
  const scenes = [];
  const count = { diagram: 0, code: 0, picture: 0, block: 0 };
  let total = 0;
  source.slice(0, O.maxScenes).forEach((scene, index) => {
    const where = `scene ${index + 1}`;
    const layout = scene?.layout;
    if (!LAYOUTS.includes(layout)) return problems.push(`${where}: layout must be one of ${LAYOUTS.join(", ")}.`);
    if (layout === "title" && index !== 0) problems.push(`${where}: a title scene can only be the first scene.`);
    if (layout === "end" && index !== source.length - 1) problems.push(`${where}: an end scene can only be the last scene.`);
    const seconds = Math.round(Number(scene?.seconds));
    if (!Number.isFinite(seconds) || seconds < L.minSeconds || seconds > L.maxSeconds) problems.push(`${where}: seconds must be from ${L.minSeconds} to ${L.maxSeconds}.`);
    const purpose = clean(scene?.purpose);
    if (purpose.length < O.minPurpose) problems.push(`${where}: say in a sentence what this scene is for (at least ${O.minPurpose} characters).`);
    else if (purpose.length > O.purpose) problems.push(`${where}: the purpose is at most ${O.purpose} characters (it has ${purpose.length}).`);
    const made = { layout, seconds, purpose };
    if (scene?.picture !== undefined && scene?.picture !== null) {
      const path = safePath(scene.picture?.path);
      if (!path) problems.push(`${where}: picture.path must be the path of an image from list_images.`);
      else made.picture = { path };
    }
    if (scene?.hints !== undefined) {
      const hints = (Array.isArray(scene.hints) ? scene.hints : []).map(safePath).filter(Boolean);
      if (hints.length > O.hints) problems.push(`${where}: at most ${O.hints} files to read first (there are ${hints.length}).`);
      else if (hints.length) made.hints = hints;
    }
    if (layout === "diagram") count.diagram += 1;
    if (layout === "code") count.code += 1;
    if (layout === "picture" || made.picture) count.picture += 1;
    if (layout === "result" || layout === "steps" || layout === "stats") count.block += 1;
    total += Number.isFinite(seconds) ? seconds : 0;
    scenes.push(made);
  });
  if (count.diagram > L.maxDiagrams) problems.push(`Use at most ${L.maxDiagrams} diagram scenes (there are ${count.diagram}).`);
  if (count.code > L.maxCodeScenes) problems.push(`Use at most ${L.maxCodeScenes} code scenes (there are ${count.code}).`);
  if (count.picture > L.maxPictures) problems.push(`Use at most ${L.maxPictures} scenes with a picture (there are ${count.picture}).`);
  if (count.block > L.maxBlocks) problems.push(`Use at most ${L.maxBlocks} result, steps or stats scenes (there are ${count.block}).`);
  const limit = Math.min(L.maxTotalSeconds, maxSeconds ?? L.maxTotalSeconds);
  if (total > limit) problems.push(`The scenes add up to ${total} seconds. Keep the whole video to ${limit} seconds or less.`);
  // The visual style the video was given (chosen by the creator, or by the helper with a reason). Optional: no style is the default look.
  if (input?.style !== undefined) for (const problem of checkStyle(input.style, "style")) problems.push(`${problem.path}: ${problem.message}`);
  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, outline: { title, look, scenes, ...(input?.style !== undefined ? { style: input.style } : {}) } };
}

/** Words in a scene's purpose that say it shows a picture. "image" and "MRI" are left out: a repository about medical image models says them in every sentence. */
const PICTURE_WORDS = /\b(?:samples?|screenshots?|photos?|pictures?|scans?|heat ?maps?|overlays?|grad-?cam)\b/i;
/**
 * A scene whose purpose says it shows a sample, a screenshot or a scan, in a repository that has pictures, must carry one. Otherwise the
 * scene builder has nothing to show and the scene ends up as words about a picture nobody sees. Returns what to fix, one line each.
 * @param {{scenes: Array<{layout: string, purpose: string, picture?: {path: string}}>}} outline
 * @param {{imageCount: number}} options
 */
export function outlinePictureProblems(outline, { imageCount }) {
  if (!(imageCount > 0)) return [];
  const problems = [];
  (outline?.scenes ?? []).forEach((scene, index) => {
    // A code scene shows code, and the title and end scenes are words: none of them needs a picture even if the purpose names a scan.
    // A steps or stats scene lists stages or figures, and a stage may be called "Grad-CAM" without the scene showing one.
    if (scene.picture || ["picture", "code", "title", "end", "steps", "stats"].includes(scene.layout)) return;
    const word = PICTURE_WORDS.exec(scene.purpose ?? "");
    if (word) problems.push(`scene ${index + 1}: the purpose talks about a "${word[0]}" but the scene has no picture. Add "picture": {"path"} with one image from list_images (look at it with view_image). If no image in the repository really shows it, do not keep the word: change the layout to "statement" or "steps" and describe the idea in words.`);
  });
  return problems;
}
/** One scene, checked on its own (the outline decided where it sits). Same rules as a whole plan, without the rules about the whole. */
const DANGLING = /\s+(?:and|or|of|the|a|an|with|to|for|in|on|by|that|which|from|into|as|is|are)$/i;
/** Cuts text to at most `max` characters at a word (or, with `sentences`, a sentence) end, without a dangling "and" or "of". */
export function fitText(value, max, { sentences = false } = {}) {
  let text = clean(value);
  if (text.length <= max) return text;
  if (sentences) {
    const ends = [...text.slice(0, max).matchAll(/[.!?](?=\s|$)/g)];
    const last = ends.length ? ends[ends.length - 1].index + 1 : -1;
    if (last >= max * 0.4) return text.slice(0, last);
  }
  const space = text.slice(0, max + 1).lastIndexOf(" ");
  text = space >= max * 0.5 ? text.slice(0, space) : text.slice(0, max);
  for (let guard = 0; guard < 6; guard += 1) {
    const next = text.replace(/[\s,;:\-]+$/, "").replace(DANGLING, "");
    if (next === text) break;
    text = next;
  }
  return text;
}
/**
 * A copy of a scene with text that is too long cut to the limits, and extra lines dropped. For a model that keeps sending the same
 * over-long line after being told: the creator can still edit the words in the editor, and a scene with a cut headline is better than
 * no scene. Only length is changed. Figures, quotes the creator wrote and everything else are left as they are.
 */
export function shortenScene(scene, { keep = [] } = {}) {
  if (!scene || typeof scene !== "object") return scene;
  const L = STORYBOARD_LIMITS;
  const quoted = new Set(keep.map(clean));
  const max = L.lines[scene.layout]?.[1];
  const lines = Array.isArray(scene.lines) ? scene.lines.slice(0, max ?? scene.lines.length).map((line, i) => (quoted.has(clean(line)) ? line : fitText(line, i === 0 ? L.firstLine : L.otherLine))) : scene.lines;
  const out = { ...scene, lines };
  if (typeof scene.narration === "string") out.narration = fitText(scene.narration, L.narration, { sentences: true });
  if (scene.result && typeof scene.result === "object") {
    const C = LAYER_CARD_LIMITS;
    out.result = { ...scene.result };
    if (typeof out.result.heading === "string") out.result.heading = fitText(out.result.heading, C.heading);
    if (typeof out.result.badge === "string") out.result.badge = fitText(out.result.badge, C.badge);
    if (typeof out.result.note === "string") out.result.note = fitText(out.result.note, C.note);
    if (Array.isArray(out.result.rows)) out.result.rows = out.result.rows.map((row) => (row && typeof row.label === "string" ? { ...row, label: fitText(row.label, C.label) } : row));
  }
  // Step cards and stats: a label or detail a few characters over its limit is cut at a word, the way a headline is. Extra cards are dropped.
  const CARD = LAYER_CARD_LIMITS;
  if (Array.isArray(scene.steps)) {
    out.steps = scene.steps.slice(0, CARD.maxSteps).map((item) => (item && typeof item === "object" ? { ...item, ...(typeof item.label === "string" ? { label: fitText(item.label, CARD.label) } : {}), ...(typeof item.detail === "string" ? { detail: fitText(item.detail, CARD.detail, { sentences: true }) } : {}) } : item));
  }
  if (Array.isArray(scene.stats)) {
    out.stats = scene.stats.slice(0, CARD.maxStats).map((item) => (item && typeof item === "object" && typeof item.label === "string" ? { ...item, label: fitText(item.label, CARD.label) } : item));
  }
  return out;
}
/** Phrases a builder writes when it explains its own gap to itself. They never belong on screen or in a voice-over. */
const META_TALK = /\b(?:the (?:repository|repo|readme|files?) (?:does not|doesn't|did not|has no|have no|contains no|provides? no|do not provide|does not provide|did not provide)|(?:the|this) scene (?:shows|displays|presents|depicts|is)|not (?:provided|stated|specified|available) in the (?:repository|repo|readme|files?))\b/i;
/** An on-screen line that starts by saying it is a picture. Only on screen: a voice-over may say "the picture shows". */
const PICTURE_LEAD = /^\s*(?:the|this) (?:picture|image|photo|figure|screenshot|diagram) (?:shows|displays|illustrates|depicts|presents)\b/i;
export function checkScene(scene, { needNarration = false, ...options } = {}) {
  const checked = checkStoryboard({ title: "Scene", scenes: [scene] }, { ...options, single: true });
  if (!checked.ok) return { ok: false, problems: checked.problems };
  const made = checked.storyboard.scenes[0];
  const problems = [];
  if (needNarration && !made.narration) problems.push('this scene has no "narration". Send what the presenter says over it, 1 to 3 plain sentences.');
  // Words that talk ABOUT the repository or the scene instead of being the video's words: the builder explaining to itself why it has nothing.
  const meta = META_TALK.exec([...(made.lines ?? []), made.narration ?? ""].join(" \n ")) ?? (made.lines ?? []).map((line) => PICTURE_LEAD.exec(line)).find(Boolean) ?? null;
  if (meta) problems.push(`the words talk about the repository or the scene ("${meta[0]}") instead of saying something to the viewer (a line that starts "The picture shows" or "This image shows" is the same fault). Name what the picture or the code is, in the words of the repository, and add one fact from the files, using only what the files state. If the files do not state what the outline asked for, build the scene around what they do state and leave the rest out.`);
  // A card under a headline that says the same words twice looks like a mistake. The heading is a short label for the card.
  const heading = made.result?.heading ?? made.steps?.heading ?? made.stats?.heading;
  if (heading && made.lines[0] && clean(heading).toLowerCase() === clean(made.lines[0]).toLowerCase()) problems.push(`the card heading "${heading}" repeats the headline. Give the card a different, shorter heading (a label for the figures, not the headline again).`);
  return problems.length ? { ok: false, problems } : { ok: true, scene: made };
}

/**
 * What a scene builder is told: the creator's brief, the whole outline for context, and which scene is its own. It builds that one.
 * The brief is the creator's own words. Everything else is ours.
 */
export function sceneGoal({ brief, outline, index }) {
  const scene = outline.scenes[index];
  const list = outline.scenes.map((item, i) => `${i + 1}. ${item.layout}, about ${item.seconds} s: ${item.purpose}`).join("\n");
  // A diagram scene has no picture of its own: the outline's picture is what to build the diagram FROM, so it is looked at and not sent.
  const picture = !scene.picture ? "" : scene.layout === "diagram"
    ? `\nLook at the picture ${scene.picture.path} with view_image and build the diagram from what it shows (the boxes and arrows it draws). Do not send it as "picture": a diagram scene has a diagram, with a code reference for every box that is real code.`
    : `\nUse the picture ${scene.picture.path}: send it as "picture": {"path": "${scene.picture.path}"}. The scene must keep it. If the files state no figures about it, use the layout "picture" with a caption of what it shows; never write words about the repository or the scene instead.`;
  const hints = scene.hints?.length ? `\nFiles worth reading first: ${scene.hints.join(", ")}.` : "";
  return [
    `The creator's brief for the whole video: ${brief}`,
    "",
    `The video is called "${outline.title}". Its scenes, as the creator confirmed them:`,
    list,
    "",
    `Build scene ${index + 1} of ${outline.scenes.length} only: layout "${scene.layout}", about ${scene.seconds} seconds.`,
    `What it is for: ${scene.purpose}${picture}${hints}`,
  ].join("\n");
}
