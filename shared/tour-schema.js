// The tour document: what is stored in tour_drafts.content (and, later, in published versions).
// One plain-JavaScript module with no dependencies, imported by the editor, the API and the
// worker, so every place agrees on what a valid tour is. The database also enforces the outer
// shape (schema 2, a scenes array, 512 KB), as a second line of defence.
//
//   { schema: 2,
//     presenter?: {shape, corner, size, mirror},   // the tour's default face layout
//     scenes: [ { key, title, notes,
//                 recording: null | {id, duration_ms?, kind?: "audio" | "video" | "ai"},
//                 voice?: {source: "ai", name},   // the narration was made by a speech service (Amazon Polly), not recorded
//                 diagram_id: null | uuid,   // a row of the diagram library (table diagrams)
//                 confirmed_revision?: null | int,  // the diagram revision the creator confirmed
//                 presenter?: {shape, corner, size, mirror},   // overrides the tour default
//                 layers?: [ image or text laid over the diagram, see checkLayers ],
//                 cuts?: [ {start_ms, end_ms} ],   // stretches of the recording the player skips (pauses, filler words)
//                 composition?: {source, js, facts, pictures, model?},   // a designed scene written as code (task 50), see checkComposition
//                                                                         // source and js are BASE64 text (the data API's firewall refuses "../" and "<tag")
//                 trim?: {start_ms, end_ms},   // the part of the recording that plays; times of
//                                              // highlights, transcript and pointer stay in recording time
//                 highlights: [ {at_ms, nodes: [key], edges: [key]} ] } ] }
//
// "presenter" is only styling for a camera recording: the player draws the face with it, so it
// can change without recording again.
//
// A diagram lives in the library and many scenes can point at the same one:
//   diagram: { nodes: [ {key, label, x, y, references: [ {path, start_line, end_line, symbol?} ]} ],
//              edges: [ {key, from, to, label} ] }
// A code reference points at a file and a range of lines in the diagram's pinned snapshot.
// Highlight keys name nodes and edges of the scene's diagram. Format 1 held the diagram
// inside the scene; the migration 20261209100000 moved those into the library.
import { isEncodedCode } from "./code-text.js";
import { checkStyle } from "./styles.js";
import { checkPublicStory } from "./story.js";

export const TOUR_SCHEMA_VERSION = 2;

export const TOUR_LIMITS = {
  maxScenes: 30,
  maxNodesPerScene: 60,
  maxEdgesPerScene: 120,
  maxDiagramsPerRepository: 200,
  diagramNameLength: 120,
  maxReferencesPerNode: 10,
  maxHighlightsPerScene: 200,
  maxSceneMs: 5 * 60 * 1000, // a scene recording is at most 5 minutes
  minSilentMs: 1000, // a scene with no recording but a set length is at least this long
  minTrimMs: 500, // a trimmed scene is at least this long
  maxCuts: 300,
  maxLayers: 30,
  layerTextLength: 200,
  layerAltLength: 200,
  minCutMs: 100,
  titleLength: 120,
  labelLength: 80,
  notesLength: 2000,
  pathLength: 1024,
  symbolLength: 512,
  coordinate: 100000,
  maxCodeSteps: 12,
  codeTextLength: 4000,
  codeLabelLength: 80,
  codeLanguageLength: 30,
  // A designed scene (task 50): the TSX a model wrote, the JavaScript it compiles to, and the facts it may show. The whole draft is limited
  // to 512 KB by the database, so these are sized so that the most a tour may hold (8 scenes) stays near 400 KB. The two pieces of code are
  // stored as base64 (shared/code-text.js), so the limits count ENCODED characters: 16,000 is about 12,000 characters of code, 28,000 about 20,000.
  maxCompositions: 10,
  planIdeaLength: 400,
  planFactsLength: 4000,
  maxPlanSkills: 3,
  compositionSourceLength: 40000, // base64 of a 30,000 character file, the longest the checks allow
  compositionTotalLength: 330000, // the code of all designed scenes of one tour together (the database keeps a draft under 450 KB)
  compositionJsLength: 60000,
  compositionFactsLength: 4000,
  maxCompositionPictures: 12,
};

export const PRESENTER_OPTIONS = {
  shape: ["round", "rounded", "rectangle"],
  corner: ["top-left", "top-right", "bottom-left", "bottom-right", "side"],
  size: ["small", "medium", "large"],
};
// How the camera picture is adjusted when it is shown. 100 leaves a setting alone. It is styling, like the face layout: the
// recording is never changed, so the look can be changed again at any time, and the video export has it too.
export const LOOK_RANGE = { min: 50, max: 150 };
// A lighting look is a named set of overlays on the camera picture (see frontend/src/lib/light.js). Only the name is stored.
// Motion on a layer: how it comes in and goes out. Only names and numbers, never code: the player, the editor and the video export
// all turn the same few words into the same picture for the same time (see frontend/src/lib/motion.js).
export const MOTION_PRESETS = ["fade", "slide-up", "slide-down", "slide-left", "slide-right", "zoom", "pop", "spin", "blur", "wipe"];
export const MOTION_EASES = ["linear", "out", "inout", "back", "spring"];
export const MOTION_TEXT_REVEALS = ["word", "letter"];
export const MOTION_LIMITS = { minMs: 150, maxMs: 3000 };
export const LIGHT_IDS = ["window", "warm", "neon", "night", "green", "golden"];
// A camera placed by hand: x, y and w are tenths of a percent of the stage (0 to 10000). The width is 5% to 60% of the stage.
export const FACE_RANGE = { minW: 500, maxW: 6000 };
// How one scene gives way to the next. Tour wide, only a name and a length. The player draws the next scene coming in; the video export
// blends the two scenes (see backend/scripts/export-tour.mjs). "cut" is no effect at all.
export const TRANSITION_TYPES = ["cut", "fade", "slide", "zoom", "wipe", "flip", "cube", "iris", "clock", "push", "blur"];
export const TRANSITION_LIMITS = { minMs: 200, maxMs: 2000, defaultMs: 500 };
export const DEFAULT_PRESENTER = { shape: "round", corner: "bottom-right", size: "medium", mirror: true };
export const RECORDING_KINDS = ["audio", "video", "ai"];
const KEY = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function emptyTour() {
  return { schema: TOUR_SCHEMA_VERSION, scenes: [] };
}

/** The face layout that applies to a scene: its own, else the tour's, else the default. */
export function presenterFor(content, scene) {
  return scene?.presenter ?? content?.presenter ?? DEFAULT_PRESENTER;
}
export function emptyScene(key, title) {
  return { key, title, notes: "", recording: null, diagram_id: null, highlights: [] };
}
export function emptyDiagram() {
  return { nodes: [], edges: [] };
}

/** The smallest unused key like "scene-1", "scene-2", ... among the given keys. */
export function nextKey(prefix, existing) {
  const used = new Set(existing);
  for (let n = 1; ; n += 1) if (!used.has(`${prefix}-${n}`)) return `${prefix}-${n}`;
}

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isInt = (value) => Number.isInteger(value);

