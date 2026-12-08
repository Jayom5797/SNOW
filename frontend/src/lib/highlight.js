// Syntax coloring for the code view. highlight.js is loaded only when a code view opens,
// and only the languages CodeTrail lists, so it stays out of the first page load.
//
// highlight.js returns one block of HTML with spans that can cross line breaks (a block
// comment, a template string). The code view draws one row per line, so splitHighlighted
// closes every open span at the end of a line and reopens it on the next.
// The markup is safe to insert: highlight.js escapes the code's own characters, and the only
// tags in its output are the <span class="hljs-..."> it adds.

// Language names used by the worker (support level registry) -> highlight.js language names.
const ALIASES = { shell: "bash", csharp: "csharp", html: "xml", toml: "ini", csv: null, text: null };

const LOADERS = {
  python: () => import("highlight.js/lib/languages/python"),
  javascript: () => import("highlight.js/lib/languages/javascript"),
  typescript: () => import("highlight.js/lib/languages/typescript"),
  java: () => import("highlight.js/lib/languages/java"),
  go: () => import("highlight.js/lib/languages/go"),
  rust: () => import("highlight.js/lib/languages/rust"),
  c: () => import("highlight.js/lib/languages/c"),
  cpp: () => import("highlight.js/lib/languages/cpp"),
  csharp: () => import("highlight.js/lib/languages/csharp"),
  ruby: () => import("highlight.js/lib/languages/ruby"),
  php: () => import("highlight.js/lib/languages/php"),
  scala: () => import("highlight.js/lib/languages/scala"),
  swift: () => import("highlight.js/lib/languages/swift"),
  kotlin: () => import("highlight.js/lib/languages/kotlin"),
  bash: () => import("highlight.js/lib/languages/bash"),
  sql: () => import("highlight.js/lib/languages/sql"),
  xml: () => import("highlight.js/lib/languages/xml"),
  css: () => import("highlight.js/lib/languages/css"),
  json: () => import("highlight.js/lib/languages/json"),
  yaml: () => import("highlight.js/lib/languages/yaml"),
  markdown: () => import("highlight.js/lib/languages/markdown"),
  ini: () => import("highlight.js/lib/languages/ini"),
  dockerfile: () => import("highlight.js/lib/languages/dockerfile"),
  makefile: () => import("highlight.js/lib/languages/makefile"),
};

const MAX_HIGHLIGHT_CHARS = 200_000;
let corePromise;
const registered = new Set();

export function highlightName(language) {
  if (!language) return null;
  const name = language in ALIASES ? ALIASES[language] : language;
  return name && LOADERS[name] ? name : null;
}

async function core() {
  corePromise ??= import("highlight.js/lib/core").then((module) => module.default);
  return corePromise;
}

/** Splits highlight.js HTML into one balanced HTML string per line. */
export function splitHighlighted(html) {
  const lines = [];
  const open = []; // opening tags currently in effect, in order
  let current = "";
  const pattern = /<span[^>]*>|<\/span>|\n|[^<\n]+|</g;
  for (const token of html.match(pattern) ?? []) {
    if (token === "\n") {
      lines.push(current + "</span>".repeat(open.length));
      current = open.join("");
    } else if (token === "</span>") {
      open.pop();
      current += token;
    } else if (token.startsWith("<span")) {
      open.push(token);
      current += token;
    } else {
      current += token;
    }
  }
  lines.push(current + "</span>".repeat(open.length));
  return lines;
}

/** @returns {Promise<string[] | null>} one HTML string per line, or null when there is nothing to color */
export async function highlightLines(text, language) {
  const name = highlightName(language);
  if (!name || text.length > MAX_HIGHLIGHT_CHARS) return null;
  const hljs = await core();
  if (!registered.has(name)) {
    hljs.registerLanguage(name, (await LOADERS[name]()).default);
    registered.add(name);
  }
  const { value } = hljs.highlight(text, { language: name, ignoreIllegals: true });
  return splitHighlighted(value);
}
