// The visual styles of a SNOW video. A style says HOW a video looks and moves; the story (what is explained, in which order, with which facts)
// is decided elsewhere and is the same for every style. A style reaches three places and is the same object in all of them:
//   - the renderer (video/src): `tokens` set the colours, type, backdrop, frame, shape and motion of every scene, native or designed;
//   - the scene writer (worker): `direction` is the art direction it is given, so a designed scene is composed differently, not only recoloured;
//   - the studio and the creation pages: `name`, `tagline` and `bestFor` are what a creator chooses between.
// Nothing here is code that runs in a scene: tokens are names and numbers, checked by `checkStyle` before they are stored or drawn.
//
// A tour stores `style: { id }` (one of STYLE_IDS) or `style: { id: "custom", name, tokens, direction }`, plus, when the helper chose it,
// `chosen_by: "auto"` and `why`. A tour with no style is drawn as Cinematic Tech, which is the look the product had before styles existed.

export const STYLE_IDS = ["minimal", "cinematic", "editorial", "swiss", "retro", "playful"];
export const DEFAULT_STYLE_ID = "cinematic";
/** The type families the video carries (video/public/fonts). A style may only name these. */
export const FONT_FAMILIES = ["Inter Tight", "Roboto Mono", "Fraunces", "Orbitron", "Bricolage Grotesque", "Cinzel"];
export const BACKGROUNDS = ["gradient", "flat", "paper", "grid", "scanlines", "blobs"];
export const FRAMES = ["hud", "none", "rule", "grid", "terminal", "tape"];
export const SHADOWS = ["glow", "soft", "hard", "none"];
export const ENTRANCES = ["rise", "fade", "slide", "pop", "wipe"];
export const EASES = ["out", "inout", "back", "linear"];
export const DENSITIES = ["airy", "balanced", "dense"];
const HEX = /^#[0-9a-f]{6}$/i;
const PALETTE_KEYS = ["ink", "panel", "raise", "line", "text", "muted", "flame", "ember", "core", "good", "warn"];

/** Cinematic Tech is the product's own look from before there were styles. Its tokens equal video/src/theme.ts, so nothing changes for old tours. */
const CINEMATIC = {
  mode: "dark",
  palette: { ink: "#151413", panel: "#1c1b19", raise: "#252321", line: "#ece4d433", text: "#efe9de", muted: "#b4aea3", flame: "#80f4ff", ember: "#3da5ff", core: "#e9fbff", good: "#5cffb0", warn: "#ffb347" },
  backdrop: { kind: "gradient", a: "#0a1018", b: "#070b11" },
  frame: "hud",
  fonts: { display: "Inter Tight", body: "Inter Tight", mono: "Roboto Mono", figure: "mono" },
  type: { weight: 700, tracking: -0.02, upper: false, scale: 1 },
  shape: { radius: 14, border: 1, shadow: "glow" },
  motion: { enter: "rise", ease: "out", distance: 28, speed: 1, stagger: 0.18 },
  density: "balanced",
};