// Rejects keys the schema does not know, so a typo is an error instead of silently ignored data.
function checkKeys(value, allowed, path, errors) {
  for (const name of Object.keys(value)) {
    if (!allowed.includes(name)) errors.push({ path: `${path}.${name}`, message: `"${name}" is not part of the tour format.` });
  }
}

function checkText(value, path, label, { min = 0, max }, errors) {
  if (typeof value !== "string") {
    errors.push({ path, message: `${label} must be text.` });
    return;
  }
  const length = value.trim().length;
  if (length < min) errors.push({ path, message: `${label} can't be empty.` });
  if (value.length > max) errors.push({ path, message: `${label} must be ${max} characters or fewer.` });
}

function checkKey(value, path, label, seen, errors) {
  if (typeof value !== "string" || !KEY.test(value)) {
    errors.push({ path, message: `${label} must be 1 to 40 characters: lowercase letters, digits, "-" or "_".` });
    return;
  }
  if (seen.has(value)) errors.push({ path, message: `${label} "${value}" is used twice.` });
  seen.add(value);
}

function checkReference(ref, path, errors) {
  if (!isObject(ref)) {
    errors.push({ path, message: "A code reference must be an object." });
    return;
  }
  checkKeys(ref, ["path", "start_line", "end_line", "symbol"], path, errors);
  checkText(ref.path, `${path}.path`, "The file path", { min: 1, max: TOUR_LIMITS.pathLength }, errors);
  if (!isInt(ref.start_line) || ref.start_line < 1) errors.push({ path: `${path}.start_line`, message: "The first line must be a whole number, 1 or more." });
  if (!isInt(ref.end_line) || ref.end_line < 1) errors.push({ path: `${path}.end_line`, message: "The last line must be a whole number, 1 or more." });
  else if (isInt(ref.start_line) && ref.end_line < ref.start_line) errors.push({ path: `${path}.end_line`, message: "The last line can't come before the first line." });
  if (ref.symbol !== undefined && ref.symbol !== null) checkText(ref.symbol, `${path}.symbol`, "The symbol name", { min: 1, max: TOUR_LIMITS.symbolLength }, errors);
}

function checkDiagram(diagram, path, errors) {
  if (!isObject(diagram)) {
    errors.push({ path, message: "The diagram must be an object with nodes and edges." });
    return { nodes: new Set(), edges: new Set() };
  }
  checkKeys(diagram, ["nodes", "edges"], path, errors);
  const nodeKeys = new Set();
  const edgeKeys = new Set();

  if (!Array.isArray(diagram.nodes)) errors.push({ path: `${path}.nodes`, message: "Nodes must be a list." });
  else {
    if (diagram.nodes.length > TOUR_LIMITS.maxNodesPerScene) errors.push({ path: `${path}.nodes`, message: `A scene can have at most ${TOUR_LIMITS.maxNodesPerScene} nodes.` });
    diagram.nodes.forEach((node, index) => {
      const here = `${path}.nodes[${index}]`;
      if (!isObject(node)) {
        errors.push({ path: here, message: "A node must be an object." });
        return;
      }
      checkKeys(node, ["key", "label", "x", "y", "references"], here, errors);
      checkKey(node.key, `${here}.key`, "A node key", nodeKeys, errors);
      checkText(node.label, `${here}.label`, "A node label", { min: 1, max: TOUR_LIMITS.labelLength }, errors);
      for (const axis of ["x", "y"]) {
        if (typeof node[axis] !== "number" || !Number.isFinite(node[axis]) || Math.abs(node[axis]) > TOUR_LIMITS.coordinate) {
          errors.push({ path: `${here}.${axis}`, message: `A node's ${axis} position must be a number within ${TOUR_LIMITS.coordinate}.` });
        }
      }
      if (!Array.isArray(node.references)) errors.push({ path: `${here}.references`, message: "References must be a list." });
      else {
        if (node.references.length > TOUR_LIMITS.maxReferencesPerNode) errors.push({ path: `${here}.references`, message: `A node can have at most ${TOUR_LIMITS.maxReferencesPerNode} code references.` });
        node.references.forEach((ref, refIndex) => checkReference(ref, `${here}.references[${refIndex}]`, errors));
      }
    });
  }

  if (!Array.isArray(diagram.edges)) errors.push({ path: `${path}.edges`, message: "Edges must be a list." });
  else {
    if (diagram.edges.length > TOUR_LIMITS.maxEdgesPerScene) errors.push({ path: `${path}.edges`, message: `A scene can have at most ${TOUR_LIMITS.maxEdgesPerScene} edges.` });
    diagram.edges.forEach((edge, index) => {
      const here = `${path}.edges[${index}]`;
      if (!isObject(edge)) {
        errors.push({ path: here, message: "An edge must be an object." });
        return;
      }
      checkKeys(edge, ["key", "from", "to", "label"], here, errors);
      checkKey(edge.key, `${here}.key`, "An edge key", edgeKeys, errors);
      for (const end of ["from", "to"]) {
        if (typeof edge[end] !== "string" || !nodeKeys.has(edge[end])) errors.push({ path: `${here}.${end}`, message: `An edge's "${end}" must be the key of a node in the same scene.` });
      }
      if (edge.label !== undefined && edge.label !== null) checkText(edge.label, `${here}.label`, "An edge label", { max: TOUR_LIMITS.labelLength }, errors);
    });
  }
  return { nodes: nodeKeys, edges: edgeKeys };
}

