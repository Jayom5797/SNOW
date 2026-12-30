// Checks for a scene that a model WRITES AS CODE (task 50). No dependencies, so the worker, the editor and the spike runner all use it.
//
// Two kinds of check, both returning plain sentences that go straight back to the model:
//   codeProblems(code, options)  reads the text of the file: imports, banned calls, the exported component, figures typed into text.
//   layoutProblems(report)       reads what was MEASURED in a drawn frame (the kit's probe): text past the edge, text too small, boxes
//                                that overlap, text spilling out of its card, a stage that is mostly empty, nothing that leads the eye.
// Models guess pixel positions and cannot see their own result, so most of what goes wrong is layout. Measuring the real boxes and quoting
// them back ("the text 'Glioma' is 40 px past the bottom") fixes that without a second model looking at a picture.

import { BACKDROP_KINDS, MATERIAL_KINDS, PROP_NAMES } from "./props.js";

export const STAGE = { width: 1920, height: 1080 };
/** The area scene content may use (the Screen piece lays its children out inside it). */
export const SAFE = { x: 110, y: 100, w: 1700, h: 884 };
/** The area a CINEMA scene may use (the Stage piece fills the whole picture, so the margin is only what keeps text off the very edge). */
export const CINEMA_SAFE = { x: 24, y: 24, w: 1872, h: 1032 };
export const MIN_TEXT_PX = 17;
export const MAX_CODE_CHARS = 30000;
/** The longest "change this scene" request a creator may send, in characters (the API keeps its own copy of this number). */
export const MAX_CHANGE_CHARS = 300;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
/** A creator's request to change a designed scene, cleaned: control characters out, spaces collapsed. Returns null when there is none, or "" when it is empty. Throws a plain message when it is not text or too long. */
export function cleanChangeRequest(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new Error("The change must be written as text.");
  const text = value.replace(CONTROL, "").replace(/\s+/g, " ").trim();
  if (text.length === 0) throw new Error("Write what should change.");
  if (text.length > MAX_CHANGE_CHARS) throw new Error(`Keep the change to ${MAX_CHANGE_CHARS} characters. It is ${text.length}.`);
  return text;
}
export const ALLOWED_IMPORTS = ["react", "remotion", "../../../src/kit"];
const TOLERANCE = 4;

