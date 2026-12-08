// Loads the tree-sitter WebAssembly parser for Python once per worker process.
// Under Lambda, the build script copies both .wasm files next to the bundle and sets
// CT_WASM_DIR. In tests and local runs they are found inside node_modules.
import { createRequire } from "node:module";
import { join } from "node:path";
import { Language, Parser } from "web-tree-sitter";

let pythonParser;

export function getPythonParser() {
  pythonParser ??= (async () => {
    const dir = process.env.CT_WASM_DIR;
    await Parser.init(dir ? { locateFile: (name) => join(dir, name) } : {});
    const languageFile = dir
      ? join(dir, "tree-sitter-python.wasm")
      : createRequire(import.meta.url).resolve("tree-sitter-python/tree-sitter-python.wasm");
    const parser = new Parser();
    parser.setLanguage(await Language.load(languageFile));
    return parser;
  })();
  return pythonParser;
}