function checkTransition(value, path, errors) {
  if (!isObject(value)) {
    errors.push({ path, message: "The transition must be an object." });
    return;
  }
  checkKeys(value, ["type", "ms"], path, errors);
  if (!TRANSITION_TYPES.includes(value.type)) errors.push({ path: path + ".type", message: "The transition must be one of: " + TRANSITION_TYPES.join(", ") + "." });
  if (value.ms !== undefined && !(Number.isInteger(value.ms) && value.ms >= TRANSITION_LIMITS.minMs && value.ms <= TRANSITION_LIMITS.maxMs)) errors.push({ path: path + ".ms", message: "The transition length must be a whole number of milliseconds from " + TRANSITION_LIMITS.minMs + " to " + TRANSITION_LIMITS.maxMs + "." });
}
function checkPresenter(value, path, errors) {
  if (!isObject(value)) {
    errors.push({ path, message: "The face layout must be an object." });
    return;
  }
  checkKeys(value, ["shape", "corner", "size", "mirror", "look", "light", "x", "y", "w"], path, errors);
  if (value.light !== undefined && !LIGHT_IDS.includes(value.light)) errors.push({ path: `${path}.light`, message: `The lighting look must be one of: ${LIGHT_IDS.join(", ")}.` });
  // A free camera has all three of x, y and w (tenths of a percent of the stage). Without them it sits in its corner at its size.
  const free = ["x", "y", "w"].filter((name) => value[name] !== undefined);
  if (free.length > 0 && free.length < 3) errors.push({ path, message: "A freely placed camera needs x, y and w together." });
  for (const name of free) {
    const [min, max] = name === "w" ? [FACE_RANGE.minW, FACE_RANGE.maxW] : [0, 10000];
    if (!isInt(value[name]) || value[name] < min || value[name] > max) errors.push({ path: `${path}.${name}`, message: `The camera's ${name === "w" ? "width" : name} must be a whole number from ${min} to ${max}.` });
  }
  if (value.look !== undefined) {
    if (!isObject(value.look)) errors.push({ path: `${path}.look`, message: "The camera look must be an object." });
    else {
      checkKeys(value.look, ["brightness", "contrast", "saturation"], `${path}.look`, errors);
      for (const name of ["brightness", "contrast", "saturation"]) {
        const level = value.look[name];
        if (level !== undefined && (!isInt(level) || level < LOOK_RANGE.min || level > LOOK_RANGE.max)) errors.push({ path: `${path}.look.${name}`, message: `The camera's ${name} must be a whole number from ${LOOK_RANGE.min} to ${LOOK_RANGE.max} (100 is untouched).` });
      }
    }
  }
  for (const field of ["shape", "corner", "size"]) {
    if (!PRESENTER_OPTIONS[field].includes(value[field])) errors.push({ path: `${path}.${field}`, message: `The face ${field} must be one of: ${PRESENTER_OPTIONS[field].join(", ")}.` });
  }
  if (typeof value.mirror !== "boolean") errors.push({ path: `${path}.mirror`, message: "Mirror must be true or false." });
}
export const LAYER_KINDS = ["image", "text", "shape", "result", "steps", "stats"];
// Three designed blocks for a scene, drawn by the video (the exported MP4 and the Video view). The classic stage shows a placeholder.
//   result  a result card: a heading, an optional badge, up to 6 rows each with a bar and a figure, an optional note
//   steps   numbered step cards in a grid, each with a label and an optional detail
//   stats   a row of up to 4 big figures, each with a label
// Figures are text ("96.75%"), never computed here. A row's `value` (0 to 100) only sets how long its bar is.
export const LAYER_CARD_LIMITS = { heading: 60, badge: 24, label: 40, figure: 12, detail: 80, note: 120, maxRows: 6, minSteps: 2, maxSteps: 8, maxStats: 4, minColumns: 2, maxColumns: 4 };
// A heat overlay on a picture: a soft hot spot at (x, y) with radius r, all percent of the picture. It is an ILLUSTRATION of where a
// model might look. The video draws a small "illustrative" tag on it, so it is never taken for a real Grad-CAM from a real run.
export const HEAT_LIMITS = { minRadius: 5, maxRadius: 50, maxDelayMs: 60000 };
// A shape is a plain filled box or oval, for a band behind a title, a highlight block or a divider. Colours are names from the
// product palette, never CSS, so a tour cannot carry a colour the design does not have. `h` is a tenth of a percent of the stage height.
export const LAYER_SHAPES = ["rect", "ellipse", "triangle", "diamond", "star", "ring"];
export const LAYER_FILLS = ["flame", "ember", "cream", "ink", "panel"];
// Slow drift on a picture or text for its whole time (a Ken Burns move): the size goes from `from` to `to` (percent) while the layer
// shifts by `x` and `y` percent of its own size.
export const DRIFT_LIMITS = { minScale: 100, maxScale: 250, maxShift: 30 };
// A move of the whole scene picture (diagram and layers) over the scene: a slow push in, pull out or pan. `amount` is a percent.
export const CAMERA_MOVES = ["push-in", "pull-out", "pan-left", "pan-right", "pan-up", "pan-down"];
export const CAMERA_LIMITS = { min: 3, max: 40, defaultAmount: 12 };
// How the words of the captions are drawn while they are spoken. Tour wide.
/**
 * Finishing and motion settings for the whole video (stored as `fx` on the tour). All optional; a tour with none looks as it always did.
 * They are drawn by the video (the "Video (as exported)" view and the MP4 export); the classic player and the shared page ignore them.
 *   backdrop      a moving background behind every scene
 *   vignette      darker corners
 *   grain         fine film grain
 *   glow          a soft glow on what the narration points at
 *   leaks         a light streak sweeping across at each change of scene
 *   breathe       a very slow push-in on scenes with no camera move of their own
 *   clean_boxes   diagram boxes show only their name, not the code they point at (for a video that is not a code walkthrough)
 *   hud           a monitor frame over every scene: the video's name top left, the scene count top right, a progress line along the bottom
 *   backdrop depth is a quiet backdrop of a faint grid and two slow glows, cheap to draw (no blur), for videos that are not set in one place
 *   motion_blur   blur on moving things, as a camera shutter would (slows the export)
 *   accent        the colours of highlights, code and shapes (cyan when missing): lantern amber, ghost green, or blood red
 */
export const FX_BACKDROPS = ["aurora", "grid", "particles", "sea", "depth"];
export const FX_ACCENTS = ["lantern", "ghost", "blood"];
export const FX_FLAGS = ["vignette", "grain", "glow", "leaks", "breathe", "clean_boxes", "hud"];
export const FX_BLUR = ["light", "strong"];
function checkFx(value, path, errors) {
  if (!isObject(value)) return errors.push({ path, message: "The effects must be an object." });
  checkKeys(value, ["backdrop", ...FX_FLAGS, "motion_blur", "accent"], path, errors);
  if (value.accent !== undefined && !FX_ACCENTS.includes(value.accent)) errors.push({ path: `${path}.accent`, message: `The accent must be one of: ${FX_ACCENTS.join(", ")} (leave it out for the default cyan).` });
  if (value.backdrop !== undefined && !FX_BACKDROPS.includes(value.backdrop)) errors.push({ path: `${path}.backdrop`, message: `The backdrop must be one of: ${FX_BACKDROPS.join(", ")}.` });
  for (const flag of FX_FLAGS) if (value[flag] !== undefined && value[flag] !== true) errors.push({ path: `${path}.${flag}`, message: `${flag} must be true (leave it out to turn it off).` });
  if (value.motion_blur !== undefined && !FX_BLUR.includes(value.motion_blur)) errors.push({ path: `${path}.motion_blur`, message: `The motion blur must be one of: ${FX_BLUR.join(", ")}.` });
}
export const CAPTION_STYLES = ["plain", "pop", "karaoke", "bold"];
export const LAYER_TEXT_SIZES = ["small", "medium", "large"];
export const LAYER_TEXT_STYLES = ["plain", "card", "pill", "display", "glass", "hud", "numeral"];
export const LAYER_TEXT_ALIGNS = ["left", "center", "right"];
const LAYER_COMMON = ["key", "kind", "x", "y", "w", "opacity", "start_ms", "end_ms", "behind", "animate"];

