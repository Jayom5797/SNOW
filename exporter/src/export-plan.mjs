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
/**
 * Narration polish for the finished soundtrack: a gentle high-pass to remove rumble, a mild compressor to even out loud
 * and quiet words, then loudness set to about -16 LUFS so every export plays at a similar level. It is the same idea as
 * the "Even out my voice" switch in the recorder, done once on the mixed track. Loudness is set in two passes: the
 * first measures the track, the second applies exactly the gain that measurement says (a one-pass setting is
 * unreliable on short or mostly quiet tracks).
 */
export const POLISH_BASE = "highpass=f=90,acompressor=threshold=0.125:ratio=3:attack=10:release=250:makeup=1.5";
export const LOUDNESS_TARGET = "I=-16:TP=-1.5:LRA=11";
export const polishMeasureFilter = () => `${POLISH_BASE},loudnorm=${LOUDNESS_TARGET}:print_format=json`;

/** The numbers loudnorm printed after its measuring pass, or null if there are none to use (for example a silent track). */
export function parseLoudnorm(stderr) {
  const block = String(stderr ?? "").match(/\{[^{}]*"target_offset"[^{}]*\}/);
  if (!block) return null;
  try {
    const data = JSON.parse(block[0]);
    const numbers = ["input_i", "input_tp", "input_lra", "input_thresh", "target_offset"].map((key) => Number(data[key]));
    return numbers.every(Number.isFinite) ? { i: numbers[0], tp: numbers[1], lra: numbers[2], thresh: numbers[3], offset: numbers[4] } : null;
  } catch {
    return null;
  }
}

/** The second pass: the same chain, told what the first pass measured, so the gain is exact. */
export const polishApplyFilter = (m) => `${POLISH_BASE},loudnorm=${LOUDNESS_TARGET}:measured_I=${m.i}:measured_TP=${m.tp}:measured_LRA=${m.lra}:measured_thresh=${m.thresh}:offset=${m.offset}:linear=true`;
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

// Between scenes ---------------------------------------------------------------------------------------------------
/** Transitions the video export can put between two scenes. The value is the name of ffmpeg's xfade effect; "cut" adds nothing. */
export const TRANSITIONS = { cut: null, fade: "fade", dissolve: "dissolve", slide: "slideleft", wipe: "wipeleft", zoom: "zoomin" };

/** How long a transition lasts in whole frames, and so in milliseconds, at this frame rate. At least one frame. */
export function transitionLength(ms, fps) {
  const frames = Math.max(1, Math.round((ms * fps) / 1000));
  return { frames, ms: Math.round((frames * 1000) / fps) };
}

/** Each scene's narration starts later by one transition for every scene before it. `part.scene` counts the scenes drawn before it. */
export const shiftForTransitions = (parts, transitionMs) => parts.map((part) => ({ ...part, startMs: part.startMs + part.scene * transitionMs }));

// Music --------------------------------------------------------------------------------------------------------------
/**
 * The final soundtrack: music under the narration, quieter whenever someone is speaking (the narration is also the
 * side-chain that pushes the music down), fading in at the start and out at the end. Input 0 is the narration track
 * (or silence), input 1 is the music, which the caller loops so it is always long enough.
 * `volume` is the music's level while nobody speaks, from 0.05 to 1. Without narration the music plays alone, louder.
 */
export function musicFilter({ hasNarration, durationMs, volume = 0.3 }) {
  const seconds = Math.max(durationMs / 1000, 0.5);
  const fadeIn = Math.min(1.5, seconds / 4).toFixed(2);
  const fadeOut = Math.min(2.5, seconds / 3).toFixed(2);
  const music = (level) => `[1:a]atrim=duration=${seconds.toFixed(3)},asetpts=PTS-STARTPTS,volume=${level},afade=t=in:st=0:d=${fadeIn},afade=t=out:st=${(seconds - Number(fadeOut)).toFixed(3)}:d=${fadeOut}`;
  if (!hasNarration) return `${music(Math.min(1, volume * 2).toFixed(3))}[aout]`;
  return [
    `[0:a]apad=whole_dur=${seconds.toFixed(3)},atrim=duration=${seconds.toFixed(3)},asplit=2[n1][n2]`,
    `${music(volume.toFixed(3))}[m]`,
    "[m][n1]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=600[ducked]",
    "[n2][ducked]amix=inputs=2:normalize=0:duration=first[aout]",
  ].join(";\n");
}