const BANNED = /\b(fetch|eval|XMLHttpRequest|WebSocket|localStorage|sessionStorage|document|window|process|require|setTimeout|setInterval|globalThis|navigator|location|importScripts|Worker|postMessage)\b|\bimport\s*\(|\bnew\s+Function\b|\bconstructor\s*\[/;

/** The longest ```tsx block of an answer, or null. */
export function extractCode(text) {
  const blocks = [...String(text).matchAll(/```(?:tsx|typescript|ts|jsx|js)?\s*\n([\s\S]*?)```/g)].map((match) => match[1]);
  return blocks.sort((a, b) => b.length - a.length)[0] ?? null;
}

/** Every number that appears anywhere in `facts` (numbers and the digits inside strings), as strings, for the figures check. */
export function numbersIn(facts) {
  const found = new Set();
  const walk = (value) => {
    if (typeof value === "number") found.add(String(value));
    else if (typeof value === "string") for (const match of value.match(/\d+(?:\.\d+)?/g) ?? []) found.add(match);
    else if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === "object") Object.values(value).forEach(walk);
  };
  walk(facts);
  return found;
}

/**
 * Problems found by reading the code.
 * `allowedNumbers` is a Set of strings: the figures the scene may show. `keep` lists text that may contain a long dash (a quoted line).
 */
export function codeProblems(code, { allowedNumbers = new Set(), keep = [], maxSeconds = 8, imageAspects = [] } = {}) {
  const problems = [];
  for (const match of code.matchAll(/(?:import|export)[^;]*?from\s+["']([^"']+)["']/g)) {
    if (!ALLOWED_IMPORTS.includes(match[1])) problems.push(`import from "${match[1]}" is not allowed. Only ${ALLOWED_IMPORTS.map((name) => `"${name}"`).join(", ")}.`);
  }
  const banned = code.match(BANNED);
  if (banned) problems.push(`"${banned[0].trim()}" is not allowed in a scene.`);
  if (!/export\s+(const|function)\s+Scene\b/.test(code)) problems.push("The file must export a named component `Scene`.");
  const withoutKept = keep.reduce((text, line) => text.split(line).join(""), code);
  if (/[\u2013\u2014]/.test(withoutKept)) problems.push("Do not use long dashes in the text. Use a comma, a colon or a full stop.");
  const late = [...code.matchAll(/\b(?:at|gap|over)=\{\s*(\d+(?:\.\d+)?)\s*\}/g)].filter((match) => (match[0].startsWith("gap") ? Number(match[1]) > 1 : Number(match[1]) >= maxSeconds)).map((match) => match[0]);
  if (late.length) problems.push(`These times are in SECONDS: ${late.join(", ")}. Everything must be on screen well before the end of the scene; a gap between rows is at most 1 second.`);
  // A Frame draws its picture in the shape it is told. A number that is not the picture's own aspect ratio crops or squeezes the picture.
  if (imageAspects.length) {
    for (const match of code.matchAll(/<Frame\b[^>]*?\baspect=\{\s*(\d+(?:\.\d+)?)\s*\}/g)) {
      const given = Number(match[1]);
      if (!imageAspects.some((aspect) => Math.abs(given - aspect) <= 0.04 * aspect)) problems.push(`<Frame aspect={${match[1]}}> does not match the picture (its aspect is ${imageAspects.map((aspect) => Number(aspect).toFixed(4)).join(" or ")}). Pass the picture's own aspect, images[key].aspect, so it is not cropped or squeezed.`);
    }
  }
  // cell(col, row) returns a PAIR [x, y]. Handed whole to x or y, the text or prop lands off the top of the picture and the layout error never says why.
  const pairs = [...code.matchAll(/\b(?:const|let)\s+([A-Za-z_]\w*)\s*=\s*cell\s*\(/g)].map((match) => match[1]);
  const wholePair = [...code.matchAll(/\b(x|y|cx|cy)=\{\s*(cell\s*\([^)]*\)(?!\s*\[)|[A-Za-z_]\w*(?=\s*\}))/g)].filter((match) => match[2].startsWith("cell") || pairs.includes(match[2]));
  if (wholePair.length) problems.push(`${wholePair[0][1]}={${wholePair[0][2].replace(/\s+/g, " ")}} passes a whole [x, y] pair. cell(col, row) returns a pair: write const [cx, cy] = cell(5, 1) and use x={cx} y={cy}, or x={cell(5, 1)[0]} y={cell(5, 1)[1]}. Only from, to and similar point props take the pair.`);
  // The illustration pieces take a name: a name the kit does not know would draw a stand-in cube, so say so before anything is drawn.
  for (const [tag, attribute, names] of [["Prop", "name", PROP_NAMES], ["Backdrop", "kind", BACKDROP_KINDS], ["Material", "kind", MATERIAL_KINDS]]) {
    for (const match of code.matchAll(new RegExp(`<${tag}\\b[^>]*?\\b${attribute}=(?:"([^"]*)"|\\{"([^"]*)"\\})`, "g"))) {
      const given = match[1] ?? match[2];
      if (!names.includes(given)) problems.push(`<${tag} ${attribute}="${given}"> does not exist. The ${tag === "Prop" ? "props" : tag === "Backdrop" ? "backdrops" : "materials"} are: ${names.join(", ")}.`);
    }
  }
  if (code.length > MAX_CODE_CHARS) problems.push(`The file is too long (at most ${MAX_CODE_CHARS.toLocaleString("en-US")} characters).`);
  // Figures typed into text: a string or JSX text that holds a number which is not in the facts. Style values are not text: a string that
  // follows a CSS property name (width: "100%"), a colour or a transform is skipped, and so is the "03 / 08" label of a film.
  // Numbers inside the drawing itself: the path data, the view box, the points, the size of a shape. They are geometry, not figures.
  const SVG_ATTRIBUTE = /\b(?:d|viewBox|points|transform|cx|cy|r|rx|ry|x1|x2|y1|y2|x|y|width|height|strokeWidth|strokeDasharray|strokeDashoffset|pathLength|offset|dx|dy|opacity|fill|stroke)\s*=\s*$/;
  const CSS_PROPERTY = /\b(?:width|height|min\w*|max\w*|left|right|top|bottom|inset|margin\w*|padding\w*|gap|rowGap|columnGap|fontSize|fontWeight|lineHeight|letterSpacing|flex\w*|grid\w*|transform\w*|border\w*|opacity|zIndex|background\w*|boxShadow|textShadow|filter|objectPosition|objectFit|translate\w*|scale|rotate|aspectRatio|animation\w*|transition\w*)\s*:\s*$/;
  const typed = new Set();
  for (const match of code.matchAll(/(["'`])((?:\\.|(?!\1).)*?)\1|>([^<>{}]+)</g)) {
    const text = match[2] ?? match[3] ?? "";
    // A picture is looked up by its path (images["docs/shot-01.png"]); the digits in a file name are not figures.
    if (match[2] !== undefined && /\bimages\s*\[\s*$/.test(code.slice(Math.max(0, match.index - 14), match.index))) continue;
    if (match[2] !== undefined && (CSS_PROPERTY.test(code.slice(Math.max(0, match.index - 40), match.index)) || SVG_ATTRIBUTE.test(code.slice(Math.max(0, match.index - 20), match.index)))) continue;
    // Between a `>` and a `<` there can be code, not text: a comparison (`t > 2.6 && <Piece />`), a condition, an arrow function.
    if (match[3] !== undefined && /[?=;&|]|=>/.test(text)) continue;
    // SVG path data (a string of drawing commands and coordinates, "M40 20 C60 10 ...") is geometry, wherever it is kept.
    if (/^\s*[MmLlHhVvCcSsQqTtAaZz][\dMmLlHhVvCcSsQqTtAaZz\s.,eE+-]*$/.test(text) && /\d/.test(text)) continue;
    if (/rgba?\(|hsla?\(|gradient|translate|scale|rotate|cubic|blur|shadow|calc\(|var\(|#[0-9a-f]{3,8}\b/i.test(text)) continue;
    if (/^\s*\d{1,2}\s*\/\s*\d{1,2}\s*$/.test(text)) continue;
    for (const number of text.match(/\d+(?:\.\d+)?/g) ?? []) typed.add(number);
  }  const ungrounded = [...typed].filter((number) => !allowedNumbers.has(number) && (number.includes(".") || number.replace(/\D/g, "").length >= 2) && !["1920", "1080"].includes(number));
  if (ungrounded.length) problems.push(`These figures are typed into the text but are not in the facts: ${ungrounded.slice(0, 8).join(", ")}. Read figures from the data, never type them.`);
  return problems;
}

const area = (box) => Math.max(box.w, 0) * Math.max(box.h, 0);
const overlap = (a, b) => ({ w: Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h: Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) });
const hit = (a, b) => {
  const o = overlap(a, b);
  return o.w > 0 && o.h > 0 ? o.w * o.h : 0;
};
const px = (value) => Math.round(value);
const quote = (text) => `"${String(text).replace(/\s+/g, " ").slice(0, 32)}${String(text).length > 32 ? "..." : ""}"`;
const where = (box) => `x ${px(box.x)} to ${px(box.x + box.w)}, y ${px(box.y)} to ${px(box.y + box.h)}`;

/**
 * Problems found by measuring a drawn frame. `report` comes from the kit's probe:
 *   { items: [{ text, x, y, w, h, font, opacity, block }], blocks: [{ id, kind: "panel"|"picture", x, y, w, h, opacity }] }
 * Positions are pixels on the 1920 x 1080 stage. Only things that are visible (opacity at least 0.5) are judged; anything still
 * fading in is reported once, as "not settled", because a scene must be on screen well before it ends.
 */
const PAGE_SAFE = SAFE;
export function layoutProblems(report, { settledAt = true } = {}) {
  const problems = [];
  const cinema = report?.mode === "cinema";
  const SAFE = cinema ? CINEMA_SAFE : PAGE_SAFE;
  const areaName = `${SAFE.w} x ${SAFE.h}`;
  const items = (report?.items ?? []).filter((item) => item.w > 0 && item.h > 0);
  const blocks = (report?.blocks ?? []).filter((block) => block.w > 0 && block.h > 0);
  const shown = items.filter((item) => item.opacity >= 0.5);
  const shownBlocks = blocks.filter((block) => block.opacity >= 0.5);
  if (settledAt) {
    const fading = items.filter((item) => item.opacity < 0.9 && item.opacity > 0);
    const hidden = items.filter((item) => item.opacity <= 0);
    const late = [...fading, ...hidden];
    if (late.length) problems.push(`${late.length} text ${late.length === 1 ? "item is" : "items are"} not on screen yet near the end of the scene (${late.slice(0, 3).map((item) => quote(item.text)).join(", ")}). Start every entrance earlier so the whole scene is settled by 80 percent of its length.`);
  }
  const limit = { left: SAFE.x - TOLERANCE, right: SAFE.x + SAFE.w + TOLERANCE, top: SAFE.y - TOLERANCE, bottom: SAFE.y + SAFE.h + TOLERANCE };
  const outside = shown.filter((item) => item.x < limit.left || item.x + item.w > limit.right || item.y < limit.top || item.y + item.h > limit.bottom);
  for (const item of outside.slice(0, 4)) {
    const sides = [item.x < limit.left ? `${px(SAFE.x - item.x)} px past the left edge` : "", item.x + item.w > limit.right ? `${px(item.x + item.w - (SAFE.x + SAFE.w))} px past the right edge` : "", item.y < limit.top ? `${px(SAFE.y - item.y)} px above the top` : "", item.y + item.h > limit.bottom ? `${px(item.y + item.h - (SAFE.y + SAFE.h))} px below the bottom` : ""].filter(Boolean);
    problems.push(`The text ${quote(item.text)} (${where(item)}) is ${sides.join(" and ")} of the ${areaName} area. Move it inside, shorten it or make it smaller.${cinema ? " On a cinema stage x of Words and Label is where the text ALIGNS (its centre unless align is left or right), and y is the middle of its lines." : ""}`);
  }
  const small = shown.filter((item) => item.font < MIN_TEXT_PX);
  if (small.length) problems.push(`Text under ${MIN_TEXT_PX}px cannot be read on a phone: ${small.slice(0, 3).map((item) => `${quote(item.text)} is ${item.font}px`).join(", ")}. Make it at least 18px.`);
  // Text spilling out of the card it sits in.
  const byId = new Map(blocks.map((block) => [block.id, block]));
  for (const item of shown) {
    const block = item.block == null ? null : byId.get(item.block);
    if (!block || block.kind !== "panel") continue;
    const out = item.x < block.x - TOLERANCE || item.x + item.w > block.x + block.w + TOLERANCE || item.y < block.y - TOLERANCE || item.y + item.h > block.y + block.h + TOLERANCE;
    if (out) problems.push(`The text ${quote(item.text)} (${where(item)}) spills out of its card (${where(block)}). Make the card larger or the text shorter.`);
  }
  // Text on top of other text.
  const crowded = [];
  for (let i = 0; i < shown.length; i += 1) {
    for (let j = i + 1; j < shown.length; j += 1) {
      const a = shown[i];
      const b = shown[j];
      const o = overlap(a, b);
      if (o.w > 6 && o.h > 6 && o.w * o.h > 0.2 * Math.min(area(a), area(b))) crowded.push([a, b]);
    }
  }
  for (const [a, b] of crowded.slice(0, 3)) problems.push(`The text ${quote(a.text)} (${where(a)}) overlaps ${quote(b.text)} (${where(b)}). Give each its own space.`);
  // Cards and pictures on top of each other.
  for (let i = 0; i < shownBlocks.length; i += 1) {
    for (let j = i + 1; j < shownBlocks.length; j += 1) {
      const a = shownBlocks[i];
      const b = shownBlocks[j];
      if (a.kind === "prop" || b.kind === "prop") continue;
      const shared = hit(a, b);
      if (shared > 0.06 * Math.min(area(a), area(b))) problems.push(`A ${a.kind} (${where(a)}) overlaps a ${b.kind} (${where(b)}). Move one of them.`);
    }
  }
  // A prop must not sit on a headline, and must not be mostly off the picture (a little bleed at an edge is a good frame, a lighthouse cut in half is not).
  if (cinema) {
    for (const block of shownBlocks.filter((item) => item.kind === "prop")) {
      const outside = area(block) - hit(block, { x: 0, y: 0, w: STAGE.width, h: STAGE.height });
      if (outside > 0.65 * area(block)) problems.push(`A prop (${where(block)}) is mostly outside the picture. Move it inside, or make it smaller.`);
      for (const item of shown.filter((entry) => entry.font >= 72)) {
        if (hit(item, block) > 0.12 * area(item)) problems.push(`The headline ${quote(item.text)} (${where(item)}) is covered by a prop (${where(block)}). Move the prop or the headline so they do not overlap.`);
      }
    }
  }
  // Text on top of a picture it does not belong to (on a cinema stage a caption over a picture is allowed; text over a node or a gauge is not).
  for (const item of shown) {
    for (const block of shownBlocks) {
      if (item.block === block.id) continue;
      if (cinema ? block.kind === "picture" || block.kind === "panel" || block.kind === "prop" : block.kind !== "picture") continue;
      if (hit(item, block) > 0.3 * area(item)) problems.push(`The text ${quote(item.text)} (${where(item)}) sits on a ${block.kind} (${where(block)}). Put it beside the ${block.kind}.`);
    }
  }
  // Is the stage used, and does something lead the eye?
  const cell = 20;
  const boxes = [...shown, ...shownBlocks];
  let covered = 0;
  let cells = 0;
  for (let y = SAFE.y; y < SAFE.y + SAFE.h; y += cell) {
    for (let x = SAFE.x; x < SAFE.x + SAFE.w; x += cell) {
      cells += 1;
      if (boxes.some((box) => x + cell / 2 >= box.x && x + cell / 2 <= box.x + box.w && y + cell / 2 >= box.y && y + cell / 2 <= box.y + box.h)) covered += 1;
    }
  }
  const share = cells ? covered / cells : 0;
  // A cinema scene is drawn with lines, rings, dots and glows that are not measured as boxes, so how much of the stage the boxes cover says little; the spread and the hero checks below judge it.
  if (boxes.length > 0 && !cinema && share < 0.3) problems.push(`Most of the stage is empty: only ${Math.round(share * 100)} percent of the ${areaName} area holds anything. Make the main thing larger and spread the parts out.`);
  if (cinema && boxes.length > 1) {
    // A cinema scene has space around its parts on purpose, but they must be spread over the stage and not bunched in one corner.
    const left = Math.min(...boxes.map((box) => box.x));
    const right = Math.max(...boxes.map((box) => box.x + box.w));
    const top = Math.min(...boxes.map((box) => box.y));
    const bottom = Math.max(...boxes.map((box) => box.y + box.h));
    if (right - left < 0.22 * SAFE.w && bottom - top < 0.2 * SAFE.h) problems.push(`Everything is bunched together (x ${px(left)} to ${px(right)}, y ${px(top)} to ${px(bottom)}). Spread the parts across the stage, using the whole width and height.`);
  }
  const big = cinema
    ? shown.some((item) => item.font >= 72) || shownBlocks.some((block) => area(block) >= 0.1 * SAFE.w * SAFE.h) || shownBlocks.filter((block) => ["node", "gauge", "chart", "picture", "prop"].includes(block.kind)).length >= 3
    : shown.some((item) => item.font >= 96) || shownBlocks.some((block) => area(block) >= 0.22 * SAFE.w * SAFE.h);
  if (boxes.length > 0 && !big) problems.push(cinema ? "Nothing leads the eye. Give the scene one hero: a headline at 72px or more, a picture, a window or a gauge, or three or more nodes that tell one story." : "Nothing leads the eye. Give the scene one hero: a picture or card that fills at least a fifth of the stage, or a figure at 96px or more.");
  if (boxes.length === 0) problems.push("Nothing is visible near the end of the scene.");
  return problems;
}
