// Where each grammar's WebAssembly parser and tags query come from inside node_modules.
// The loader (development and tests) and scripts/build.mjs (the Lambda package) both build
// the final query text with buildTagsQuery, so they cannot drift apart.
//
//   wasm   path of the parser inside node_modules
//   tags   stock tags queries, joined in order
//   drop   patterns removed from the joined text (a stock rule that does harm)
//   extra  query text appended (a rule the stock query lacks)
export const GRAMMAR_SOURCES = {
  python: { wasm: "tree-sitter-python/tree-sitter-python.wasm", tags: [] },
  javascript: { wasm: "tree-sitter-javascript/tree-sitter-javascript.wasm", tags: ["tree-sitter-javascript/queries/tags.scm"] },
  // The TypeScript query only adds TypeScript-only forms (interfaces, signatures, modules),
  // so the JavaScript query goes first for classes, functions and calls.
  typescript: {
    wasm: "tree-sitter-typescript/tree-sitter-typescript.wasm",
    tags: ["tree-sitter-javascript/queries/tags.scm", "tree-sitter-typescript/queries/tags.scm"],
  },
  tsx: {
    wasm: "tree-sitter-typescript/tree-sitter-tsx.wasm",
    tags: ["tree-sitter-javascript/queries/tags.scm", "tree-sitter-typescript/queries/tags.scm"],
  },
  java: { wasm: "tree-sitter-java/tree-sitter-java.wasm", tags: ["tree-sitter-java/queries/tags.scm"] },
  go: { wasm: "tree-sitter-go/tree-sitter-go.wasm", tags: ["tree-sitter-go/queries/tags.scm"] },
  rust: { wasm: "tree-sitter-rust/tree-sitter-rust.wasm", tags: ["tree-sitter-rust/queries/tags.scm"] },
  // The C and C++ queries define functions and types but capture no calls, so calls are added.
  c: {
    wasm: "tree-sitter-c/tree-sitter-c.wasm",
    tags: ["tree-sitter-c/queries/tags.scm"],
    extra: "(call_expression function: (identifier) @name) @reference.call",
  },
  cpp: {
    wasm: "tree-sitter-cpp/tree-sitter-cpp.wasm",
    tags: ["tree-sitter-cpp/queries/tags.scm"],
    extra: "(call_expression function: (identifier) @name) @reference.call\n(call_expression function: (field_expression field: (field_identifier) @name)) @reference.call",
  },
  csharp: {
    wasm: "tree-sitter-c-sharp/tree-sitter-c_sharp.wasm",
    tags: ["tree-sitter-c-sharp/queries/tags.scm"],
    extra: "(invocation_expression function: (identifier) @name) @reference.send",
  },
  ruby: {
    wasm: "tree-sitter-ruby/tree-sitter-ruby.wasm",
    tags: ["tree-sitter-ruby/queries/tags.scm"],
    // The stock query ends with a rule that tags EVERY identifier and constant as a call,
    // which would link a variable to any method with the same name. Only real calls stay.
    drop: [/\(\s*\[\(identifier\) \(constant\)\] @name @reference\.call[\s\S]*\)\s*$/],
  },
  php: {
    wasm: "tree-sitter-php/tree-sitter-php.wasm",
    tags: ["tree-sitter-php/queries/tags.scm"],
    extra: "(function_call_expression function: (name) @name) @reference.call",
  },
  scala: { wasm: "tree-sitter-scala/tree-sitter-scala.wasm", tags: ["tree-sitter-scala/queries/tags.scm"] },
};

/** @param {(modulePath: string) => string} read returns the text of a file inside node_modules */
export function buildTagsQuery(key, read) {
  const source = GRAMMAR_SOURCES[key];
  if (!source.tags.length) return null;
  let text = source.tags.map(read).join("\n");
  for (const pattern of source.drop ?? []) text = text.replace(pattern, "");
  return source.extra ? `${text}\n${source.extra}\n` : text;
}
