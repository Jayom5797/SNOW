// Mending an outline the helper wrote before it is checked.
//
// A model that is sent back "the stats scene needs hints" or "there are 11 scenes" often sends the same thing again, and a run that fails the same
// check eight times in a row gives the creator nothing. The mechanical mistakes (too many scenes, too many pictures, a hint left out, a picture
// that was never looked at) have one right fix each, so they are fixed here and said out loud, and only the mistakes that need a decision
// (what a scene is about) go back to the model.
import { LAYOUTS, OUTLINE_LIMITS, STORYBOARD_LIMITS } from "./storyboard.js";

const FIGURE_LAYOUTS = ["result", "steps", "stats"];

/**
 * @param {object} input  the outline as the helper wrote it
 * @param {object} [context]
 * @param {number|null} [context.maxSeconds]  the length the creator asked for
 * @param {Set<string>|string[]|null} [context.images]  the paths of the repository's pictures (null: not known)
 * @param {Set<string>|string[]|null} [context.looked]   the pictures the helper has looked at
 * @param {string|null} [context.readme]  the path of the README, the default place for figures
 * @returns {{outline: object, notes: string[]}}
 */
export function repairOutline(input, { maxSeconds = null, images = null, looked = null, readme = null } = {}) {
  const L = STORYBOARD_LIMITS;
  const notes = [];
  const known = images ? new Set(images) : null;
  const seen = looked ? new Set(looked) : null;
  let scenes = (Array.isArray(input?.scenes) ? input.scenes : []).filter((scene) => scene && typeof scene === "object").map((scene) => ({ ...scene, ...(scene.hints ? { hints: [...scene.hints] } : {}) }));
  // A scene with a layout that does not exist is a statement.
  for (const scene of scenes) if (!LAYOUTS.includes(scene.layout)) scene.layout = "statement";
  // Too many scenes: the extra ones leave from the middle, statements first.
  while (scenes.length > OUTLINE_LIMITS.maxScenes) {
    const middle = scenes.map((scene, index) => ({ scene, index })).filter(({ index }) => index > 0 && index < scenes.length - 1);
    const pick = [...middle].reverse().find(({ scene }) => scene.layout === "statement") ?? middle[middle.length - 1];
    scenes.splice(pick.index, 1);
    notes.push(`left out a scene to keep the outline to ${OUTLINE_LIMITS.maxScenes} scenes`);
  }
  // A title opens the video and an end card closes it; they are nowhere else.
  scenes.forEach((scene, index) => {
    if (index === 0 && scenes.length > 1 && scene.layout !== "title") {
      scene.layout = "title";
      notes.push("made scene 1 the title");
    } else if (index === scenes.length - 1 && scenes.length > 1 && scene.layout !== "end") {
      scene.layout = "end";
      notes.push(`made scene ${index + 1} the end card`);
    } else if (index > 0 && index < scenes.length - 1 && (scene.layout === "title" || scene.layout === "end")) scene.layout = "statement";
  });
  // Pictures: only ones that exist, that were looked at, each once, and at most the limit.
  const used = new Set();
  let withPicture = 0;
  scenes.forEach((scene, index) => {
    const path = scene.picture?.path;
    if (path === undefined) return;
    const why = known && !known.has(path) ? "is not a picture of this repository" : seen && !seen.has(path) ? "was not looked at" : used.has(path) ? "was already used" : withPicture >= L.maxPictures ? "was one picture too many" : null;
    if (why) {
      delete scene.picture;
      notes.push(`took the picture off scene ${index + 1} (it ${why})`);
    } else {
      used.add(path);
      withPicture += 1;
    }
  });
  // A scene that needs something it does not have becomes a statement: a picture scene without a picture, and figure or code scenes with nowhere to read.
  scenes.forEach((scene, index) => {
    if (scene.layout === "picture" && !scene.picture) {
      scene.layout = "statement";
      notes.push(`made scene ${index + 1} a statement (it has no picture)`);
    }
    const hints = Array.isArray(scene.hints) ? scene.hints.filter((hint) => typeof hint === "string" && hint) : [];
    if (hints.length > OUTLINE_LIMITS.hints) scene.hints = hints.slice(0, OUTLINE_LIMITS.hints);
    if (FIGURE_LAYOUTS.includes(scene.layout) && hints.length === 0) {
      if (readme) {
        scene.hints = [readme];
        notes.push(`told scene ${index + 1} to read ${readme}`);
      } else {
        scene.layout = "statement";
        notes.push(`made scene ${index + 1} a statement (nowhere to read its figures)`);
      }
    }
    if (scene.layout === "code" && hints.length === 0) {
      scene.layout = "statement";
      notes.push(`made scene ${index + 1} a statement (no file for its code)`);
    }
  });
  // At most so many diagram, code and figure scenes, and so many pictures; the later ones become statements.
  const counts = { diagram: 0, code: 0, block: 0 };
  scenes.forEach((scene, index) => {
    const kind = scene.layout === "diagram" ? "diagram" : scene.layout === "code" ? "code" : FIGURE_LAYOUTS.includes(scene.layout) ? "block" : null;
    if (!kind) return;
    counts[kind] += 1;
    const limit = kind === "diagram" ? L.maxDiagrams : kind === "code" ? L.maxCodeScenes : L.maxBlocks;
    if (counts[kind] > limit) {
      scene.layout = "statement";
      notes.push(`made scene ${index + 1} a statement (at most ${limit} ${kind} scenes)`);
    }
  });
  // Lengths: whole seconds inside the limits, and the total inside what was asked.
  for (const scene of scenes) {
    const seconds = Math.round(Number(scene.seconds));
    scene.seconds = Number.isFinite(seconds) ? Math.min(Math.max(seconds, L.minSeconds), L.maxSeconds) : 5;
  }
  const limit = Math.min(L.maxTotalSeconds, maxSeconds ?? L.maxTotalSeconds);
  let total = scenes.reduce((sum, scene) => sum + scene.seconds, 0);
  if (total > limit) {
    const factor = limit / total;
    for (const scene of scenes) scene.seconds = Math.max(L.minSeconds, Math.floor(scene.seconds * factor));
    total = scenes.reduce((sum, scene) => sum + scene.seconds, 0);
    // Still over (many scenes at the minimum): trim the longest, one second at a time.
    while (total > limit) {
      const longest = scenes.reduce((best, scene) => (scene.seconds > best.seconds ? scene : best), scenes[0]);
      if (longest.seconds <= L.minSeconds) break;
      longest.seconds -= 1;
      total -= 1;
    }
    notes.push(`shortened the scenes to fit ${limit} seconds`);
  }
  // A purpose that is too long is cut at a word; too short it is left for the checks to send back (only the helper knows what the scene is for).
  for (const scene of scenes) {
    const purpose = String(scene.purpose ?? "").replace(/\s+/g, " ").trim();
    if (purpose.length > OUTLINE_LIMITS.purpose) {
      const cut = purpose.slice(0, OUTLINE_LIMITS.purpose);
      scene.purpose = (cut.lastIndexOf(". ") > 80 ? cut.slice(0, cut.lastIndexOf(". ") + 1) : cut.replace(/\s+\S*$/, "")).trim();
    }
  }
  return { outline: { ...input, scenes }, notes: [...new Set(notes)] };
}
