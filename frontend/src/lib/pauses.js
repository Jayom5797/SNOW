// Finds the parts of a narration that can be skipped: long silences and filler words ("um", "uh").
// It works on the words and times Amazon Transcribe gave us ({ w, s, e } in milliseconds) and
// returns a list of cuts. Nothing is deleted: a cut is a stretch the player skips, so the
// recording is untouched and the cuts can be removed again.

export const FILLERS = ["um", "umm", "uh", "uhh", "uhm", "er", "erm", "ah", "hmm", "mm", "mmm"];
export const MIN_CUT_MS = 150;
export const DEFAULTS = { minPauseMs: 700, keepPauseMs: 250, fillers: true };

const clean = (word) => String(word ?? "").toLowerCase().replace(/[^a-z]/g, "");

/** Joins cuts that touch or overlap, drops ones that are too short, keeps time order. */
export function mergeCuts(cuts, gapMs = 60) {
  const sorted = [...cuts].filter((cut) => cut.end_ms > cut.start_ms).sort((a, b) => a.start_ms - b.start_ms);
  const merged = [];
  for (const cut of sorted) {
    const last = merged[merged.length - 1];
    if (last && cut.start_ms <= last.end_ms + gapMs) last.end_ms = Math.max(last.end_ms, cut.end_ms);
    else merged.push({ start_ms: cut.start_ms, end_ms: cut.end_ms });
  }
  return merged.filter((cut) => cut.end_ms - cut.start_ms >= MIN_CUT_MS);
}

/**
 * @param {{w: string, s: number, e: number}[]} words
 * @param {{ startMs: number, endMs: number }} window the part of the recording that plays
 * @returns {{ cuts: {start_ms: number, end_ms: number}[], pauses: number, fillers: number, savedMs: number }}
 */
export function findCuts(words, window, options = {}) {
  const { minPauseMs, keepPauseMs, fillers } = { ...DEFAULTS, ...options };
  const inside = (words ?? []).filter((word) => word.e > window.startMs && word.s < window.endMs).sort((a, b) => a.s - b.s);
  if (inside.length === 0) return { cuts: [], pauses: 0, fillers: 0, savedMs: 0 };
  const half = keepPauseMs / 2;
  const raw = [];
  let pauses = 0;
  let fillerCount = 0;
  // Silence before the first word and after the last one, then between words.
  const lead = inside[0].s - window.startMs;
  if (lead > minPauseMs) {
    raw.push({ start_ms: window.startMs, end_ms: Math.round(inside[0].s - half) });
    pauses += 1;
  }
  for (let i = 1; i < inside.length; i += 1) {
    const gap = inside[i].s - inside[i - 1].e;
    if (gap > minPauseMs) {
      raw.push({ start_ms: Math.round(inside[i - 1].e + half), end_ms: Math.round(inside[i].s - half) });
      pauses += 1;
    }
  }
  const tail = window.endMs - inside[inside.length - 1].e;
  if (tail > minPauseMs) {
    raw.push({ start_ms: Math.round(inside[inside.length - 1].e + half), end_ms: window.endMs });
    pauses += 1;
  }
  if (fillers) {
    for (const word of inside) {
      if (FILLERS.includes(clean(word.w))) {
        raw.push({ start_ms: Math.max(word.s, window.startMs), end_ms: Math.min(word.e, window.endMs) });
        fillerCount += 1;
      }
    }
  }
  // A filler next to a pause leaves the half beat that was kept; that is joined into one cut.
  const cuts = mergeCuts(raw, half + 5).map((cut) => ({ start_ms: Math.max(cut.start_ms, window.startMs), end_ms: Math.min(cut.end_ms, window.endMs) }));
  const savedMs = cuts.reduce((sum, cut) => sum + (cut.end_ms - cut.start_ms), 0);
  return { cuts, pauses, fillers: fillerCount, savedMs };
}

/** How much of the recording before `ms` is cut, so the played time can exclude it. */
export function cutBefore(cuts, ms) {
  let total = 0;
  for (const cut of cuts ?? []) {
    if (cut.start_ms >= ms) break;
    total += Math.min(cut.end_ms, ms) - cut.start_ms;
  }
  return total;
}

/** The cut that contains `ms`, or null. */
export function cutAt(cuts, ms) {
  return (cuts ?? []).find((cut) => ms >= cut.start_ms && ms < cut.end_ms) ?? null;
}

/** Total cut inside [startMs, endMs). */
export function cutWithin(cuts, startMs, endMs) {
  return (cuts ?? []).reduce((sum, cut) => sum + Math.max(0, Math.min(cut.end_ms, endMs) - Math.max(cut.start_ms, startMs)), 0);
}
