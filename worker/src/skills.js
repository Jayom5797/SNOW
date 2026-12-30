// The direction skills: short written briefs ("raise service tiles on parallel axes, carry one token across the dependency") that tell the scene
// writer how a kind of scene should be shot and how it should move. Two packs ship with the worker:
//   snow-skills  styles.json + skills/<id>/SKILL.md   (138 profiles: looks, text treatments, backdrops, caption modes)
//   snow-styles  catalog.json + skills/<id>/SKILL.md  (266 directions: motion-graphic and explainer treatments)
// The director picks ids from the index; the scene writer is given the text of the ones picked. Only an id that is in the index is ever read,
// and the text is cleaned first: a skill's own colours, fonts and "how to answer" sections are dropped because the video's style decides
// colours and type and our system prompt decides the answer.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const ID = /^snow-[a-z0-9-]{1,60}$/;
const MAX_CHARS = 1800;

/** Where the two packs are: next to the Lambda code in the cloud, in worker/skills when built, or in resources/ on a developer's machine. */
export function skillRoots(env = process.env) {
  const candidates = [
    env.SKILLS_DIR && { skills: join(env.SKILLS_DIR, "snow-skills"), styles: join(env.SKILLS_DIR, "snow-styles") },
    { skills: join(env.LAMBDA_TASK_ROOT ?? "/var/task", "skills", "snow-skills"), styles: join(env.LAMBDA_TASK_ROOT ?? "/var/task", "skills", "snow-styles") },
    { skills: join(here, "..", "skills", "snow-skills"), styles: join(here, "..", "skills", "snow-styles") },
    { skills: join(here, "..", "..", "resources", "SNOW-Skills", "SNOW"), styles: join(here, "..", "..", "resources", "Snow-Styles", "Snow") },
  ].filter(Boolean);
  for (const roots of candidates) if (existsSync(roots.skills) || existsSync(roots.styles)) return roots;
  return null;
}

const readJson = (path) => {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
};

let cached = null;
/** Every skill the director may choose from: { id, title, family, direction, layouts, pack, file }. Empty when no pack is installed. */
export function skillIndex(roots = skillRoots()) {
  if (cached && cached.roots === roots) return cached.list;
  const list = [];
  if (roots) {
    const a = existsSync(roots.skills) ? readJson(join(roots.skills, "styles.json")) : null;
    for (const [id, row] of Object.entries(a ?? {})) if (ID.test(id)) list.push({ id, title: String(row.title ?? id), family: String(row.family ?? ""), direction: String(row.direction ?? ""), layouts: [], pack: "skills", file: join(roots.skills, "skills", id, "SKILL.md") });
    const b = existsSync(roots.styles) ? readJson(join(roots.styles, "catalog.json")) : null;
    for (const row of Array.isArray(b) ? b : []) if (ID.test(row?.id ?? "")) list.push({ id: row.id, title: String(row.title ?? row.id), family: String(row.family ?? ""), direction: String(row.direction ?? ""), layouts: Array.isArray(row.layouts) ? row.layouts : [], pack: "styles", file: join(roots.styles, "skills", row.id, "SKILL.md") });
  }
  cached = { roots, list };
  return list;
}

/** The index as lines for the director's prompt: id, title, family and the one-line direction, cut short. */
export function skillMenu(list = skillIndex(), { limit = 420 } = {}) {
  return list.slice(0, limit).map((skill) => `${skill.id} | ${skill.title} | ${skill.family} | ${skill.direction.replace(/\s+/g, " ").slice(0, 130)}`).join("\n");
}

// Sentences that talk about colours, type, or how the answer must be shaped are the host's business, not a skill's.
const OWN_BUSINESS = /#[0-9a-f]{3,8}\b|\b(?:Inter Tight|Roboto Mono|Fraunces|Orbitron|Bricolage|Cinzel)\b|\bfonts?\b|\btypefaces?\b|\bpalette\b|\bkit\b|video\/src|API\.md|\bTSX\b|fenced|\bJSON\b|tour settings|\bdraft\b|\bschema\b|approved implementation|scene-writer mode/i;
const DROP_SECTIONS = /apply in snow|output and review|tour defaults/i;