// Things laid over a scene's diagram: pictures the creator imported, and short pieces of text.
// Positions and widths are tenths of a percent of the stage (0 to 10000), so they replay at any
// size, like the pointer. A layer shows for the whole scene unless it has a start and an end,
// which are times in the recording.
function checkLayers(scene, path, errors) {
  const here = `${path}.layers`;
  if (!Array.isArray(scene.layers)) return errors.push({ path: here, message: "Layers must be a list." });
  if (scene.layers.length > TOUR_LIMITS.maxLayers) errors.push({ path: here, message: `A scene can have at most ${TOUR_LIMITS.maxLayers} layers.` });
  const keys = new Set();
  scene.layers.forEach((layer, index) => {
    const at = `${here}[${index}]`;
    if (!isObject(layer)) return errors.push({ path: at, message: "A layer must be an object." });
    if (!LAYER_KINDS.includes(layer.kind)) return errors.push({ path: `${at}.kind`, message: `A layer is one of: ${LAYER_KINDS.join(", ")}.` });
    if (layer.animate !== undefined) {
      if (!isObject(layer.animate)) errors.push({ path: `${at}.animate`, message: "Motion must be an object like { in: \"fade\", ms: 600 }." });
      else {
        const a = layer.animate;
        checkKeys(a, ["in", "out", "ms", "ease", "text", "drift"], `${at}.animate`, errors);
        if (a.drift !== undefined) checkDrift(a.drift, `${at}.animate.drift`, errors);
        for (const edge of ["in", "out"]) if (a[edge] !== undefined && !MOTION_PRESETS.includes(a[edge])) errors.push({ path: `${at}.animate.${edge}`, message: `The motion must be one of: ${MOTION_PRESETS.join(", ")}.` });
        if (a.ms !== undefined && (!isInt(a.ms) || a.ms < MOTION_LIMITS.minMs || a.ms > MOTION_LIMITS.maxMs)) errors.push({ path: `${at}.animate.ms`, message: `The motion time must be a whole number of milliseconds from ${MOTION_LIMITS.minMs} to ${MOTION_LIMITS.maxMs}.` });
        if (a.ease !== undefined && !MOTION_EASES.includes(a.ease)) errors.push({ path: `${at}.animate.ease`, message: `The easing must be one of: ${MOTION_EASES.join(", ")}.` });
        if (a.text !== undefined && (layer.kind !== "text" || !MOTION_TEXT_REVEALS.includes(a.text))) errors.push({ path: `${at}.animate.text`, message: `A text reveal is for text layers and is one of: ${MOTION_TEXT_REVEALS.join(", ")}.` });
      }
    }
    checkKeys(layer, layer.kind === "image" ? [...LAYER_COMMON, "asset", "alt", "frame", "heat", "fit_bottom"] : layer.kind === "shape" ? [...LAYER_COMMON, "shape", "fill", "h"] : layer.kind === "result" ? [...LAYER_COMMON, "heading", "badge", "rows", "note"] : layer.kind === "steps" ? [...LAYER_COMMON, "items", "columns"] : layer.kind === "stats" ? [...LAYER_COMMON, "items"] : [...LAYER_COMMON, "text", "size", "style", "align"], at, errors);
    checkKey(layer.key, `${at}.key`, "A layer key", keys, errors);
    for (const [name, min] of [["x", 0], ["y", 0], ["w", 100]]) {
      if (!isInt(layer[name]) || layer[name] < min || layer[name] > 10000) errors.push({ path: `${at}.${name}`, message: `A layer's ${name === "w" ? "width" : name} must be a whole number from ${min} to 10000.` });
    }
    if (layer.behind !== undefined && typeof layer.behind !== "boolean") errors.push({ path: `${at}.behind`, message: "Behind must be true or false." });
    if (layer.opacity !== undefined && (!isInt(layer.opacity) || layer.opacity < 5 || layer.opacity > 100)) errors.push({ path: `${at}.opacity`, message: "Opacity must be a whole number from 5 to 100." });
    for (const name of ["start_ms", "end_ms"]) {
      if (layer[name] !== undefined && (!isInt(layer[name]) || layer[name] < 0 || layer[name] > TOUR_LIMITS.maxSceneMs)) errors.push({ path: `${at}.${name}`, message: `A layer's ${name === "start_ms" ? "start" : "end"} must be a whole number of milliseconds from 0 to ${TOUR_LIMITS.maxSceneMs}.` });
    }
    if (isInt(layer.start_ms) && isInt(layer.end_ms) && layer.end_ms <= layer.start_ms) errors.push({ path: at, message: "A layer must end after it starts." });
    if (layer.kind === "image") {
      if (typeof layer.asset !== "string" || !UUID.test(layer.asset)) errors.push({ path: `${at}.asset`, message: "An image layer needs the id of an uploaded image." });
      if (layer.frame !== undefined && layer.frame !== false) errors.push({ path: `${at}.frame`, message: "frame can only be false (a picture with no frame, for a logo with a transparent background); leave it out otherwise." });
  if (layer.alt !== undefined) checkText(layer.alt, `${at}.alt`, "The picture's description", { max: TOUR_LIMITS.layerAltLength }, errors);
      if (layer.heat !== undefined) checkHeat(layer.heat, `${at}.heat`, errors);
      // fit_bottom: the picture is shrunk, keeping its proportions, so its bottom edge stays above this line (tenths of a percent of the stage).
      if (layer.fit_bottom !== undefined && (!isInt(layer.fit_bottom) || layer.fit_bottom < 3000 || layer.fit_bottom > 10000)) errors.push({ path: `${at}.fit_bottom`, message: "fit_bottom must be a whole number from 3000 to 10000." });
    } else if (layer.kind === "result" || layer.kind === "steps" || layer.kind === "stats") {
      checkCard(layer, at, errors);
    } else if (layer.kind === "shape") {
      if (!LAYER_SHAPES.includes(layer.shape)) errors.push({ path: `${at}.shape`, message: `The shape must be one of: ${LAYER_SHAPES.join(", ")}.` });
      if (!LAYER_FILLS.includes(layer.fill)) errors.push({ path: `${at}.fill`, message: `The fill must be one of: ${LAYER_FILLS.join(", ")}.` });
      if (!isInt(layer.h) || layer.h < 100 || layer.h > 10000) errors.push({ path: `${at}.h`, message: "A shape's height must be a whole number from 100 to 10000." });
    } else {
      checkText(layer.text, `${at}.text`, "The text", { min: 1, max: TOUR_LIMITS.layerTextLength }, errors);
      if (!LAYER_TEXT_SIZES.includes(layer.size)) errors.push({ path: `${at}.size`, message: `The text size must be one of: ${LAYER_TEXT_SIZES.join(", ")}.` });
      if (!LAYER_TEXT_STYLES.includes(layer.style)) errors.push({ path: `${at}.style`, message: `The text style must be one of: ${LAYER_TEXT_STYLES.join(", ")}.` });
      if (layer.align !== undefined && !LAYER_TEXT_ALIGNS.includes(layer.align)) errors.push({ path: `${at}.align`, message: `The text alignment must be one of: ${LAYER_TEXT_ALIGNS.join(", ")}.` });
    }
  });
}
function checkHeat(value, path, errors) {
  if (!isObject(value)) return errors.push({ path, message: "A heat overlay must be an object like { x: 50, y: 40, r: 25 }." });
  checkKeys(value, ["x", "y", "r", "at_ms"], path, errors);
  for (const name of ["x", "y"]) if (typeof value[name] !== "number" || !(value[name] >= 0 && value[name] <= 100)) errors.push({ path: `${path}.${name}`, message: `The heat spot's ${name} must be a number from 0 to 100 (percent of the picture).` });
  if (typeof value.r !== "number" || !(value.r >= HEAT_LIMITS.minRadius && value.r <= HEAT_LIMITS.maxRadius)) errors.push({ path: `${path}.r`, message: `The heat spot's radius must be a number from ${HEAT_LIMITS.minRadius} to ${HEAT_LIMITS.maxRadius} (percent of the picture's width).` });
  if (value.at_ms !== undefined && (!isInt(value.at_ms) || value.at_ms < 0 || value.at_ms > HEAT_LIMITS.maxDelayMs)) errors.push({ path: `${path}.at_ms`, message: `The heat overlay's start must be a whole number of milliseconds from 0 to ${HEAT_LIMITS.maxDelayMs}.` });
}
// The three designed blocks: a result card, step cards, a row of figures.
function checkCard(layer, at, errors) {
  const C = LAYER_CARD_LIMITS;
  const list = (name, min, max) => {
    const items = layer[name];
    if (!Array.isArray(items)) {
      errors.push({ path: `${at}.${name}`, message: `A ${layer.kind} block needs a list called ${name}.` });
      return [];
    }
    if (items.length < min || items.length > max) errors.push({ path: `${at}.${name}`, message: `A ${layer.kind} block needs ${min} to ${max} ${name === "rows" ? "rows" : "items"} (it has ${items.length}).` });
    return items.slice(0, max);
  };
  const entry = (item, here, allowed) => {
    if (!isObject(item)) {
      errors.push({ path: here, message: "Each entry must be an object." });
      return false;
    }
    checkKeys(item, allowed, here, errors);
    return true;
  };
  if (layer.kind === "result") {
    checkText(layer.heading, `${at}.heading`, "The heading", { min: 1, max: C.heading }, errors);
    if (layer.badge !== undefined) checkText(layer.badge, `${at}.badge`, "The badge", { min: 1, max: C.badge }, errors);
    if (layer.note !== undefined) checkText(layer.note, `${at}.note`, "The note", { min: 1, max: C.note }, errors);
    list("rows", 1, C.maxRows).forEach((row, i) => {
      const here = `${at}.rows[${i}]`;
      if (!entry(row, here, ["label", "value", "text"])) return;
      checkText(row.label, `${here}.label`, "The row's label", { min: 1, max: C.label }, errors);
      checkText(row.text, `${here}.text`, "The row's figure", { min: 1, max: C.figure }, errors);
      if (typeof row.value !== "number" || !(row.value >= 0 && row.value <= 100)) errors.push({ path: `${here}.value`, message: "A row's bar value must be a number from 0 to 100." });
    });
  } else if (layer.kind === "steps") {
    if (layer.columns !== undefined && (!isInt(layer.columns) || layer.columns < C.minColumns || layer.columns > C.maxColumns)) errors.push({ path: `${at}.columns`, message: `The columns must be a whole number from ${C.minColumns} to ${C.maxColumns}.` });
    list("items", C.minSteps, C.maxSteps).forEach((item, i) => {
      const here = `${at}.items[${i}]`;
      if (!entry(item, here, ["label", "detail"])) return;
      checkText(item.label, `${here}.label`, "The step's label", { min: 1, max: C.label }, errors);
      if (item.detail !== undefined) checkText(item.detail, `${here}.detail`, "The step's detail", { min: 1, max: C.detail }, errors);
    });
  } else {
    list("items", 1, C.maxStats).forEach((item, i) => {
      const here = `${at}.items[${i}]`;
      if (!entry(item, here, ["value", "label"])) return;
      checkText(item.value, `${here}.value`, "The figure", { min: 1, max: C.figure }, errors);
      checkText(item.label, `${here}.label`, "The figure's label", { min: 1, max: C.label }, errors);
    });
  }
}
function checkDrift(value, path, errors) {
  if (!isObject(value)) return errors.push({ path, message: "Drift must be an object like { from: 100, to: 125, x: 0, y: 0 }." });
  checkKeys(value, ["from", "to", "x", "y"], path, errors);
  for (const name of ["from", "to"]) if (!isInt(value[name]) || value[name] < DRIFT_LIMITS.minScale || value[name] > DRIFT_LIMITS.maxScale) errors.push({ path: path + "." + name, message: "The drift size must be a whole number from " + DRIFT_LIMITS.minScale + " to " + DRIFT_LIMITS.maxScale + " percent." });
  for (const name of ["x", "y"]) if (value[name] !== undefined && (!isInt(value[name]) || Math.abs(value[name]) > DRIFT_LIMITS.maxShift)) errors.push({ path: path + "." + name, message: "The drift shift must be a whole number from -" + DRIFT_LIMITS.maxShift + " to " + DRIFT_LIMITS.maxShift + " percent." });
}
/**
 * Code steps of a scene: real lines of a file, kept inside the scene as text (like a screenshot you can read), so a published tour
 * never depends on the repository again. `text` starts at file line `start_line`; `focus_from` to `focus_to` are the lines the
 * narration is about, and must lie inside the text.
 */
