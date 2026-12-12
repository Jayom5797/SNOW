// Pure rules for the tour timeline: where each scene sits on it, trimming and splitting a
// scene, snapping and reordering. No React, so the rules are tested on their own.
//
// A scene's recording keeps its own clock (recording time). A trim only chooses which part of
// it plays; highlights, transcript lines and pointer events keep their recording times. A scene
// without a recording takes a placeholder width so it can still be seen and moved.
import { TOUR_LIMITS, nextKey } from "../../../shared/tour-schema.js";
import { cutWithin } from "./pauses.js";

export const PLACEHOLDER_MS = 3000;
export const MIN_MS = TOUR_LIMITS.minTrimMs;

/** The part of the scene's recording that plays: { start, end, length, raw, recorded }. */
export function playWindow(scene) {
  const raw = scene?.recording?.duration_ms ?? 0;
  if (!scene?.recording) {
    // A silent scene (a card, or a diagram with only layers) may have a length of its own.
    const length = scene?.duration_ms ?? PLACEHOLDER_MS;
    return { start: 0, end: length, length, raw: 0, recorded: false, timed: scene?.duration_ms !== undefined };
  }
  const start = Math.min(scene.trim?.start_ms ?? 0, raw);
  const end = Math.min(scene.trim?.end_ms ?? raw, raw || Infinity);
  return { start, end, length: Math.max(end - start, 0), raw, recorded: true, timed: true };
}

/**
 * How long the scene plays: its playing part less the parts that are cut. The timeline draws this length, so
 * a cut closes up: the parts that are kept sit next to each other and nothing is drawn for what is skipped.
 */
export function playedLength(scene) {
  const w = playWindow(scene);
  return w.recorded ? Math.max(w.length - cutWithin(scene.cuts ?? [], w.start, w.end), 0) : w.length;
}

/** How much of the scene has played by `rawMs` (recording time): the time since the start of its playing part, without the cuts. */
export function playedOffset(scene, rawMs) {
  const w = playWindow(scene);
  if (!w.recorded) return 0;
  const at = Math.min(Math.max(rawMs, w.start), w.end);
  return at - w.start - cutWithin(scene.cuts ?? [], w.start, at);
}

/** Each scene's place on the timeline: [{ key, index, at, length, window }] and the total length. `length` is the played length. */
export function layoutClips(scenes) {
  let at = 0;
  const clips = scenes.map((scene, index) => {
    const window = playWindow(scene);
    const clip = { key: scene.key, index, at, length: playedLength(scene), window };
    at += clip.length;
    return clip;
  });
  return { clips, total: at };
}

/** Which clip a timeline time falls in, and how far into its playing part. */
export function clipAt(layout, ms) {
  const { clips, total } = layout;
  if (clips.length === 0) return null;
  const time = Math.min(Math.max(ms, 0), total);
  for (const clip of clips) if (time < clip.at + clip.length) return { clip, offset: time - clip.at };
  const last = clips[clips.length - 1];
  return { clip: last, offset: last.length };
}

/** Moves `ms` onto the nearest point within `threshold`, or returns it unchanged. */
export function snapTo(ms, points, threshold) {
  let best = ms;
  let distance = threshold + 1;
  for (const point of points) {
    const d = Math.abs(point - ms);
    if (d <= threshold && d < distance) {
      best = point;
      distance = d;
    }
  }
  return best;
}

/** Pixels per second that make `total` fit in `width`, within sensible bounds. */
export function fitScale(total, width) {
  if (!total || width <= 0) return 40;
  return Math.min(Math.max((width / total) * 1000, 4), 120);
}

function withTrim(scene, start, end) {
  const { trim: _old, ...rest } = scene;
  const raw = scene.recording?.duration_ms ?? 0;
  if (start <= 0 && (end >= raw || raw === 0)) return rest;
  return { ...rest, trim: { start_ms: Math.round(start), end_ms: Math.round(end) } };
}

/** Moves the start of the playing part. It stays at least MIN_MS before the end. */
export function trimStart(scene, ms) {
  const w = playWindow(scene);
  if (!w.recorded) return scene;
  const start = Math.min(Math.max(Math.round(ms), 0), w.end - MIN_MS);
  return withTrim(scene, Math.max(start, 0), w.end);
}

/** Moves the end of the playing part. It stays at least MIN_MS after the start. */
export function trimEnd(scene, ms) {
  const w = playWindow(scene);
  if (!w.recorded) return scene;
  const end = Math.max(Math.min(Math.round(ms), w.raw), w.start + MIN_MS);
  return withTrim(scene, w.start, end);
}

export function resetTrim(scene) {
  const { trim: _old, ...rest } = scene;
  return rest;
}

/**
 * Splits a scene in two at `rawMs` (recording time). The second scene shares the recording, the
 * diagram and the face layout; each keeps its own part. Highlights go to the part they fall in,
 * and the highlight in force at the cut is repeated at the start of the second part.
 * @returns {{ok: true, scenes: object[], newKey: string} | {ok: false, message: string}}
 */
