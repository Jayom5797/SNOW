// Pure rules the tour player and the highlight editor share: which highlight is on at a given
// moment, which transcript line is being spoken, and small helpers for the highlight list.

/**
 * The highlight in force at `ms`: the last one that starts at or before it, or null before the
 * first. Highlights are kept in time order by the schema.
 * @param {{at_ms: number, nodes: string[], edges: string[]}[]} highlights
 */
export function activeHighlight(highlights, ms) {
  let found = null;
  for (const highlight of highlights ?? []) {
    if (highlight.at_ms <= ms) found = highlight;
    else break;
  }
  return found;
}

/** The index of the transcript line being spoken at `ms`, or -1 before the first line. */
export function activeSegmentIndex(segments, ms) {
  let found = -1;
  (segments ?? []).forEach((segment, index) => {
    if (segment.start_ms <= ms) found = index;
  });
  return found;
}

/** Places a highlight in time order. A second highlight at the same moment replaces the first. */
export function addHighlight(highlights, highlight) {
  const rest = (highlights ?? []).filter((item) => item.at_ms !== highlight.at_ms);
  return [...rest, highlight].sort((a, b) => a.at_ms - b.at_ms);
}

/** Replaces the highlight at `index`, then restores time order. */
export function updateHighlight(highlights, index, change) {
  const next = highlights.map((item, i) => (i === index ? { ...item, ...change } : item));
  return [...next].sort((a, b) => a.at_ms - b.at_ms);
}

export function removeHighlight(highlights, index) {
  return highlights.filter((_, i) => i !== index);
}

/** Turns "1:05" or "65" into milliseconds, or null when it isn't a time. */
export function parseClock(text) {
  const match = /^\s*(?:(\d{1,2}):)?(\d{1,3})(?:\.(\d{1,3}))?\s*$/.exec(String(text));
  if (!match) return null;
  const minutes = match[1] === undefined ? 0 : Number(match[1]);
  const seconds = Number(match[2]);
  if (match[1] !== undefined && seconds > 59) return null;
  const fraction = match[3] ? Number(match[3].padEnd(3, "0")) : 0;
  return (minutes * 60 + seconds) * 1000 + fraction;
}

/** The scene to go to from `index`, or the same index when there is nowhere to go. */
export function neighbour(index, count, direction) {
  const target = index + direction;
  return target < 0 || target >= count ? index : target;
}

export const SPEEDS = [0.75, 1, 1.25, 1.5, 2];