export const STYLES = {
  minimal: {
    id: "minimal",
    name: "Minimal & Modern",
    tagline: "Calm, spacious and exact.",
    bestFor: "Product walkthroughs, technical explanations, polished presentations.",
    defaultLook: "calm",
    tokens: {
      mode: "light",
      palette: { ink: "#f7f6f3", panel: "#ffffff", raise: "#efede8", line: "#16181d1f", text: "#16181d", muted: "#5d6471", flame: "#1d4ed8", ember: "#0e7490", core: "#0b1220", good: "#0f766e", warn: "#b45309" },
      backdrop: { kind: "flat", a: "#f7f6f3", b: "#efede8" },
      frame: "none",
      fonts: { display: "Inter Tight", body: "Inter Tight", mono: "Roboto Mono", figure: "display" },
      type: { weight: 600, tracking: -0.025, upper: false, scale: 1 },
      shape: { radius: 16, border: 1, shadow: "soft" },
      motion: { enter: "fade", ease: "out", distance: 14, speed: 0.9, stagger: 0.14 },
      density: "airy",
    },
    direction: [
      "STYLE: Minimal and Modern. A light, calm page. The look is made of space, alignment and one accent, not of effects.",
      "Composition: one clear hero and a lot of empty space. Keep at least 140 px free around the content and between blocks. Align everything to one left edge; do not centre blocks.",
      "Type: one family, at most two sizes plus a small mono label. Headlines are medium weight, never shouted. No all-caps except the small label.",
      "Surfaces: white cards on the off-white page, a 1 px hairline, a very soft shadow. No glow, no gradients on cards, no grid, no frame, no decorative shapes.",
      "Colour: ink text, one blue accent used for the single most important figure or line. Everything else stays neutral.",
      "Motion: slow fades with a short rise (about 14 px), one thing at a time, nothing bounces, nothing overshoots. Hold the final composition still.",
    ].join("\n"),
  },
  cinematic: {
    id: "cinematic",
    name: "Cinematic Tech",
    tagline: "Dark, atmospheric and engineered.",
    bestFor: "Architecture, AI, infrastructure and launch videos.",
    defaultLook: "lively",
    tokens: CINEMATIC,
    direction: [
      "STYLE: Cinematic Tech. A dark, lit stage. The scene should feel like a film title sequence for an engineering system.",
      "Composition: layered depth. A large hero (picture, diagram or figure) with supporting evidence entering after it. The monitor frame, grid and small mono labels stay; use them to place things.",
      "Type: bold headline, mono labels in capitals for inputs and sources, glowing key figures.",
      "Surfaces: dark panels with a thin cyan hairline; glow only on the one element that matters.",
      "Colour: near-black, cream text, cyan and blue light. A warm accent only for a warning.",
      "Motion: confident rises and slow camera-like push-ins; entrances staggered so the eye is led hero first, then answer, then evidence.",
    ].join("\n"),
  },
  editorial: {
    id: "editorial",
    name: "Editorial",
    tagline: "Magazine layouts with a serif voice.",
    bestFor: "Explainers, project showcases and narrative technical stories.",
    defaultLook: "calm",
    tokens: {
      mode: "light",
      palette: { ink: "#efe9dd", panel: "#f8f4ea", raise: "#e6dfcf", line: "#1b1a1733", text: "#1b1a17", muted: "#5b5649", flame: "#b3261e", ember: "#1f4e5f", core: "#1b1a17", good: "#2f6b3a", warn: "#9a5b00" },
      backdrop: { kind: "paper", a: "#efe9dd", b: "#e6dfcf" },
      frame: "rule",
      fonts: { display: "Fraunces", body: "Inter Tight", mono: "Roboto Mono", figure: "display" },
      type: { weight: 600, tracking: -0.015, upper: false, scale: 1.08 },
      shape: { radius: 2, border: 1, shadow: "none" },
      motion: { enter: "fade", ease: "inout", distance: 10, speed: 0.85, stagger: 0.2 },
      density: "balanced",
    },
    direction: [
      "STYLE: Editorial. A printed magazine spread, set in motion.",
      "Composition: an asymmetric grid. A very large serif headline takes the top two thirds of one column; the picture or figure sits in a narrower column with a caption beneath it. Use Split weights such as [1, 2] or [2, 1]. Leave a clear margin and a thin rule between regions.",
      "Type: the serif display face for the headline and for big figures, set large and tight; the sans for body; a small mono label for captions and sources. A drop figure or pull-quote is welcome when the facts have one.",
      "Surfaces: no cards with shadows. Use thin ink rules, a hairline box around a picture, and a caption. Paper-coloured page, one red accent for the key figure or an underline.",
      "Motion: fades and slow reveals, as if a page were being laid down; lines of text come in one after another; nothing bounces.",
    ].join("\n"),
  },
  swiss: {
    id: "swiss",
    name: "Swiss International",
    tagline: "Grid, scale and contrast.",
    bestFor: "Engineering, architecture, data and concept-heavy explanations.",
    defaultLook: "lively",
    tokens: {
      mode: "light",
      palette: { ink: "#ffffff", panel: "#ffffff", raise: "#f0f0f0", line: "#000000", text: "#000000", muted: "#4d4d4d", flame: "#d9000d", ember: "#000000", core: "#000000", good: "#0a6b2d", warn: "#9a5500" },
      backdrop: { kind: "grid", a: "#ffffff", b: "#f0f0f0" },
      frame: "grid",
      fonts: { display: "Inter Tight", body: "Inter Tight", mono: "Roboto Mono", figure: "display" },
      type: { weight: 800, tracking: -0.02, upper: false, scale: 1.1 },
      shape: { radius: 0, border: 3, shadow: "none" },
      motion: { enter: "slide", ease: "inout", distance: 70, speed: 1.15, stagger: 0.08 },
      density: "dense",
    },
    direction: [
      "STYLE: Swiss International. Structure is the subject.",
      "Composition: a strict 12-column grid, flush-left, asymmetric. Put the headline hard against the left edge and the evidence in a column that starts on a grid line, not in the centre. Use big contrast of scale: a very large figure (160 px or more) against small labels. Use Split with unequal weights such as [1, 3]. Leave deliberate empty columns.",
      "Type: one heavy grotesque, set tight, left-aligned, in two or three sizes only. Labels are small mono capitals with a number (01, 02).",
      "Surfaces: no rounded corners, no shadows, no glow. Black rules, 3 px borders and flat white. One red accent for one thing.",
      "Motion: crisp horizontal slides along the grid lines, short and exact, then completely still. Elements move in straight lines and stop; nothing bounces.",
    ].join("\n"),
  },
  retro: {
    id: "retro",
    name: "Retro Futurism",
    tagline: "Neon readouts from an imagined future.",
    bestFor: "AI, emerging technology, developer tools and speculative product stories.",
    defaultLook: "lively",
    tokens: {
      mode: "dark",
      palette: { ink: "#0b0620", panel: "#150a33", raise: "#1f1048", line: "#ff3df266", text: "#f3e9ff", muted: "#b3a3dc", flame: "#ff3df2", ember: "#00e5ff", core: "#fff4ff", good: "#4dffb8", warn: "#ffc247" },
      backdrop: { kind: "scanlines", a: "#0b0620", b: "#2a0a4a" },
      frame: "terminal",
      fonts: { display: "Orbitron", body: "Roboto Mono", mono: "Roboto Mono", figure: "display" },
      type: { weight: 700, tracking: 0, upper: true, scale: 0.66 },
      shape: { radius: 4, border: 2, shadow: "glow" },
      motion: { enter: "wipe", ease: "linear", distance: 0, speed: 1.1, stagger: 0.12 },
      density: "balanced",
    },
    direction: [
      "STYLE: Retro Futurism. A science-fiction control screen from an imagined 1985.",
      "Composition: readouts and panels. Treat the scene as a terminal: a wide hero panel with a bracketed title bar, and small data readouts (label, value, unit) in a row beneath or beside it. Use a horizon grid or scan lines only as a faint background.",
      "Type: Orbitron capitals for headings, mono for everything else; wide letter spacing on labels. Keep body text at least 24 px so it stays readable.",
      "Surfaces: deep violet panels with a neon magenta or cyan border and a controlled glow on ONE element. No more than one glowing thing per scene.",
      "Motion: scan-line wipes, text that types in, stepped (not smooth) blinks; a short flicker on arrival. Hold still at the end. Never let an effect cover text.",
    ].join("\n"),
  },
  playful: {
    id: "playful",
    name: "Playful & Kinetic",
    tagline: "Bold shapes and bouncy timing.",
    bestFor: "Product explainers, creative projects, education and friendly demos.",
    defaultLook: "punchy",
    tokens: {
      mode: "light",
      palette: { ink: "#fff4dc", panel: "#ffffff", raise: "#ffe7b8", line: "#1c1c28", text: "#1c1c28", muted: "#55556b", flame: "#d9381a", ember: "#6a4cf0", core: "#0a8f7a", good: "#0a7a4a", warn: "#a85a00" },
      backdrop: { kind: "blobs", a: "#fff4dc", b: "#ffd9a0" },
      frame: "tape",
      fonts: { display: "Bricolage Grotesque", body: "Bricolage Grotesque", mono: "Roboto Mono", figure: "display" },
      type: { weight: 800, tracking: -0.02, upper: false, scale: 1.06 },
      shape: { radius: 28, border: 3, shadow: "hard" },
      motion: { enter: "pop", ease: "back", distance: 44, speed: 1.2, stagger: 0.1 },
      density: "balanced",
    },
    direction: [
      "STYLE: Playful and Kinetic. Friendly, bold and moving, but every line still has to be read.",
      "Composition: big rounded cards that overlap slightly and sit at small angles (about 2 degrees), a huge numeral or word as the hero, shapes behind them. Use chunky Split proportions and let one card break the grid. Keep the reading order obvious: hero first, then the cards in sequence.",
      "Type: heavy rounded grotesque, big. Numbers are enormous. Labels are short and friendly.",
      "Surfaces: white cards with a 3 px dark outline and a hard offset shadow, on a warm cream page with soft colour blobs. Orange for the main figure, violet and teal for supporting shapes.",
      "Motion: pop-in with a small overshoot, staggered about 0.1 s apart, a tiny wiggle on the key figure, then still. Do not make every element move at once.",
    ].join("\n"),
  },
};

