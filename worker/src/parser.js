// Loads tree-sitter grammars (WebAssembly) on demand, once per worker process.
// In the Lambda package, scripts/build.mjs puts web-tree-sitter.wasm in CT_WASM_DIR and each
// grammar in CT_WASM_DIR/grammars. In tests and local runs they are read from node_modules.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { Language, Parser, Query } from "web-tree-sitter";
import { GRAMMAR_SOURCES, buildTagsQuery } from "./grammar-sources.js";

let runtime;
const grammars = new Map();

function initRuntime() {
  runtime ??= Parser.init(process.env.CT_WASM_DIR ? { locateFile: (name) => join(process.env.CT_WASM_DIR, name) } : {});
  return runtime;
}

/** @returns {Promise<{parser: Parser, language: Language, query: Query | null}>} */
export function getGrammar(key) {
  if (!GRAMMAR_SOURCES[key]) throw new Error(`Unknown grammar: ${key}`);
  if (!grammars.has(key)) {
    grammars.set(
      key,
      (async () => {
        await initRuntime();
        const dir = process.env.CT_WASM_DIR;
        const require = createRequire(import.meta.url);
        const wasmFile = dir ? join(dir, "grammars", `${key}.wasm`) : require.resolve(GRAMMAR_SOURCES[key].wasm);
        const language = await Language.load(wasmFile);
        const parser = new Parser();
        parser.setLanguage(language);
        const text = dir
          ? (GRAMMAR_SOURCES[key].tags.length ? readFileSync(join(dir, "grammars", `${key}.scm`), "utf8") : null)
          : buildTagsQuery(key, (source) => readFileSync(require.resolve(source), "utf8"));
        const query = text ? new Query(language, text) : null;        return { parser, language, query };
      })(),
    );
  }
  return grammars.get(key);
}

export async function getPythonParser() {
  return (await getGrammar("python")).parser;
}
