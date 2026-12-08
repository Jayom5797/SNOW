// Language registry. Every kept file gets exactly one support level:
//   deep    functions, classes, methods and imports are extracted and linked
//   symbols definitions from a tree-sitter tags query (not enabled yet)
//   file    shown and referenced by file and line range only
//
// Rule from the spec: a language is listed at "deep" or "symbols" only when an
// automated test against a sample repository in that language passes. Python is the
// only language that has one. Every other language is "file" until its fixture test
// exists, even where this table already knows its name for display.
const DEEP = new Set(["python"]);

const BY_EXTENSION = {
  ".py": "python", ".pyi": "python",
  ".js": "javascript", ".mjs": "javascript", ".cjs": "javascript", ".jsx": "javascript",
  ".ts": "typescript", ".tsx": "typescript",
  ".java": "java", ".go": "go", ".rs": "rust",
  ".c": "c", ".h": "c", ".cpp": "cpp", ".cc": "cpp", ".hpp": "cpp",
  ".cs": "csharp", ".rb": "ruby", ".php": "php", ".scala": "scala",
  ".swift": "swift", ".kt": "kotlin", ".sh": "shell", ".bash": "shell",
  ".sql": "sql", ".html": "html", ".css": "css", ".scss": "css",
  ".json": "json", ".yml": "yaml", ".yaml": "yaml", ".toml": "toml",
  ".md": "markdown", ".txt": "text", ".xml": "xml", ".ini": "ini", ".cfg": "ini",
  ".drawio": "xml", ".csv": "csv",
};

const BY_NAME = { Dockerfile: "dockerfile", Makefile: "makefile", ".gitignore": "text", ".dockerignore": "text", ".env.example": "text" };

export function classify(path) {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 ? name.slice(dot).toLowerCase() : "";
  const language = BY_NAME[name] ?? BY_EXTENSION[extension] ?? null;
  return { language, supportLevel: language && DEEP.has(language) ? "deep" : "file" };
}