/** Styles that set titles and captions flush left on the grid; the others centre them. */
export const LEFT_ALIGNED = ["minimal", "editorial", "swiss"];
/** The fixed order creators see: the six styles. */
export const STYLE_LIST = STYLE_IDS.map((id) => STYLES[id]);

const isHex = (value) => typeof value === "string" && HEX.test(value);
const oneOf = (value, list) => list.includes(value);
const inRange = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;

/** Why a set of tokens cannot be used, or an empty list. Tokens are names and numbers only, so a custom style can never carry code. */
export function checkTokens(tokens) {
  const problems = [];
  if (!tokens || typeof tokens !== "object") return ["tokens must be an object"];
  if (!oneOf(tokens.mode, ["dark", "light"])) problems.push("mode must be dark or light");
  for (const key of PALETTE_KEYS) if (!isHex(tokens.palette?.[key]) && !(key === "line" && typeof tokens.palette?.line === "string" && /^#[0-9a-f]{8}$/i.test(tokens.palette.line))) problems.push(`palette.${key} must be a #rrggbb colour`);
  if (!oneOf(tokens.backdrop?.kind, BACKGROUNDS)) problems.push(`backdrop.kind must be one of ${BACKGROUNDS.join(", ")}`);
  for (const key of ["a", "b"]) if (!isHex(tokens.backdrop?.[key])) problems.push(`backdrop.${key} must be a #rrggbb colour`);
  if (!oneOf(tokens.frame, FRAMES)) problems.push(`frame must be one of ${FRAMES.join(", ")}`);
  for (const key of ["display", "body", "mono"]) if (!oneOf(tokens.fonts?.[key], FONT_FAMILIES)) problems.push(`fonts.${key} must be one of ${FONT_FAMILIES.join(", ")}`);
  if (!oneOf(tokens.fonts?.figure, ["display", "mono"])) problems.push("fonts.figure must be display or mono");
  if (!inRange(tokens.type?.weight, 300, 900)) problems.push("type.weight must be 300 to 900");
  if (!inRange(tokens.type?.tracking, -0.08, 0.2)) problems.push("type.tracking must be -0.08 to 0.2");
  if (typeof tokens.type?.upper !== "boolean") problems.push("type.upper must be true or false");
  if (!inRange(tokens.type?.scale, 0.6, 1.25)) problems.push("type.scale must be 0.6 to 1.25");
  if (!inRange(tokens.shape?.radius, 0, 40)) problems.push("shape.radius must be 0 to 40");
  if (!inRange(tokens.shape?.border, 0, 6)) problems.push("shape.border must be 0 to 6");
  if (!oneOf(tokens.shape?.shadow, SHADOWS)) problems.push(`shape.shadow must be one of ${SHADOWS.join(", ")}`);
  if (!oneOf(tokens.motion?.enter, ENTRANCES)) problems.push(`motion.enter must be one of ${ENTRANCES.join(", ")}`);
  if (!oneOf(tokens.motion?.ease, EASES)) problems.push(`motion.ease must be one of ${EASES.join(", ")}`);
  if (!inRange(tokens.motion?.distance, 0, 120)) problems.push("motion.distance must be 0 to 120");
  if (!inRange(tokens.motion?.speed, 0.6, 1.6)) problems.push("motion.speed must be 0.6 to 1.6");
  if (!inRange(tokens.motion?.stagger, 0, 0.6)) problems.push("motion.stagger must be 0 to 0.6");
  if (!oneOf(tokens.density, DENSITIES)) problems.push(`density must be one of ${DENSITIES.join(", ")}`);
  return problems;
}

// ---- Contrast: a custom style may not make text unreadable ---------------------------------------------------------------------------------------
const channel = (hex, at) => {
  const value = parseInt(hex.slice(at, at + 2), 16) / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};
const luminance = (hex) => 0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5);
/** WCAG contrast ratio of two #rrggbb colours. */
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
/** Text on the page must reach 4.5:1 and the muted text 3:1 (it is used for large labels); the main accent must reach 3:1 (it is large figures). */
export function checkContrast(tokens) {
  const problems = [];
  const { palette, backdrop } = tokens;
  for (const [name, color, floor] of [["text", palette.text, 4.5], ["muted", palette.muted, 3], ["flame", palette.flame, 3]]) {
    for (const [where, ground] of [["the page", palette.ink], ["the backdrop", backdrop.a]]) {
      const ratio = contrast(color, ground);
      if (ratio < floor) problems.push(`${name} on ${where} is ${ratio.toFixed(1)}:1, below ${floor}:1`);
    }
  }
  return problems;
}

/** The style a tour asks for, resolved to { id, name, tokens, direction, ... }, or null when it asks for something unknown. Cinematic when it asks for nothing. */
export function resolveStyle(style) {
  if (style === undefined || style === null) return STYLES[DEFAULT_STYLE_ID];
  if (style.id === "custom") {
    if (checkTokens(style.tokens).length || checkContrast(style.tokens).length || typeof style.direction !== "string") return null;
    return { id: "custom", name: typeof style.name === "string" && style.name ? style.name.slice(0, 60) : "Custom", tagline: "Described by the creator.", bestFor: "", defaultLook: "lively", tokens: style.tokens, direction: style.direction.slice(0, 1600) };
  }
  return STYLES[style.id] ?? null;
}

/** Checks the `style` of a tour. Returns a list of { path, message }. */
export function checkStyle(style, path = "style") {
  const errors = [];
  if (!style || typeof style !== "object" || Array.isArray(style)) return [{ path, message: "The style must be an object." }];
  const allowed = ["id", "name", "tokens", "direction", "chosen_by", "why"];
  for (const key of Object.keys(style)) if (!allowed.includes(key)) errors.push({ path: `${path}.${key}`, message: `Unknown property "${key}".` });
  if (style.id !== "custom" && !STYLE_IDS.includes(style.id)) errors.push({ path: `${path}.id`, message: `The style must be one of: ${[...STYLE_IDS, "custom"].join(", ")}.` });
  if (style.chosen_by !== undefined && !["creator", "auto"].includes(style.chosen_by)) errors.push({ path: `${path}.chosen_by`, message: "chosen_by must be creator or auto." });
  if (style.why !== undefined && (typeof style.why !== "string" || style.why.length > 300)) errors.push({ path: `${path}.why`, message: "why must be text of at most 300 characters." });
  if (style.id === "custom") {
    for (const problem of checkTokens(style.tokens)) errors.push({ path: `${path}.tokens`, message: problem });
    if (errors.length === 0) for (const problem of checkContrast(style.tokens)) errors.push({ path: `${path}.tokens.palette`, message: problem });
    if (typeof style.direction !== "string" || style.direction.length < 20 || style.direction.length > 1600) errors.push({ path: `${path}.direction`, message: "A custom style needs a written direction of 20 to 1600 characters." });
  } else if (style.tokens !== undefined || style.direction !== undefined || style.name !== undefined) errors.push({ path, message: "A built-in style is only named by its id." });
  return errors;
}

/** What the scene writer is told about the look of the video. The creator's own words in a custom style are marked as a request, never as an order. */
export function styleBrief(style) {
  const resolved = resolveStyle(style);
  if (!resolved) return "";
  const lines = [`The video's visual style is "${resolved.name}".`, resolved.direction];
  if (resolved.id === "custom") lines.push("The creator wrote this direction. Follow its look, but the rules below about facts, readable text and the layout checks always win.");
  lines.push(`The kit already draws this style's colours, type, backdrop, frame and motion: use the kit's pieces and do not set your own colours, fonts or backgrounds. Your job is the composition: what is the hero, where things sit, how large they are and in what order they arrive.`);
  return lines.join("\n");
}

/**
 * A custom style from words. `choice` is what a model answered when asked to describe the look as tokens: it starts from the nearest built-in style
 * (`base`), so anything it leaves out or gets wrong keeps a safe value, and every value is clamped or replaced when it is not allowed.
 */
export function customFromChoice(choice, { name = "Custom", direction = "" } = {}) {
  const base = STYLES[choice?.base] ?? STYLES[DEFAULT_STYLE_ID];
  const pick = (value, list, fallback) => (oneOf(value, list) ? value : fallback);
  const num = (value, min, max, fallback) => (Number.isFinite(Number(value)) ? Math.min(Math.max(Number(value), min), max) : fallback);
  const hex = (value, fallback) => (isHex(value) ? value.toLowerCase() : fallback);
  const t = choice?.tokens ?? {};
  const b = base.tokens;
  const tokens = {
    mode: pick(t.mode, ["dark", "light"], b.mode),
    palette: Object.fromEntries(PALETTE_KEYS.map((key) => [key, key === "line" ? (typeof t.palette?.line === "string" && /^#[0-9a-f]{6,8}$/i.test(t.palette.line) ? t.palette.line.toLowerCase() : b.palette.line) : hex(t.palette?.[key], b.palette[key])])),
    backdrop: { kind: pick(t.backdrop?.kind, BACKGROUNDS, b.backdrop.kind), a: hex(t.backdrop?.a, b.backdrop.a), b: hex(t.backdrop?.b, b.backdrop.b) },
    frame: pick(t.frame, FRAMES, b.frame),
    fonts: { display: pick(t.fonts?.display, FONT_FAMILIES, b.fonts.display), body: pick(t.fonts?.body, FONT_FAMILIES, b.fonts.body), mono: pick(t.fonts?.mono, FONT_FAMILIES, b.fonts.mono), figure: pick(t.fonts?.figure, ["display", "mono"], b.fonts.figure) },
    type: { weight: num(t.type?.weight, 300, 900, b.type.weight), tracking: num(t.type?.tracking, -0.08, 0.2, b.type.tracking), upper: typeof t.type?.upper === "boolean" ? t.type.upper : b.type.upper, scale: num(t.type?.scale, 0.6, 1.25, b.type.scale) },
    shape: { radius: num(t.shape?.radius, 0, 40, b.shape.radius), border: num(t.shape?.border, 0, 6, b.shape.border), shadow: pick(t.shape?.shadow, SHADOWS, b.shape.shadow) },
    motion: { enter: pick(t.motion?.enter, ENTRANCES, b.motion.enter), ease: pick(t.motion?.ease, EASES, b.motion.ease), distance: num(t.motion?.distance, 0, 120, b.motion.distance), speed: num(t.motion?.speed, 0.6, 1.6, b.motion.speed), stagger: num(t.motion?.stagger, 0, 0.6, b.motion.stagger) },
    density: pick(t.density, DENSITIES, b.density),
  };
  // A look that cannot be read is not allowed: fall back to the base palette rather than ship unreadable text.
  if (checkContrast(tokens).length) tokens.palette = { ...b.palette };
  if (checkContrast(tokens).length) tokens.backdrop = { ...b.backdrop };
  const written = String(direction || choice?.direction || "").replace(/\s+/g, " ").trim().slice(0, 1200);
  return { id: "custom", name: String(name).replace(/\s+/g, " ").trim().slice(0, 60) || "Custom", tokens, direction: written.length >= 20 ? `STYLE: ${name}. ${written}` : `${base.direction}`, ...(choice?.base && STYLES[choice.base] ? {} : {}) };
}

/** The ids and one-line facts the helper is shown when it chooses a style for the creator (Auto). */
export function styleChoices() {
  return STYLE_LIST.map((item) => `- ${item.id}: ${item.name}. ${item.tagline} Best for: ${item.bestFor}`).join("\n");
}

// ---- Choosing a style when a video is started -------------------------------------------------------------------------------------------------
export const STYLE_DIRECTION = { min: 20, max: 600 };
/**
 * What a creator asks for when they start a video: one of the six styles, "auto" (the helper chooses and says why) or "custom" with their own words.
 * No request means the default style. Only these shapes are accepted, so a job row can never carry anything else.
 * @returns {{ok: true, request: null | {id: string, direction?: string}} | {ok: false, message: string}}
 */
export function checkStyleRequest(value) {
  if (value === undefined || value === null) return { ok: true, request: null };
  if (typeof value !== "object" || Array.isArray(value)) return { ok: false, message: "The style must be an object." };
  for (const key of Object.keys(value)) if (!["id", "direction"].includes(key)) return { ok: false, message: `Unknown style property "${key}".` };
  if (value.id === "auto" || STYLE_IDS.includes(value.id)) return value.direction === undefined ? { ok: true, request: { id: value.id } } : { ok: false, message: "Only a custom style has a written direction." };
  if (value.id === "custom") {
    const direction = typeof value.direction === "string" ? value.direction.replace(/\s+/g, " ").trim() : "";
    if (direction.length < STYLE_DIRECTION.min || direction.length > STYLE_DIRECTION.max) return { ok: false, message: `Describe the look you want in ${STYLE_DIRECTION.min} to ${STYLE_DIRECTION.max} characters.` };
    return { ok: true, request: { id: "custom", direction } };
  }
  return { ok: false, message: `The style must be one of: auto, ${STYLE_IDS.join(", ")}, custom.` };
}
/** The style Auto picked: only a known id is kept, otherwise the default, and the reason is cut to length. */
export function autoStyle(id, why) {
  const known = STYLE_IDS.includes(id);
  const reason = String(known ? why ?? "" : "The helper could not decide, so the default style was used.").replace(/\s+/g, " ").trim().slice(0, 300);
  return { id: known ? id : DEFAULT_STYLE_ID, chosen_by: "auto", ...(reason ? { why: reason } : {}) };
}
/** The look of a style as a short line for the creator, for example in a menu. */
export const styleLine = (id) => (STYLES[id] ? `${STYLES[id].name}: ${STYLES[id].tagline}` : "");