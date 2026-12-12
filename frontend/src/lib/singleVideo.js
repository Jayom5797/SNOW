// The tour played as ONE video: scenes are not shown to the viewer as chapters, the progress bar runs across
// the whole tour, and the clock shows the time of the whole tour. These are the rules for that, with no React.
//
// A scene's "heard" time is the time a viewer spends in it: its playing part (the trim, or the whole
// recording) minus the parts that are cut. A scene with no recording plays for its own length, and when it
// has none it stays for a short default, because a single video has no Next button to wait for.
import { cutWithin } from "./pauses.js";

export const DEFAULT_CARD_MS = 3000;

/** The part of the scene's recording that plays, in recording time. Unknown length gives a window with end = null. */
function windowOf(scene) {
  const raw = scene.recordingMs ?? null;
  const start = scene.trim?.start_ms ?? 0;
  const end = scene.trim?.end_ms ?? raw;
  return { start, end };
}

/** How long the scene takes to watch, in milliseconds. */
export function heardLength(scene, knownMs = null) {
  if (scene.media?.status === "none" || (scene.recordingMs == null && scene.durationMs != null)) return scene.durationMs ?? DEFAULT_CARD_MS;
  const { start, end } = windowOf(scene);
  const stop = end ?? knownMs;
  if (stop == null) return 0;
  const cuts = scene.cuts ?? [];
  return Math.max(stop - start - cutWithin(cuts, start, stop), 0);
}

/** Where each scene starts in the whole video, and the total. `knownMs` can give a recording's real length by scene key. */
export function layoutScenes(scenes, known = {}) {
  let at = 0;
  const lengths = scenes.map((scene) => heardLength(scene, known[scene.key] ?? null));
  const offsets = lengths.map((length) => {
    const here = at;
    at += length;
    return here;
  });
  return { lengths, offsets, total: at };
}

/** Which scene a time in the whole video falls in, and how far into it. */
export function sceneAtTime(layout, ms) {
  const { lengths, offsets, total } = layout;
  if (lengths.length === 0) return { index: 0, heard: 0 };
  const time = Math.min(Math.max(ms, 0), total);
  for (let i = 0; i < lengths.length; i += 1) if (time < offsets[i] + lengths[i]) return { index: i, heard: time - offsets[i] };
  return { index: lengths.length - 1, heard: lengths[lengths.length - 1] };
}

/** The recording time that is `heard` ms into the scene, once the trim start and the cuts are taken into account. */
export function mediaTimeAt(scene, heard) {
  const start = scene.trim?.start_ms ?? 0;
  let at = start + Math.max(heard, 0);
  for (const cut of [...(scene.cuts ?? [])].sort((a, b) => a.start_ms - b.start_ms)) {
    if (cut.end_ms <= start) continue;
    if (at >= Math.max(cut.start_ms, start)) at += cut.end_ms - Math.max(cut.start_ms, start);
    else break;
  }
  return at;
}
