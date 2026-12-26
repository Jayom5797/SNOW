// Word-by-word captions. A transcript line has its start and end and its (possibly corrected)
// text, but corrected text has no word times of its own. So each word gets a share of the line's
// time in proportion to its length. For a line nobody corrected that is close to the spoken
// timing, and it is never off by more than the length of one line.

/** [{ text, start, end }] for one transcript line. */
export function wordsOfSegment(segment) {
  const tokens = String(segment?.text ?? "").split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  const start = segment.start_ms;
  const span = Math.max((segment.end_ms ?? start) - start, 0);
  const weights = tokens.map((token) => token.length + 1);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let at = start;
  return tokens.map((text, index) => {
    const end = index === tokens.length - 1 ? start + span : Math.round(at + (span * weights[index]) / total);
    const word = { text, start: Math.round(at), end };
    at = end;
    return word;
  });
}

/** The index of the word being spoken at `ms`, or -1 before the first word. */
export function activeWordIndex(words, ms) {
  let found = -1;
  words.forEach((word, index) => {
    if (word.start <= ms) found = index;
  });
  return found;
}

/**
 * A long spoken line cannot be drawn whole: forty words fill a quarter of the picture and cover the scene. This cuts the line into
 * short phrases (at a comma, a full stop or a colon once there are five words, and never more than `max` words) and returns the phrase
 * that holds the word being spoken, with the index of its first word so the caller can still tell which words are already said.
 * @param {{text: string}[]} words the words of one line
 * @param {number} current index of the word being spoken, or -1 before the first
 * @returns {{words: object[], offset: number}}
 */
export function captionWindow(words, current, max = 9) {
  const phrases = [];
  let start = 0;
  words.forEach((word, index) => {
    const length = index - start + 1;
    const closes = /[.!?;:,]["')\]]?$/.test(word.text) && length >= 5;
    if (closes || length >= max || index === words.length - 1) {
      phrases.push([start, index + 1]);
      start = index + 1;
    }
  });
  const at = Math.max(current, 0);
  const [from, to] = phrases.find(([a, b]) => at >= a && at < b) ?? phrases[phrases.length - 1] ?? [0, 0];
  return { words: words.slice(from, to), offset: from };
}