function checkCode(value, path, errors) {
  if (!Array.isArray(value)) return errors.push({ path, message: "The code steps must be a list." });
  if (value.length > TOUR_LIMITS.maxCodeSteps) errors.push({ path, message: `A scene can have at most ${TOUR_LIMITS.maxCodeSteps} code steps.` });
  value.forEach((step, i) => {
    const at = `${path}[${i}]`;
    if (!isObject(step)) return errors.push({ path: at, message: "A code step must be an object." });
    checkKeys(step, ["path", "language", "label", "start_line", "text", "focus_from", "focus_to"], at, errors);
    checkText(step.path, `${at}.path`, "The file path", { min: 1, max: TOUR_LIMITS.pathLength }, errors);
    checkText(step.language, `${at}.language`, "The language", { min: 1, max: TOUR_LIMITS.codeLanguageLength }, errors);
    if (step.label !== undefined && step.label !== null) checkText(step.label, `${at}.label`, "The step label", { max: TOUR_LIMITS.codeLabelLength }, errors);
    if (typeof step.text !== "string" || step.text.length < 1 || step.text.length > TOUR_LIMITS.codeTextLength) errors.push({ path: `${at}.text`, message: `The code must be 1 to ${TOUR_LIMITS.codeTextLength} characters.` });
    for (const name of ["start_line", "focus_from", "focus_to"]) if (!isInt(step[name]) || step[name] < 1) errors.push({ path: `${at}.${name}`, message: `The ${name.replace("_", " ")} must be a whole number, 1 or more.` });
    if (typeof step.text === "string" && isInt(step.start_line) && isInt(step.focus_from) && isInt(step.focus_to)) {
      const last = step.start_line + step.text.split("\n").length - 1;
      if (step.focus_to < step.focus_from) errors.push({ path: `${at}.focus_to`, message: "The focus must end at or after its start." });
      else if (step.focus_from < step.start_line || step.focus_to > last) errors.push({ path: `${at}.focus_from`, message: `The focus must lie inside the lines shown (${step.start_line} to ${last}).` });
    }
  });
}
/**
 * A designed scene: a model wrote it as code from the scene's facts (task 50). `source` is the TSX (what "ask the AI to change this" edits),
 * `js` is the checked, compiled version that is drawn, `facts` is everything the scene may show, and `pictures` maps a repository path to one
 * of the tour's own picture assets (by id, never by address) with its width divided by its height.
 * The code is untrusted: it only ever runs in a sandbox (video/src/SceneHost.tsx and the editor's iframe), and a scene keeps its ordinary
 * layers as well, which are drawn wherever the sandbox is not available.
 */
