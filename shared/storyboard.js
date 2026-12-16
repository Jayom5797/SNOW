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
import { TOUR_LIMITS } from "./tour-schema.js";

export const LAYOUTS = ["title", "statement", "diagram", "picture", "code", "end"];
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
  lines: { title: [1, 2], statement: [1, 4], diagram: [1, 1], picture: [1, 2], code: [1, 1], end: [1, 3] },
};

// A dash used as a pause is a mark of machine-written text, and our writing rules forbid it.
const DASHES = /[\u2013\u2014]/;
// A file path on screen reads as a note to self. The diagram's code references carry the locations.
const FILE_PATH = /(?:^|\s)[\w.-]+(?:\/[\w.-]+)+\.[A-Za-z]{1,5}(?=$|[\s,.;:)])/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const clean = (value) => String(value ?? "").replace(CONTROL, "").replace(/\s+/g, " ").trim();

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

/**
 * Checks the shape of a storyboard. Diagrams inside it are only checked for being there: the worker checks
 * their code references against the repository.
 * @returns {{ok: true, storyboard: object} | {ok: false, problems: string[]}}
 */
export function checkStoryboard(input, { maxSeconds = null, needDiagram = false } = {}) {
  const problems = [];
  const L = STORYBOARD_LIMITS;
  const title = clean(input?.title);
  if (!title) problems.push(`title is missing. Send a "title" field at the top level of the storyboard, next to "scenes": the name of the whole video, 1 to ${L.titleLength} characters.`);
  else if (title.length > L.titleLength) problems.push(`title must be 1 to ${L.titleLength} characters, it is ${title.length}.`);
  if (DASHES.test(title)) problems.push("title: do not use dashes as punctuation. Use a comma or a full stop.");
  const look = input?.look === undefined ? DEFAULT_LOOK : input.look;
  if (!LOOKS.includes(look)) problems.push(`look must be one of ${LOOKS.join(", ")}.`);
  const source = Array.isArray(input?.scenes) ? input.scenes : [];
  if (source.length < L.minScenes || source.length > L.maxScenes) problems.push(`Give ${L.minScenes} to ${L.maxScenes} scenes (you gave ${source.length}).`);
  const scenes = [];
  let total = 0;
  let diagrams = 0;
  let pictures = 0;
  let codeScenes = 0;
  source.slice(0, L.maxScenes).forEach((scene, index) => {
    const where = `scene ${index + 1}`;
    const layout = scene?.layout;
    if (!LAYOUTS.includes(layout)) return problems.push(`${where}: layout must be one of ${LAYOUTS.join(", ")}.`);
    if (layout === "title" && index !== 0) problems.push(`${where}: a title scene can only be the first scene.`);
    if (layout === "end" && index !== source.length - 1) problems.push(`${where}: an end scene can only be the last scene.`);
    let seconds = Number(scene?.seconds);
    if (!Number.isFinite(seconds) || seconds < L.minSeconds || seconds > L.maxSeconds) problems.push(`${where}: seconds must be from ${L.minSeconds} to ${L.maxSeconds}.`);
    const lines = (Array.isArray(scene?.lines) ? scene.lines : []).map(clean).filter(Boolean);
    const [min, max] = L.lines[layout];
    if (lines.length < min || lines.length > max) problems.push(`${where}: a ${layout} scene needs ${min === max ? min : `${min} to ${max}`} line${max === 1 ? "" : "s"} (you gave ${lines.length}).`);
    lines.forEach((line, lineIndex) => {
      const limit = lineIndex === 0 ? L.firstLine : L.otherLine;
      if (line.length > limit) problems.push(`${where}, line ${lineIndex + 1}: at most ${limit} characters (it has ${line.length}). Shorten it.`);
      if (DASHES.test(line)) problems.push(`${where}, line ${lineIndex + 1}: do not use dashes as punctuation. Use a comma or a full stop.`);
      if (FILE_PATH.test(line)) problems.push(`${where}, line ${lineIndex + 1}: do not put a file path on screen. Say what the code does in words. The diagram's references already point at the file.`);
    });
    const narration = clean(scene?.narration);
    if (narration.length > L.narration) problems.push(`${where}: the narration is at most ${L.narration} characters (it has ${narration.length}). Shorten it.`);
    if (DASHES.test(narration)) problems.push(`${where}: do not use dashes as punctuation in the narration. Use a comma or a full stop.`);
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
    if (layout === "code") {
      codeScenes += 1;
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
  if (needDiagram && diagrams === 0) problems.push("Make one of the middle scenes a diagram scene (layout diagram) with 3 or 4 boxes that have one or two word labels, each box with a real code reference. The video lights each box in turn, so put the boxes in the order the work happens. Shorten the other scenes to fit.");
  if (codeScenes > L.maxCodeScenes) problems.push(`Use at most ${L.maxCodeScenes} code scenes (you used ${codeScenes}).`);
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
export function tourSettingsFor(look) {
  // The finishing effects chosen here are the ones that cost nothing extra to export (see exporter/src/remotion.mjs, renderLimit): a
  // moving backdrop, grain and motion blur make a video slower to draw, so those are the creator's choice in the studio.
  if (look === "calm") return { transition: { type: "fade", ms: 700 }, fx: { vignette: true, breathe: true } };
  if (look === "punchy") return { transition: { type: "slide", ms: 350 }, caption_style: "pop", fx: { vignette: true, glow: true, leaks: true, breathe: true } };
  return { fx: { vignette: true, glow: true, breathe: true } };
}
const text = (value, size, style, x, y, w, extra = {}) => ({ kind: "text", text: value, size, style, x, y, w, ...extra });
// The thin rule under a headline: a shape in the accent colour, centred, 30% of the stage wide.
// Where a display headline, the rule under it and the line below it go. The headline is large capitals in a wide serif, about 15
// characters to a line, so a long one wraps; the block is centred on the same spot whatever its length, and the rule follows its last line.
function lockup(headline, centre) {
  const lines = Math.min(4, Math.max(1, Math.ceil(headline.length / 15)));
  const top = Math.round(centre - (lines * 900) / 2);
  const ruleY = top + lines * 900 + 250;
  return { top, ruleY, nextY: ruleY + 350 };
}
const rule = (y) => ({ kind: "shape", shape: "rect", fill: "flame", x: 3500, y, w: 3000, h: 100, opacity: 70 });

/**
 * The layers of one scene, placed by layout, with how they come in. Positions are tenths of a percent of the stage.
 * Lines come in one after another (each a little later than the one before), so a viewer reads them in order.
 * `assetFor(path)` gives the id of the picture made from a repository image; with none, a picture scene shows only its caption.
 */
export function layersFor(scene, assetFor = () => null, look = DEFAULT_LOOK) {
  return styled(plainLayersFor(scene, assetFor), look, scene);
}
function plainLayersFor(scene, assetFor) {
  const [first, ...rest] = scene.lines;
  const come = (layer, preset, at = 0, ms = 700, ease = "out") => ({ ...layer, ...(at > 0 ? { start_ms: at } : {}), animate: { in: preset, ms, ease } });
  const step = 650;
  if (scene.layout === "picture") {
    const asset = scene.picture ? assetFor(scene.picture.path) : null;
    const name = scene.picture?.path.split("/").pop() ?? "picture";
    return [
      ...(asset ? [come({ kind: "image", asset, alt: `${name} from the repository`.slice(0, 200), x: 2500, y: 600, w: 5000 }, "zoom", 0, 900)] : []),
      come(text(first, "medium", "pill", 2000, 8300, 6000, { align: "center" }), "slide-up", 500),
      ...rest.map((line, i) => come(text(line, "small", "plain", 2000, 9000, 6000, { align: "center", opacity: 80 }), "fade", 500 + (i + 1) * step)),
    ];
  }
  // A title lockup, as in a hand-made intro: the headline in the display serif, a rule that draws itself under it, then the line
  // below that comes in last. The rule sits below where a two line headline ends.
  if (scene.layout === "title") {
    const at = lockup(first, 3500);
    return [
      come(text(first, "large", "display", 1000, at.top, 8000, { align: "center" }), "slide-up", 0, 1000),
      come(rule(at.ruleY), "wipe", 450, 900),
      ...rest.map((line, i) => come(text(line, "medium", "plain", 1500, at.nextY, 7000, { align: "center", opacity: 80 }), "fade", 1000 + i * step, 800)),
    ];
  }
  if (scene.layout === "statement") {
    return [come(text(first, "large", "plain", 800, 1200, 8400), "slide-up", 0, 800), ...rest.map((line, i) => come(text(line, "medium", "plain", 1000, 3600 + i * 1600, 8000), "slide-right", 800 + i * step))];
  }
  if (scene.layout === "diagram") return [come(text(first, "medium", "pill", 2000, 8300, 6000, { align: "center" }), "pop", 600, 600, "back")];
  // A code scene is its code: the lines on screen are the code itself, so there is nothing to lay over it.
  if (scene.layout === "code") return [];
  // end card: name, one sentence, where to go next
  const [tagline, link] = rest;
  const at = lockup(first, 3000);
  return [
    come(text(first, "large", "display", 1000, at.top, 8000, { align: "center" }), "pop", 0, 900, "back"),
    come(rule(at.ruleY), "wipe", 450, 900),
    ...(tagline ? [come(text(tagline, "medium", "plain", 1500, at.nextY, 7000, { align: "center", opacity: 80 }), "fade", 900, 800)] : []),
    ...(link ? [come(text(link, "small", "pill", 3000, 7300, 4000, { align: "center" }), "slide-up", 1500)] : []),
  ];
}
/**
 * Turns a checked storyboard into tour scenes. `diagramIds[i]` is the library diagram made for scene i (or null), and
 * `assetIds[path]` the picture made from the repository image at `path`.
 * Every scene gets a length of its own, so the tour plays by itself until the creator records over it.
 */
export function storyboardToScenes(storyboard, diagramIds = [], assetIds = {}) {
  return storyboard.scenes.map((scene, index) => {
    const layers = layersFor(scene, (path) => assetIds[path] ?? null, storyboard.look ?? DEFAULT_LOOK).map((layer, i) => ({ key: `layer-${i + 1}`, ...layer }));
    const camera = cameraFor(scene, storyboard.look ?? DEFAULT_LOOK);
    const label = scene.layout === "diagram" ? scene.diagram?.name || scene.lines[0] : scene.lines[0];
    return {
      key: `scene-${index + 1}`,
      title: clean(label).slice(0, TOUR_LIMITS.titleLength) || `Scene ${index + 1}`,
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
