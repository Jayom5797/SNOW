// When the narrator says what, so a designed scene can bring things in as they are named.
//
// Input: the words of a scene's narration ({ w, s, e } in milliseconds of the RECORDING, as Amazon Transcribe and Amazon Polly give them) and
// how the scene plays that recording (a trim, and cuts that are skipped). Output: a few phrases with the time, in seconds of what the
// viewer hears, at which each phrase starts. Pure, no dependencies: the worker uses it for the scene writer's brief, tests check it.

const SENTENCE_END = /[.!?]["')\]]*$/;

/** How much of the recording before `ms` is cut. Cuts are ordered and do not overlap. */
function cutBefore(cuts, ms) {
  let total = 0;
  for (const cut of cuts) {
    if (cut.start_ms >= ms) break;
    total += Math.min(cut.end_ms, ms) - cut.start_ms;
  }
  return total;
}
const insideCut = (cuts, ms) => cuts.some((cut) => ms >= cut.start_ms && ms < cut.end_ms);

/**
 * How many milliseconds of a scene the viewer hears: the recording (or the part of it that is trimmed) minus the cuts.
 * Returns null when the scene has no recording or the recording's length is not known.
 */
export function heardMs(scene) {
  const length = scene?.recording?.duration_ms;
  if (!Number.isFinite(length)) return null;
  const start = scene.trim?.start_ms ?? 0;
  const end = Math.min(scene.trim?.end_ms ?? length, length);
  const cut = (scene.cuts ?? []).reduce((sum, item) => sum + Math.max(0, Math.min(item.end_ms, end) - Math.max(item.start_ms, start)), 0);
  return Math.max(0, end - start - cut);
}

/**
 * Phrases of the narration with the time each one starts.
 * @param {{w: string, s: number, e: number}[]} words
 * @param {{trim?: {start_ms: number, end_ms: number}, cuts?: {start_ms: number, end_ms: number}[]}} [scene]
 * @param {{maxCues?: number, gapMs?: number, maxWords?: number}} [options]
 * @returns {{at: number, text: string}[]}  `at` in seconds with one decimal
 */
export function cuesFromWords(words, scene = {}, { maxCues = 8, gapMs = 450, maxWords = 8 } = {}) {
  const start = scene.trim?.start_ms ?? 0;
  const end = scene.trim?.end_ms ?? Infinity;
  const cuts = [...(scene.cuts ?? [])].sort((a, b) => a.start_ms - b.start_ms);
  const heard = (Array.isArray(words) ? words : [])
    .filter((word) => word && typeof word.w === "string" && word.w.trim() && Number.isFinite(word.s) && Number.isFinite(word.e))
    .filter((word) => word.s >= start && word.s < end && !insideCut(cuts, word.s))
    .sort((a, b) => a.s - b.s);
  if (heard.length === 0) return [];
  const group = (limit) => {
    const phrases = [];
    let current = [];
    heard.forEach((word, i) => {
      const previous = heard[i - 1];
      if (current.length && (current.length >= limit || word.s - previous.e > gapMs || SENTENCE_END.test(previous.w))) {
        phrases.push(current);
        current = [];
      }
      current.push(word);
    });
    if (current.length) phrases.push(current);
    return phrases;
  };
  // Longer phrases until the list is short enough to be useful in a brief.
  let limit = maxWords;
  let phrases = group(limit);
  while (phrases.length > maxCues && limit < 60) {
    limit += 4;
    phrases = group(limit);
  }
  if (phrases.length > maxCues) phrases = phrases.slice(0, maxCues);
  return phrases.map((phrase) => ({
    at: Math.round((phrase[0].s - start - cutBefore(cuts, phrase[0].s)) / 100) / 10,
    text: phrase.map((word) => word.w).join(" ").replace(/\s+/g, " ").trim().slice(0, 120),
  }));
}

/** The cues as lines for a prompt. Empty when there are none. */
export function cuesBrief(cues) {
  if (!cues?.length) return "";
  return [
    "Narration timing. The narrator says these things at these times (seconds from the start of the scene):",
    ...cues.map((cue) => `- ${cue.at.toFixed(1)} s: "${cue.text}"`),
    "Bring each part in just BEFORE the narrator names it (0.2 to 0.4 s earlier, as its `at`), in this order, so the eye is already there when the word arrives. Use these lines only for TIMING: they are not facts, and no word of them goes on screen unless it is also in the facts above.",
  ].join("\n");
}