function checkComposition(value, path, errors) {
  if (!isObject(value)) return errors.push({ path, message: "A designed scene must be an object." });
  checkKeys(value, ["source", "js", "facts", "pictures", "model"], path, errors);
  if (!isEncodedCode(value.source) || value.source.length > TOUR_LIMITS.compositionSourceLength) errors.push({ path: `${path}.source`, message: `The scene's code must be base64 text of 1 to ${TOUR_LIMITS.compositionSourceLength} characters.` });
  if (!isEncodedCode(value.js) || value.js.length > TOUR_LIMITS.compositionJsLength) errors.push({ path: `${path}.js`, message: `The scene's compiled code must be base64 text of 1 to ${TOUR_LIMITS.compositionJsLength} characters.` });
  if (!isObject(value.facts)) errors.push({ path: `${path}.facts`, message: "The facts of a designed scene must be an object." });
  else if (JSON.stringify(value.facts).length > TOUR_LIMITS.compositionFactsLength) errors.push({ path: `${path}.facts`, message: `The facts of a designed scene must be at most ${TOUR_LIMITS.compositionFactsLength} characters.` });
  if (value.model !== undefined) checkText(value.model, `${path}.model`, "The model name", { max: 80 }, errors);
  if (value.pictures !== undefined) {
    if (!isObject(value.pictures)) return errors.push({ path: `${path}.pictures`, message: "The pictures of a designed scene must be an object." });
    const entries = Object.entries(value.pictures);
    if (entries.length > TOUR_LIMITS.maxCompositionPictures) errors.push({ path: `${path}.pictures`, message: `A designed scene can use at most ${TOUR_LIMITS.maxCompositionPictures} pictures.` });
    for (const [name, item] of entries) {
      const at = `${path}.pictures[${JSON.stringify(name).slice(0, 60)}]`;
      if (name.length < 1 || name.length > TOUR_LIMITS.pathLength) errors.push({ path: at, message: "A picture name must be 1 to " + TOUR_LIMITS.pathLength + " characters." });
      if (!isObject(item)) {
        errors.push({ path: at, message: "A picture must be an object like { asset, aspect }." });
        continue;
      }
      checkKeys(item, ["asset", "aspect"], at, errors);
      if (typeof item.asset !== "string" || !UUID.test(item.asset)) errors.push({ path: `${at}.asset`, message: "A picture must name one of your pictures by its id." });
      if (typeof item.aspect !== "number" || !Number.isFinite(item.aspect) || item.aspect < 0.1 || item.aspect > 10) errors.push({ path: `${at}.aspect`, message: "A picture's width divided by its height must be a number from 0.1 to 10." });
    }
  }
}
/**
 * What a scene made from a written idea (no repository) is to show: the idea, the direction skills chosen for it and the facts it may show. The
 * scene writer reads this from the creator's draft, so only the tour and the scene travel in the job. Facts are plain data (text, numbers, lists).
 */
