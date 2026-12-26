// Where a code scene should look. A model that is asked to show "a key function" often starts at its signature and fills the 24 lines of
// the focus with the docstring, so the viewer reads prose and never reaches the logic. This moves the focus past a docstring (or a block
// comment) that opens the range, keeping the same number of lines, when enough code is left after it to be worth showing.

const OPENERS = /^\s*(?:[rRuUbBfF]{0,2}("""|''')|\/\*\*?)/;
const MIN_CODE = 4;
const LOOK_AT_FIRST = 6;

/**
 * @param {string[]} lines the whole file, one entry per line (line 1 is index 0)
 * @param {number} from first line of the focus (1-based)
 * @param {number} to last line of the focus (1-based, inclusive)
 * @returns {{from: number, to: number}} the focus unchanged, or the same size starting at the first line after the docstring
 */
export function focusAfterDocstring(lines, from, to) {
  const same = { from, to };
  if (!Array.isArray(lines) || !Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from) return same;
  const size = to - from;
  const scanEnd = Math.min(lines.length, to + size);
  for (let line = from; line <= Math.min(from + LOOK_AT_FIRST - 1, to); line += 1) {
    const text = lines[line - 1] ?? "";
    const opener = OPENERS.exec(text);
    if (!opener) continue;
    // Where the docstring or comment closes: on the same line (a one line docstring) or on a later one.
    const closer = opener[1] ?? "*/";
    const after = text.slice(text.indexOf(opener[0]) + opener[0].length);
    let end = after.includes(closer) ? line : -1;
    for (let next = line + 1; end < 0 && next <= scanEnd; next += 1) if ((lines[next - 1] ?? "").includes(closer)) end = next;
    if (end < 0) return same;
    // The first line of real code after it, skipping blank lines.
    let start = end + 1;
    while (start <= lines.length && (lines[start - 1] ?? "").trim() === "") start += 1;
    const newTo = Math.min(lines.length, start + size);
    return newTo - start + 1 >= MIN_CODE ? { from: start, to: newTo } : same;
  }
  return same;
}
