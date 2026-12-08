// Language registry. Every kept file gets exactly one support level:
//   deep    functions, classes, methods and imports are extracted and linked (Python)
//   symbols definitions from a tree-sitter tags query, with name-matched links marked low
//           confidence
//   file    shown and referenced by file and line range only
//
// Rule from the spec: a language is listed at "deep" or "symbols" only when an automated
// test against a sample in that language passes. SYMBOLS_ENABLED is that list, and
// test/symbols.test.js fails if a language is enabled without a passing fixture.
export const DEEP_LANGUAGES = new Set(["python"]);
export const SYMBOLS_ENABLED = new Set(["javascript", "typescript", "java", "go", "rust", "c", "cpp", "csharp", "ruby", "php", "scala"]);

// extension -> [language, grammar]. The grammar is the parser file; TypeScript has two.
const BY_EXTENSION = {
  ".py": ["python", "python"], ".pyi": ["python", "python"],
  ".js": ["javascript", "javascript"], ".mjs": ["javascript", "javascript"], ".cjs": ["javascript", "javascript"], ".jsx": ["javascript", "javascript"],
  ".ts": ["typescript", "typescript"], ".tsx": ["typescript", "tsx"],
  ".java": ["java", "java"], ".go": ["go", "go"], ".rs": ["rust", "rust"],
  ".c": ["c", "c"], ".h": ["c", "c"],
  ".cc": ["cpp", "cpp"], ".cpp": ["cpp", "cpp"], ".cxx": ["cpp", "cpp"], ".hpp": ["cpp", "cpp"], ".hh": ["cpp", "cpp"], ".hxx": ["cpp", "cpp"],
  ".cs": ["csharp", "csharp"], ".rb": ["ruby", "ruby"], ".php": ["php", "php"], ".scala": ["scala", "scala"], ".sc": ["scala", "scala"],
  // Known names, shown but not analyzed.
  ".swift": ["swift", null], ".kt": ["kotlin", null], ".sh": ["shell", null], ".bash": ["shell", null],
  ".sql": ["sql", null], ".html": ["html", null], ".css": ["css", null], ".scss": ["css", null],
  ".json": ["json", null], ".yml": ["yaml", null], ".yaml": ["yaml", null], ".toml": ["toml", null],
  ".md": ["markdown", null], ".txt": ["text", null], ".xml": ["xml", null], ".ini": ["ini", null], ".cfg": ["ini", null],
  ".drawio": ["xml", null], ".csv": ["csv", null],
};

const BY_NAME = { Dockerfile: "dockerfile", Makefile: "makefile", ".gitignore": "text", ".dockerignore": "text", ".env.example": "text" };

/** @returns {{language: string | null, supportLevel: "deep" | "symbols" | "file", grammar: string | null}} */
export function classify(path) {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 ? name.slice(dot).toLowerCase() : "";
  const [language, grammar] = BY_NAME[name] ? [BY_NAME[name], null] : (BY_EXTENSION[extension] ?? [null, null]);
  if (language && DEEP_LANGUAGES.has(language)) return { language, supportLevel: "deep", grammar };
  if (language && grammar && SYMBOLS_ENABLED.has(language)) return { language, supportLevel: "symbols", grammar };
  return { language, supportLevel: "file", grammar: null };
}
