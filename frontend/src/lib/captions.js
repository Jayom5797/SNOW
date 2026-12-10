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