const SKILL_ID = /^snow-[a-z0-9-]{1,60}$/;
function checkPlan(value, path, errors) {
  if (!isObject(value)) return errors.push({ path, message: "A scene plan must be an object like { idea, skills, facts }." });
  checkKeys(value, ["idea", "skills", "facts", "metaphor", "signature", "picture"], path, errors);
  if (value.picture !== undefined) {
    if (!isObject(value.picture)) errors.push({ path: `${path}.picture`, message: "The picture of a scene plan must be an object like { path, asset }." });
    else {
      checkKeys(value.picture, ["path", "asset"], `${path}.picture`, errors);
      if (typeof value.picture.path !== "string" || !value.picture.path || value.picture.path.length > 1024) errors.push({ path: `${path}.picture.path`, message: "The picture path must be 1 to 1024 characters." });
      if (value.picture.asset !== undefined && (typeof value.picture.asset !== "string" || !UUID.test(value.picture.asset))) errors.push({ path: `${path}.picture.asset`, message: "The picture asset must be an id." });
    }
  }
  for (const key of ["metaphor", "signature"]) if (value[key] !== undefined && (typeof value[key] !== "string" || value[key].trim().length < 3 || value[key].length > 240)) errors.push({ path: `${path}.${key}`, message: `The ${key} must be 3 to 240 characters.` });
  if (typeof value.idea !== "string" || value.idea.trim().length < 8 || value.idea.length > TOUR_LIMITS.planIdeaLength) errors.push({ path: `${path}.idea`, message: `The idea must be 8 to ${TOUR_LIMITS.planIdeaLength} characters.` });
  if (value.skills !== undefined && (!Array.isArray(value.skills) || value.skills.length > TOUR_LIMITS.maxPlanSkills || value.skills.some((id) => typeof id !== "string" || !SKILL_ID.test(id)))) errors.push({ path: `${path}.skills`, message: `The skills must be a list of at most ${TOUR_LIMITS.maxPlanSkills} skill names.` });
  if (!isObject(value.facts)) errors.push({ path: `${path}.facts`, message: "The facts of a scene plan must be an object." });
  else if (JSON.stringify(value.facts).length > TOUR_LIMITS.planFactsLength) errors.push({ path: `${path}.facts`, message: `The facts of a scene plan must be at most ${TOUR_LIMITS.planFactsLength} characters.` });
}
function checkCamera(value, path, errors) {
  if (!isObject(value)) return errors.push({ path, message: "The camera move must be an object like { move: \"push-in\", amount: 12 }." });
  checkKeys(value, ["move", "amount"], path, errors);
  if (!CAMERA_MOVES.includes(value.move)) errors.push({ path: path + ".move", message: "The camera move must be one of: " + CAMERA_MOVES.join(", ") + "." });
  if (value.amount !== undefined && (!isInt(value.amount) || value.amount < CAMERA_LIMITS.min || value.amount > CAMERA_LIMITS.max)) errors.push({ path: path + ".amount", message: "The camera move amount must be a whole number from " + CAMERA_LIMITS.min + " to " + CAMERA_LIMITS.max + " percent." });
}
function checkScene(scene, index, sceneKeys, errors, options) {
  const path = `scenes[${index}]`;
  if (!isObject(scene)) {
    errors.push({ path, message: "A scene must be an object." });
    return;
  }
  checkKeys(scene, ["key", "title", "notes", "recording", "diagram_id", "confirmed_revision", "presenter", "trim", "cuts", "layers", "duration_ms", "highlights", "voice", "camera", "code", "composition", "plan"], path, errors);
  if (scene.plan !== undefined) checkPlan(scene.plan, `${path}.plan`, errors);
  if (scene.camera !== undefined) checkCamera(scene.camera, `${path}.camera`, errors);
  if (scene.code !== undefined) checkCode(scene.code, `${path}.code`, errors);
  if (scene.composition !== undefined) checkComposition(scene.composition, `${path}.composition`, errors);
  // A made voice is always labelled: the narration of this scene was written by a speech service, not recorded by the creator.
  if (scene.voice !== undefined) {
    if (!isObject(scene.voice)) errors.push({ path: `${path}.voice`, message: "The voice label must be an object like { source: \"ai\", name: \"Joanna\" }." });
    else {
      checkKeys(scene.voice, ["source", "name"], `${path}.voice`, errors);
      if (scene.voice.source !== "ai") errors.push({ path: `${path}.voice.source`, message: "The voice source must be ai." });
      if (typeof scene.voice.name !== "string" || scene.voice.name.length < 1 || scene.voice.name.length > 40) errors.push({ path: `${path}.voice.name`, message: "The voice name must be 1 to 40 characters." });
    }
  }
  if (scene.confirmed_revision !== undefined && scene.confirmed_revision !== null && (!isInt(scene.confirmed_revision) || scene.confirmed_revision < 1)) {
    errors.push({ path: `${path}.confirmed_revision`, message: "The confirmed revision must be null or a whole number, 1 or more." });
  }
  if (scene.duration_ms !== undefined && (!isInt(scene.duration_ms) || scene.duration_ms < TOUR_LIMITS.minSilentMs || scene.duration_ms > TOUR_LIMITS.maxSceneMs)) {
    errors.push({ path: `${path}.duration_ms`, message: `A scene's length must be a whole number of milliseconds from ${TOUR_LIMITS.minSilentMs} to ${TOUR_LIMITS.maxSceneMs}.` });
  }
  if (scene.presenter !== undefined) checkPresenter(scene.presenter, `${path}.presenter`, errors);
  if (scene.layers !== undefined) checkLayers(scene, path, errors);
  if (scene.cuts !== undefined) {
    const here = `${path}.cuts`;
    if (!Array.isArray(scene.cuts)) errors.push({ path: here, message: "The cuts must be a list." });
    else {
      if (!scene.recording && scene.cuts.length > 0) errors.push({ path: here, message: "Only a scene with a recording can have cuts." });
      if (scene.cuts.length > TOUR_LIMITS.maxCuts) errors.push({ path: here, message: `A scene can have at most ${TOUR_LIMITS.maxCuts} cuts.` });
      let previousEnd = 0;
      scene.cuts.forEach((cut, cIndex) => {
        const at = `${here}[${cIndex}]`;
        if (!isObject(cut)) return errors.push({ path: at, message: "A cut must be an object with a start and an end." });
        checkKeys(cut, ["start_ms", "end_ms"], at, errors);
        const { start_ms: start, end_ms: end } = cut;
        if (!isInt(start) || start < 0 || start > TOUR_LIMITS.maxSceneMs || !isInt(end) || end < 0 || end > TOUR_LIMITS.maxSceneMs) return errors.push({ path: at, message: `A cut's start and end must be whole numbers of milliseconds from 0 to ${TOUR_LIMITS.maxSceneMs}.` });
        if (end - start < TOUR_LIMITS.minCutMs) errors.push({ path: at, message: `A cut must be at least ${TOUR_LIMITS.minCutMs} milliseconds long.` });
        if (start < previousEnd) errors.push({ path: at, message: "Cuts must be in time order and must not overlap." });
        previousEnd = Math.max(previousEnd, end);
      });
    }
  }
  if (scene.trim !== undefined) {
    const here = `${path}.trim`;
    if (!isObject(scene.trim)) errors.push({ path: here, message: "The trim must be an object with a start and an end." });
    else {
      checkKeys(scene.trim, ["start_ms", "end_ms"], here, errors);
      const { start_ms: start, end_ms: end } = scene.trim;
      if (!isInt(start) || start < 0 || start > TOUR_LIMITS.maxSceneMs) errors.push({ path: `${here}.start_ms`, message: `The trim start must be a whole number of milliseconds from 0 to ${TOUR_LIMITS.maxSceneMs}.` });
      if (!isInt(end) || end < 0 || end > TOUR_LIMITS.maxSceneMs) errors.push({ path: `${here}.end_ms`, message: `The trim end must be a whole number of milliseconds from 0 to ${TOUR_LIMITS.maxSceneMs}.` });
      if (isInt(start) && isInt(end) && end - start < TOUR_LIMITS.minTrimMs) errors.push({ path: here, message: `A trimmed scene must be at least ${TOUR_LIMITS.minTrimMs} milliseconds long.` });
      if (!scene.recording) errors.push({ path: here, message: "Only a scene with a recording can be trimmed." });
    }
  }
  checkKey(scene.key, `${path}.key`, "A scene key", sceneKeys, errors);
  checkText(scene.title, `${path}.title`, "A scene title", { min: 1, max: TOUR_LIMITS.titleLength }, errors);
  if (scene.notes !== undefined) checkText(scene.notes, `${path}.notes`, "Scene notes", { max: TOUR_LIMITS.notesLength }, errors);
  if (scene.recording !== null && scene.recording !== undefined) {
    if (!isObject(scene.recording) || typeof scene.recording.id !== "string" || !UUID.test(scene.recording.id)) {
      errors.push({ path: `${path}.recording`, message: "A recording must be null or an object with a valid id." });
    } else {
      checkKeys(scene.recording, ["id", "duration_ms", "kind"], `${path}.recording`, errors);
      const { duration_ms: duration, kind } = scene.recording;
      if (duration !== undefined && (!isInt(duration) || duration < 0 || duration > TOUR_LIMITS.maxSceneMs)) errors.push({ path: `${path}.recording.duration_ms`, message: `The recording length must be a whole number of milliseconds from 0 to ${TOUR_LIMITS.maxSceneMs}.` });
      if (kind !== undefined && !RECORDING_KINDS.includes(kind)) errors.push({ path: `${path}.recording.kind`, message: `The recording kind must be one of: ${RECORDING_KINDS.join(", ")}.` });
    }
  }

  if (scene.diagram_id !== null && scene.diagram_id !== undefined && (typeof scene.diagram_id !== "string" || !UUID.test(scene.diagram_id))) {
    errors.push({ path: `${path}.diagram_id`, message: "The diagram must be null or the id of a diagram." });
  }
  // Highlight keys are checked against the scene's diagram when the caller supplies it. With a
  // diagram id and no library to look in, the keys can't be checked here.
  const library = options.diagrams;
  const diagram = scene.diagram_id && library ? library.get(scene.diagram_id) : null;
  if (scene.diagram_id && library && !diagram) errors.push({ path: `${path}.diagram_id`, message: "This scene's diagram was not found in your library." });
  const known = !scene.diagram_id ? { nodes: new Set(), edges: new Set() } : diagram ? { nodes: new Set(diagram.nodes.map((n) => n.key)), edges: new Set(diagram.edges.map((e) => e.key)) } : null;

  if (scene.highlights !== undefined) {
    if (!Array.isArray(scene.highlights)) errors.push({ path: `${path}.highlights`, message: "Highlights must be a list." });
    else {
      if (scene.highlights.length > TOUR_LIMITS.maxHighlightsPerScene) errors.push({ path: `${path}.highlights`, message: `A scene can have at most ${TOUR_LIMITS.maxHighlightsPerScene} highlights.` });
      let previous = -1;
      scene.highlights.forEach((highlight, hIndex) => {
        const here = `${path}.highlights[${hIndex}]`;
        if (!isObject(highlight)) {
          errors.push({ path: here, message: "A highlight must be an object." });
          return;
        }
        checkKeys(highlight, ["at_ms", "nodes", "edges"], here, errors);
        if (!isInt(highlight.at_ms) || highlight.at_ms < 0 || highlight.at_ms > TOUR_LIMITS.maxSceneMs) {
          errors.push({ path: `${here}.at_ms`, message: `A highlight time must be a whole number of milliseconds from 0 to ${TOUR_LIMITS.maxSceneMs}.` });
        } else {
          if (highlight.at_ms < previous) errors.push({ path: `${here}.at_ms`, message: "Highlights must be in time order." });
          previous = highlight.at_ms;
        }
        for (const field of ["nodes", "edges"]) {
          if (!Array.isArray(highlight[field])) errors.push({ path: `${here}.${field}`, message: `A highlight's ${field} must be a list of keys.` });
          else
            highlight[field].forEach((key, kIndex) => {
              if (typeof key !== "string" || (known && !known[field].has(key))) errors.push({ path: `${here}.${field}[${kIndex}]`, message: `"${String(key)}" is not ${field === "nodes" ? "a node" : "an edge"} in this scene.` });
            });
        }
      });
    }
  }
}

