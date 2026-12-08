// Symbols-level analysis: definitions and name-matched references, from each language's
// tree-sitter "tags" query (the same queries editors use for "go to definition").
//
// What it promises, and what it does not:
//   * Definitions (functions, methods, classes, interfaces, types, modules) come from the
//     syntax tree and are exact, with line ranges.
//   * A link from a call or reference to a definition is matched by NAME ONLY. It is stored
//     with confidence "low", because two definitions can share a name and imports are not
//     resolved. A name with more than three candidates is skipped instead of guessed.
//   * No import links are produced at this level (the tags queries do not capture imports).
import { getGrammar } from "../parser.js";

const DEFINITION_KINDS = {
  function: "function",
  method: "method",
  class: "class",
  object: "class",
  interface: "interface",
  type: "type",
  enum: "type",
  module: "module",
  constant: "constant",
  macro: "other",
};
// Reference captures that mean "this code uses that name": calls, `new Foo()` and C# sends.
const USAGE_REFERENCES = new Set(["reference.call", "reference.class", "reference.send"]);
const MAX_CANDIDATES = 3;
const MAX_EDGES = 30000;

// Languages whose definitions can be called from each other share one name space.
const FAMILY = { javascript: "js", typescript: "js", tsx: "js", c: "c", cpp: "c" };
const familyOf = (grammar) => FAMILY[grammar] ?? grammar;

// Some queries (C and C++) capture only a function's signature. A call in the body must still be
// attributed to that function, so widen the range to the whole function definition.
function wholeDefinition(node) {
  if (node.type !== "function_declarator") return node;
  let current = node.parent;
  for (let depth = 0; current && depth < 4; depth += 1, current = current.parent) {
    if (current.type === "function_definition") return current;
  }
  return node;
}

function moduleNameOfPath(path) {
  return path.replace(/\.[^./]+$/, "").split("/").filter(Boolean).join(".");
}

/**
 * @param {{path: string, text: string, grammar: string}[]} files
 * @returns {Promise<{symbols: object[], edges: object[]}>}
 */
export async function analyzeWithTags(files) {
  const symbols = [];
  const perFile = [];

  // Pass 1: definitions and raw references --------------------------------------------------
  for (const file of files) {
    const { parser, query } = await getGrammar(file.grammar);
    if (!query) continue;
    const tree = parser.parse(file.text);
    if (!tree) continue;

    const moduleName = moduleNameOfPath(file.path);
    const moduleKey = `${file.path}::module`;
    const lineCount = file.text.split("\n").length;
    symbols.push({ key: moduleKey, filePath: file.path, parentKey: null, name: moduleName.split(".").pop() || moduleName, qualifiedName: moduleName, kind: "module", startLine: 1, endLine: Math.max(lineCount, 1) });

    const defs = [];
    const refs = [];
    const seen = new Set();
    for (const match of query.matches(tree.rootNode)) {
      const nameCapture = match.captures.find((capture) => capture.name === "name");
      if (!nameCapture) continue;
      const tag = match.captures.find((capture) => capture.name.startsWith("definition.") || capture.name.startsWith("reference."));
      if (!tag) continue;
      const name = nameCapture.node.text;
      if (!name || name.length > 512 || /\s/.test(name)) continue;
      if (tag.name.startsWith("definition.")) {
        const kind = DEFINITION_KINDS[tag.name.slice("definition.".length)];
        if (!kind) continue; // fields, properties and variables would only add noise
        const id = `${tag.node.startIndex}:${tag.node.endIndex}:${name}`;
        if (seen.has(id)) continue;
        seen.add(id);
        defs.push({ name, kind, node: wholeDefinition(tag.node) });
      } else if (USAGE_REFERENCES.has(tag.name)) {
        // Plain numbers only: parser nodes are invalid once the tree is freed below.
        refs.push({ name, startIndex: nameCapture.node.startIndex, endIndex: nameCapture.node.endIndex, line: nameCapture.node.startPosition.row + 1 });
      }
    }

    // Outer definitions first, so each definition finds its parent by containment.
    defs.sort((a, b) => a.node.startIndex - b.node.startIndex || b.node.endIndex - a.node.endIndex);
    const placed = [];
    const stack = [{ key: moduleKey, qualified: moduleName, end: Infinity, kind: "module" }];
    for (const def of defs) {
      while (stack.length > 1 && def.node.startIndex >= stack[stack.length - 1].end) stack.pop();
      const parent = stack[stack.length - 1];
      // A plain function defined inside a class or interface is a method.
      const parentKind = parent.kind;
      const kind = def.kind === "function" && (parentKind === "class" || parentKind === "interface") ? "method" : def.kind;
      const qualified = `${parent.qualified}.${def.name}`;
      const key = `${file.path}::${qualified}@${def.node.startPosition.row + 1}`;
      const symbol = {
        key,
        filePath: file.path,
        parentKey: parent.key,
        name: def.name,
        qualifiedName: qualified,
        kind,
        startLine: def.node.startPosition.row + 1,
        endLine: def.node.endPosition.row + 1,
      };
      symbols.push(symbol);
      placed.push({ ...symbol, startIndex: def.node.startIndex, endIndex: def.node.endIndex });
      stack.push({ key, qualified, end: def.node.endIndex, kind });
    }
    perFile.push({ file, moduleKey, defs: placed, refs });
    tree.delete();
  }

  // Pass 2: name-matched links ---------------------------------------------------------------
  const byName = new Map(); // `${family}|${name}` -> definitions that can be called
  for (const entry of perFile) {
    const family = familyOf(entry.file.grammar);
    for (const def of entry.defs) {
      if (!["function", "method", "class", "interface", "type"].includes(def.kind)) continue;
      const id = `${family}|${def.name}`;
      if (!byName.has(id)) byName.set(id, []);
      byName.get(id).push(def);
    }
  }

  const edges = new Map();
  for (const entry of perFile) {
    const family = familyOf(entry.file.grammar);
    for (const ref of entry.refs) {
      const candidates = byName.get(`${family}|${ref.name}`);
      if (!candidates) continue;
      // Prefer definitions in the same file; otherwise accept a few candidates elsewhere.
      const local = candidates.filter((def) => def.filePath === entry.file.path);
      const chosen = local.length ? local : candidates;
      if (chosen.length > MAX_CANDIDATES) continue;
      // The smallest definition around the reference is the one that uses it.
      let owner = null;
      for (const def of entry.defs) {
        if (def.startIndex <= ref.startIndex && ref.endIndex <= def.endIndex && (!owner || def.endIndex - def.startIndex < owner.endIndex - owner.startIndex)) owner = def;
      }
      const fromKey = owner ? owner.key : entry.moduleKey;
      for (const target of chosen) {
        // A definition's own name is not a call of itself.
        const id = `${fromKey}|${target.key}`;
        if (!edges.has(id) && edges.size < MAX_EDGES) edges.set(id, { fromKey, toKey: target.key, kind: "call", confidence: "low", line: ref.line });
      }
    }
  }
  return { symbols, edges: [...edges.values()] };
}
