import type { CodeToken } from "./types";

// A small, dependency-free colouring of code, used when a step has no `tokens` of its own. It works the same in the Player (the
// browser) and in the render (Node), needs no network and no grammar files, and is good enough for the words that matter:
// comments, strings, numbers, keywords and the names of things being defined or called.
// The render prepares richer tokens with Code Hike's lighter (prepare-node.ts); the colours below follow the same theme (github-dark).
export const CODE_COLORS = {
  text: "#e6edf3",
  keyword: "#ff7b72",
  string: "#a5d6ff",
  comment: "#8b949e",
  number: "#79c0ff",
  name: "#d2a8ff",
  type: "#ffa657",
} as const;

const KEYWORDS = new Set(
  (
    "def class return import from as if elif else for while try except finally with raise yield lambda pass break continue in is not and or None True False async await global nonlocal " +
    "function const let var new this typeof instanceof export default extends implements interface type enum public private protected static void null undefined true false switch case throw catch do of " +
    "fn pub mut impl struct trait use mod match loop where self Self crate " +
    "func package go defer chan select range map nil " +
    "int long float double bool boolean string char byte"
  ).split(" "),
);

const COMMENT_START: Record<string, string> = { python: "#", ruby: "#", shellscript: "#", yaml: "#", toml: "#", sql: "--" };

/** Colour one line. `inBlockComment` carries /* ... *\/ comments from one line to the next. */
function tokenizeLine(line: string, language: string, state: { block: boolean }): CodeToken[] {
  const out: CodeToken[] = [];
  const push = (content: string, color: string = CODE_COLORS.text, italic = false) => {
    if (!content) return;
    const last = out[out.length - 1];
    if (last && last.color === color && !!last.italic === italic) last.content += content;
    else out.push({ content, color, ...(italic ? { italic } : {}) });
  };
  const lineComment = COMMENT_START[language] ?? "//";
  let i = 0;
  while (i < line.length) {
    if (state.block) {
      const end = line.indexOf("*/", i);
      if (end === -1) {
        push(line.slice(i), CODE_COLORS.comment, true);
        return out;
      }
      push(line.slice(i, end + 2), CODE_COLORS.comment, true);
      i = end + 2;
      state.block = false;
      continue;
    }
    const rest = line.slice(i);
    if (rest.startsWith(lineComment)) {
      push(rest, CODE_COLORS.comment, true);
      return out;
    }
    if (lineComment === "//" && rest.startsWith("/*")) {
      state.block = true;
      push("/*", CODE_COLORS.comment, true);
      i += 2;
      continue;
    }
    const quote = rest[0];
    if (quote === '"' || quote === "'" || quote === "`") {
      let j = 1;
      while (j < rest.length && rest[j] !== quote) j += rest[j] === "\\" ? 2 : 1;
      push(rest.slice(0, Math.min(j + 1, rest.length)), CODE_COLORS.string);
      i += Math.min(j + 1, rest.length);
      continue;
    }
    const number = /^\d[\d_.]*(?:e[+-]?\d+)?/i.exec(rest);
    if (number && !/[A-Za-z_]/.test(line[i - 1] ?? "")) {
      push(number[0], CODE_COLORS.number);
      i += number[0].length;
      continue;
    }
    const word = /^[A-Za-z_$][\w$]*/.exec(rest);
    if (word) {
      const text = word[0];
      const after = rest.slice(text.length);
      const before = line.slice(0, i).trimEnd();
      if (KEYWORDS.has(text)) push(text, CODE_COLORS.keyword);
      else if (/(?:def|function|class|fn|func)$/.test(before)) push(text, CODE_COLORS.name);
      else if (after.startsWith("(")) push(text, CODE_COLORS.name);
      else if (/^[A-Z][A-Za-z0-9]*$/.test(text)) push(text, CODE_COLORS.type);
      else push(text);
      i += text.length;
      continue;
    }
    push(rest[0]);
    i += 1;
  }
  return out;
}

/** Colour every line of `text`. One list of tokens per line, in order. */
export function tokenizeLines(text: string, language: string): CodeToken[][] {
  const state = { block: false };
  return text.split("\n").map((line) => tokenizeLine(line, language, state));
}