/**
 * Checks a tour document's structure. Returns { ok, errors }, where each error is
 * { path, message } and the message is a plain sentence. It does NOT check that referenced
 * files exist: that needs the snapshot, see validateReferences.
 */
export function validateTour(content, options = {}) {
  const errors = [];
  if (!isObject(content)) return { ok: false, errors: [{ path: "", message: "A tour must be an object." }] };
  checkKeys(content, ["schema", "scenes", "presenter", "transition", "caption_style", "fx", "style", "story"], "", errors);
  if (content.story !== undefined) errors.push(...checkPublicStory(content.story));
  if (content.style !== undefined) errors.push(...checkStyle(content.style, "style"));
  if (content.fx !== undefined) checkFx(content.fx, "fx", errors);
  if (content.caption_style !== undefined && !CAPTION_STYLES.includes(content.caption_style)) errors.push({ path: "caption_style", message: "The caption style must be one of: " + CAPTION_STYLES.join(", ") + "." });
  if (content.transition !== undefined) checkTransition(content.transition, "transition", errors);
  if (content.presenter !== undefined) checkPresenter(content.presenter, "presenter", errors);
  if (content.schema !== TOUR_SCHEMA_VERSION) errors.push({ path: "schema", message: `This tour uses format ${String(content.schema)}, and only format ${TOUR_SCHEMA_VERSION} is supported.` });
  if (!Array.isArray(content.scenes)) {
    errors.push({ path: "scenes", message: "Scenes must be a list." });
    return { ok: false, errors };
  }
  if (content.scenes.length > TOUR_LIMITS.maxScenes) errors.push({ path: "scenes", message: `A tour can have at most ${TOUR_LIMITS.maxScenes} scenes.` });
  const sceneKeys = new Set();
  content.scenes.forEach((scene, index) => checkScene(scene, index, sceneKeys, errors, options));
  const designed = content.scenes.filter((scene) => isObject(scene) && scene.composition !== undefined).length;
  if (designed > TOUR_LIMITS.maxCompositions) errors.push({ path: "scenes", message: `A tour can have at most ${TOUR_LIMITS.maxCompositions} designed scenes.` });
  const codeLength = content.scenes.reduce((sum, scene) => sum + (isObject(scene) && isObject(scene.composition) ? String(scene.composition.source ?? "").length + String(scene.composition.js ?? "").length : 0), 0);
  if (codeLength > TOUR_LIMITS.compositionTotalLength) errors.push({ path: "scenes", message: `The designed scenes of a tour can hold ${TOUR_LIMITS.compositionTotalLength.toLocaleString("en-US")} characters of code together. This tour has ${codeLength.toLocaleString("en-US")}. Design the simpler scenes with fewer pieces, or switch one back to the simple version.` });
  return { ok: errors.length === 0, errors };
}

/**
 * Checks a diagram's structure. Returns { ok, errors, nodes, edges } where nodes and edges are
 * the sets of keys found, for callers that check highlights against them.
 */
export function validateDiagram(diagram) {
  const errors = [];
  const used = checkDiagram(diagram, "", errors);
  const name = (error) => ({ ...error, path: error.path.replace(/^\./, "") });
  return { ok: errors.length === 0, errors: errors.map(name), ...used };
}
/**
 * Checks every code reference of a diagram against the snapshot's files.
 * @param {object} diagram { nodes, edges }
 * @param {Map<string, {line_count: number, language?: string}>} files path -> file facts
 * @returns {{ ok: boolean, errors: {path: string, message: string}[] }}
 */
export function validateReferences(diagram, files) {
  const errors = [];
  (diagram?.nodes ?? []).forEach((node, nodeIndex) => {
    (node?.references ?? []).forEach((ref, refIndex) => {
      const path = `nodes[${nodeIndex}].references[${refIndex}]`;
      const file = files.get(ref?.path);
      if (!file) errors.push({ path, message: `The file "${ref?.path}" isn't in this diagram's imported commit.` });
      else if (file.language === "image") errors.push({ path, message: `"${ref.path}" is an image, so it has no lines to point at.` });
      else if (ref.end_line > file.line_count) errors.push({ path, message: `"${ref.path}" has ${file.line_count} lines, so lines ${ref.start_line} to ${ref.end_line} don't exist.` });
    });
  });
  return { ok: errors.length === 0, errors };
}