/** The useful part of a SKILL.md: its direction, without frontmatter, colours, fonts, and instructions about the answer format. */
export function cleanSkill(markdown) {
  const text = String(markdown ?? "").replace(/^---[\s\S]*?\n---\s*\n/, "").replace(/```[\s\S]*?```/g, "").replace(/~~~[\s\S]*?~~~/g, "");
  const kept = [];
  let skipping = false;
  for (const line of text.split(/\r?\n/)) {
    const heading = /^#{1,3}\s+(.*)$/.exec(line);
    if (heading) {
      skipping = DROP_SECTIONS.test(heading[1]);
      if (!skipping && line.startsWith("##")) kept.push(heading[1].trim() + ":");
      continue;
    }
    if (skipping || !line.trim() || /^\|[-\s|]+\|$/.test(line)) continue;
    const sentences = line.replace(/\*\*/g, "").split(/(?<=[.!?])\s+/).filter((sentence) => !OWN_BUSINESS.test(sentence));
    if (sentences.length) kept.push(sentences.join(" ").trim());
  }
  const out = kept.join("\n");
  return out.length > MAX_CHARS ? `${out.slice(0, MAX_CHARS).replace(/\s+\S*$/, "")}...` : out;
}

// What a skill really says is two or three sentences: how things are drawn and the one move that makes the scene. Around them sits text every
// skill shares (how to time a beat, how to answer, what to do when evidence is missing). The scene writer is told the first and none of the second.
const KEEP_BLOCK = /art direction|signature action|composition|material|motion|camera|light/i;
const GUARD_SENTENCE = /separate approved implementation|native pass|use the requested visual treatment only|use this action once on the relevant|if the subject or required evidence is absent|never generate a measurement|keep source text and captions|treat sound as|post-production|keep narration clear|preserve the existing/i;

/** The craft of a skill: its art direction, signature action and composition, in the skill's own words, without the shared boilerplate. */
export function craftOf(markdown) {
  const text = String(markdown ?? "").replace(/^---[\s\S]*?\n---\s*\n/, "").replace(/```[\s\S]*?```/g, "").replace(/~~~[\s\S]*?~~~/g, "");
  const parts = [];
  let label = "";
  let keep = false;
  for (const raw of text.split(/\r?\n/)) {
    const heading = /^#{2,3}\s+(.*)$/.exec(raw);
    const bold = /^\*\*([^*]+)\*\*\s*$/.exec(raw.trim());
    if (heading || bold) {
      label = (heading ? heading[1] : bold[1]).trim();
      keep = KEEP_BLOCK.test(label) && !/reduced motion|missing capability|output|review|apply|implement|decide|deliver|direct the beat|direct one beat/i.test(label);
      continue;
    }
    if (!keep || !raw.trim() || /^\|/.test(raw) || /^\d+\.\s/.test(raw.trim())) continue;
    const sentences = raw.replace(/\*\*/g, "").split(/(?<=[.!?])\s+/).filter((sentence) => !OWN_BUSINESS.test(sentence) && !GUARD_SENTENCE.test(sentence));
    if (sentences.length) parts.push(`${/art direction/i.test(label) ? "" : `${label}: `}${sentences.join(" ").trim()}`);
  }
  const out = parts.join("\n");
  return out.length > 900 ? `${out.slice(0, 900).replace(/\s+\S*$/, "")}...` : out;
}

/** The cleaned direction of one skill, or "" when the id is not in the index (an id the model invented, or one that tries to climb out of the folder). */
export function skillText(id, list = skillIndex()) {
  if (!ID.test(String(id))) return "";
  const skill = list.find((item) => item.id === id);
  if (!skill) return "";
  try {
    return cleanSkill(readFileSync(skill.file, "utf8"));
  } catch {
    return "";
  }
}

/** The text for a scene's chosen skills, at most `max` of them, each headed by its title. Unknown ids are skipped. */
export function skillsBrief(ids, { list = skillIndex(), max = 3, scope = "motion" } = {}) {
  const parts = [];
  for (const id of [...new Set(ids ?? [])].slice(0, max)) {
    const skill = list.find((item) => item.id === id);
    const text = skill ? (scope === "scene" ? craftOfFile(skill) : skillText(id, list)) : "";
    if (text) parts.push(scope === "scene" ? `${parts.length === 0 ? "The film's visual language" : "Also for this scene"}: "${skill.title}" (${skill.family}).\n${skill.direction && !text.includes(skill.direction.replace(/\s+/g, " ").trim().slice(0, 40)) ? `In one line: ${skill.direction.replace(/\s+/g, " ").trim()}\n` : ""}${text}` : `Direction "${skill.title}":\n${text}`);
  }
  const rule = scope === "scene" ? "Visual language to follow. It decides what the scene is made of (which props, which backdrop, which material), how it moves, and where the camera is. It is not a mood: carry it out with the Prop, Backdrop, Material, Draw and camera pieces. The film's own colours and type come from useColors() and useFonts(); do not invent a palette." : "Visual direction to follow (composition and motion only: the style's own colours and type are drawn for you):";
  return parts.length ? `${rule}\n\n${parts.join("\n\n")}` : "";
}

function craftOfFile(skill) {
  try {
    return craftOf(readFileSync(skill.file, "utf8"));
  } catch {
    return "";
  }
}
