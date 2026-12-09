// Turns Amazon Transcribe's items into what CodeTrail stores: every word with its time, and
// readable segments (about a sentence each) that the creator can correct.
//
// An item is { Content, StartTime?, EndTime? } with times in seconds. Punctuation items have no
// times: they are attached to the word before them, and a sentence-ending mark closes a segment.

const SENTENCE_END = /[.!?]$/;
const MAX_WORDS_PER_SEGMENT = 28;
const LONG_PAUSE_MS = 1800;

/**
 * @param {{Content?: string, StartTime?: number, EndTime?: number}[]} items
 * @returns {{words: {w: string, s: number, e: number}[], segments: {start_ms: number, end_ms: number, text: string}[], text: string}}
 */
export function buildTranscript(items) {
  const words = [];
  const closesAfter = new Set();
  for (const item of items ?? []) {
    const content = String(item?.Content ?? "").trim();
    if (!content) continue;
    const timed = Number.isFinite(item.StartTime) && Number.isFinite(item.EndTime);
    if (timed) {
      words.push({ w: content, s: Math.round(item.StartTime * 1000), e: Math.max(Math.round(item.EndTime * 1000), Math.round(item.StartTime * 1000)) });
    } else if (words.length > 0) {
      words[words.length - 1].w += content;
      if (SENTENCE_END.test(content)) closesAfter.add(words.length - 1);
    }
  }
  const segments = [];
  let current = [];
  const close = () => {
    if (!current.length) return;
    segments.push({ start_ms: current[0].s, end_ms: current[current.length - 1].e, text: current.map((word) => word.w).join(" ") });
    current = [];
  };
  words.forEach((word, index) => {
    const previous = current[current.length - 1];
    if (previous && word.s - previous.e > LONG_PAUSE_MS) close();
    current.push(word);
    if (closesAfter.has(index) || SENTENCE_END.test(word.w) || current.length >= MAX_WORDS_PER_SEGMENT) close();
  });
  close();
  return { words, segments, text: segments.map((segment) => segment.text).join(" ") };
}
