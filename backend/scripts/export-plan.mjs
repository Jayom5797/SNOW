// The arithmetic behind the video export tool, kept apart from the browser and ffmpeg so it can be tested.
//
// A scene plays one part of its recording: from the trim start to the trim end, jumping over the cuts.
// "Played time" is the time a viewer sits through (cuts removed). "Raw time" is a position in the recording.

/** The stretches of the recording that play, in order: [[startMs, endMs], ...]. */
export function playSegments({ trim = null, cuts = null, durationMs }) {
  const start = Math.max(trim?.start_ms ?? 0, 0);
  const end = Math.min(trim?.end_ms ?? durationMs, durationMs);
  if (!(end > start)) return [];
  const segments = [];
  let at = start;
  for (const cut of [...(cuts ?? [])].sort((a, b) => a.start_ms - b.start_ms)) {
    if (cut.end_ms <= at) continue;
    if (cut.start_ms >= end) break;
    if (cut.start_ms > at) segments.push([at, Math.min(cut.start_ms, end)]);
    at = Math.max(at, cut.end_ms);
    if (at >= end) break;
  }
  if (at < end) segments.push([at, end]);
  return segments;
}

export const segmentsLength = (segments) => segments.reduce((sum, [from, to]) => sum + (to - from), 0);

/** Where in the recording a played time falls. Past the end it stays on the last moment. */
export function rawTimeAt(segments, playedMs) {
  let left = Math.max(playedMs, 0);
  for (const [from, to] of segments) {
    if (left < to - from) return from + left;
    left -= to - from;
  }
  const last = segments[segments.length - 1];
  return last ? last[1] : 0;
}

/** How many frames a scene of `lengthMs` needs at `fps`. Always at least one, so a scene is never skipped. */
export const frameCount = (lengthMs, fps) => Math.max(Math.ceil((lengthMs * fps) / 1000), 1);

/**
 * The ffmpeg filter that lays every scene's narration on one track.
 * `parts` is [{ input, startMs, segments }]: `input` is the ffmpeg input number of the scene's audio, `startMs` where the
 * scene begins in the finished video, and `segments` the stretches of that recording that play.
 * Returns null when there is no narration at all.
 */
export function audioFilter(parts) {
  const chains = [];
  const labels = [];
  for (const part of parts) {
    let offset = part.startMs;
    for (const [from, to] of part.segments) {
      const label = `a${labels.length}`;
      const delay = Math.round(offset);
      chains.push(`[${part.input}:a]atrim=start=${(from / 1000).toFixed(3)}:end=${(to / 1000).toFixed(3)},asetpts=PTS-STARTPTS,adelay=${delay}|${delay}[${label}]`);
      labels.push(label);
      offset += to - from;
    }
  }
  if (labels.length === 0) return null;
  const mix = labels.length === 1 ? `[${labels[0]}]anull[aout]` : `${labels.map((label) => `[${label}]`).join("")}amix=inputs=${labels.length}:normalize=0:duration=longest[aout]`;
  return [...chains, mix].join(";\n");
}