export function splitScene(scenes, key, rawMs) {
  const index = scenes.findIndex((scene) => scene.key === key);
  const scene = scenes[index];
  if (!scene?.recording) return { ok: false, message: "Only a recorded scene can be split." };
  if (scenes.length >= TOUR_LIMITS.maxScenes) return { ok: false, message: `A tour can have up to ${TOUR_LIMITS.maxScenes} scenes.` };
  const w = playWindow(scene);
  const at = Math.round(rawMs);
  if (at - w.start < MIN_MS || w.end - at < MIN_MS) return { ok: false, message: `Move the playhead at least ${MIN_MS / 1000} seconds from both ends of the scene to split it.` };
  const highlights = scene.highlights ?? [];
  const before = highlights.filter((item) => item.at_ms < at);
  const after = highlights.filter((item) => item.at_ms >= at);
  const inForce = before[before.length - 1];
  const carried = inForce && !after.some((item) => item.at_ms === at) ? [{ ...inForce, at_ms: at }, ...after] : after;
  // A cut that spans the split point is cut in two, and pieces that become too short are dropped.
  const longEnough = (cut) => cut.end_ms - cut.start_ms >= TOUR_LIMITS.minCutMs;
  const cuts = scene.cuts ?? [];
  const cutsBefore = cuts.filter((cut) => cut.start_ms < at).map((cut) => ({ start_ms: cut.start_ms, end_ms: Math.min(cut.end_ms, at) })).filter(longEnough);
  const cutsAfter = cuts.filter((cut) => cut.end_ms > at).map((cut) => ({ start_ms: Math.max(cut.start_ms, at), end_ms: cut.end_ms })).filter(longEnough);
  const withCuts = (value, list) => {
    const { cuts: _old, ...rest } = value;
    return list.length > 0 ? { ...rest, cuts: list } : rest;
  };
  const newKey = nextKey("scene", scenes.map((item) => item.key));
  const first = withTrim(withCuts({ ...scene, highlights: before }, cutsBefore), w.start, at);
  const second = withTrim(withCuts({ ...scene, key: newKey, title: `${scene.title} (part 2)`.slice(0, TOUR_LIMITS.titleLength), notes: "", highlights: carried }, cutsAfter), at, w.end);
  const next = [...scenes];
  next.splice(index, 1, first, second);
  return { ok: true, scenes: next, newKey };
}

/**
 * Turns the skipped parts of a scene into real cuts: the scene becomes one scene for each part that is kept, in order.
 * Every new scene shares the recording, the diagram and the face layout, plays only its own part (a trim), and has no
 * skipped parts left. Highlights go to the part they fall in, and the highlight in force at the start of a part is
 * repeated at its start. Kept parts shorter than the shortest trim are dropped.
 * @returns {{ok: true, scenes: object[], keys: string[]} | {ok: false, message: string}}
 */
export function splitAtCuts(scenes, key) {
  const index = scenes.findIndex((scene) => scene.key === key);
  const scene = scenes[index];
  if (!scene?.recording) return { ok: false, message: "Only a recorded scene can be split." };
  const cuts = [...(scene.cuts ?? [])].sort((a, b) => a.start_ms - b.start_ms);
  if (cuts.length === 0) return { ok: false, message: "This scene has no skipped parts to split at." };
  const w = playWindow(scene);
  const kept = [];
  let from = w.start;
  for (const cut of cuts) {
    const start = Math.max(cut.start_ms, w.start);
    const end = Math.min(cut.end_ms, w.end);
    if (end <= start) continue;
    if (start - from >= MIN_MS) kept.push([from, start]);
    from = Math.max(from, end);
  }
  if (w.end - from >= MIN_MS) kept.push([from, w.end]);
  if (kept.length === 0) return { ok: false, message: "Everything in this scene is skipped." };
  if (scenes.length - 1 + kept.length > TOUR_LIMITS.maxScenes) return { ok: false, message: `That would make ${scenes.length - 1 + kept.length} scenes. A tour can have up to ${TOUR_LIMITS.maxScenes}.` };
  const highlights = scene.highlights ?? [];
  const used = scenes.map((item) => item.key);
  const made = kept.map(([start, end], at) => {
    const inside = highlights.filter((item) => item.at_ms >= start && item.at_ms < end);
    const inForce = highlights.filter((item) => item.at_ms < start).pop();
    const carried = inForce && !inside.some((item) => item.at_ms === start) ? [{ ...inForce, at_ms: start }, ...inside] : inside;
    const { cuts: _cuts, trim: _trim, ...rest } = scene;
    const own = at === 0 ? { ...rest } : { ...rest, key: nextKey("scene", used), title: `${scene.title} (part ${at + 1})`.slice(0, TOUR_LIMITS.titleLength), notes: "" };
    used.push(own.key);
    return withTrim({ ...own, highlights: carried }, start, end);
  });
  const next = [...scenes];
  next.splice(index, 1, ...made);
  return { ok: true, scenes: next, keys: made.map((item) => item.key) };
}

/** Moves the scene at `from` so it ends up at `to` (clamped). */
export function moveClip(scenes, from, to) {
  if (from < 0 || from >= scenes.length) return scenes;
  const target = Math.min(Math.max(to, 0), scenes.length - 1);
  if (target === from) return scenes;
  const next = [...scenes];
  const [moved] = next.splice(from, 1);
  next.splice(target, 0, moved);
  return next;
}

/** The index a dragged clip should drop at, given where its middle is on the timeline. */
export function dropIndex(layout, draggedKey, middleMs) {
  const others = layout.clips.filter((clip) => clip.key !== draggedKey);
  let index = 0;
  for (const clip of others) if (middleMs > clip.at + clip.length / 2) index += 1;
  return index;
}

/** Marks to snap to: the timeline's start, every clip edge, and (inside a clip) its highlights. */
export function snapPoints(layout, scenes) {
  const points = [0];
  layout.clips.forEach((clip) => {
    points.push(clip.at, clip.at + clip.length);
    for (const highlight of scenes[clip.index]?.highlights ?? []) {
      if (highlight.at_ms >= clip.window.start && highlight.at_ms <= clip.window.end) points.push(clip.at + playedOffset(scenes[clip.index], highlight.at_ms));
    }
  });
  return points;
}