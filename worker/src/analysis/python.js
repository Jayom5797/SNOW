// Deep analysis for Python: definitions, imports resolved to files in the snapshot,
// and call links. Nothing is guessed. A link is stored only when the code itself proves
// it: a name defined in the same file, a name imported from a file in the snapshot,
// self.method inside a class, or module.function through an import. Anything else
// (obj.method on an unknown object, dynamic calls, names from outside the snapshot)
// is left out, and every stored link has confidence "high".
import { getPythonParser } from "../parser.js";

const SCOPE_NODES = new Set([
  "if_statement", "elif_clause", "else_clause", "try_statement", "except_clause", "except_group_clause",
  "finally_clause", "with_statement", "for_statement", "while_statement", "block", "match_statement", "case_clause",
]);

export function moduleNameOf(path) {
  let name = path.replace(/\.pyi?$/, "");
  if (name.endsWith("/__init__")) name = name.slice(0, -"/__init__".length);
  else if (name === "__init__") name = "";
  return name.split("/").filter(Boolean).join(".");
}

// The package a file belongs to, as path parts. A package's __init__.py and its sibling
// modules share the folder's package.
function packageOf(path) {
  return path.split("/").slice(0, -1).filter(Boolean);
}

/**
 * @param {{path: string, text: string}[]} files Python files in the snapshot
 * @returns {Promise<{symbols: object[], edges: object[]}>}
 *   symbols: {key, filePath, parentKey, name, qualifiedName, kind, startLine, endLine}
 *   edges:   {fromKey, toKey, kind: "import" | "call", confidence: "high", line}
 */
export async function analyzePython(files) {
  const parser = await getPythonParser();

  // Which dotted module names exist in the snapshot.
  const moduleByName = new Map();
  for (const file of files) {
    const name = moduleNameOf(file.path);
    if (name && !moduleByName.has(name)) moduleByName.set(name, file.path);
    if (file.path.startsWith("src/")) {
      const alias = moduleNameOf(file.path.slice(4));
      if (alias && !moduleByName.has(alias)) moduleByName.set(alias, file.path);
    }
  }
  const modulePrefixes = new Set();
  for (const name of moduleByName.keys()) {
    const parts = name.split(".");
    for (let i = 1; i < parts.length; i += 1) modulePrefixes.add(parts.slice(0, i).join("."));
  }

  const symbols = [];
  const perFile = new Map();

  // Pass 1: definitions ------------------------------------------------------------------
  for (const file of files) {
    const tree = parser.parse(file.text);
    if (!tree) continue;
    const moduleName = moduleNameOf(file.path) || file.path.replace(/\.pyi?$/, "");
    const info = {
      path: file.path,
      tree,
      moduleKey: `${file.path}::${moduleName}`,
      moduleName,
      top: new Map(), // top-level name -> symbol key
      members: new Map(), // class key -> Map(member name -> key)
      children: new Map(), // function key -> Map(nested name -> key)
      byNode: new Map(), // "start:end" of a definition node -> symbol key
      kinds: new Map(), // symbol key -> kind
    };
    perFile.set(file.path, info);
    const lines = file.text.split("\n").length;
    symbols.push({ key: info.moduleKey, filePath: file.path, parentKey: null, name: moduleName.split(".").pop() || moduleName, qualifiedName: moduleName, kind: "module", startLine: 1, endLine: Math.max(lines, 1) });
    info.kinds.set(info.moduleKey, "module");

    const stack = [{ node: tree.rootNode, scope: { parentKey: info.moduleKey, qualified: moduleName, classKey: null, directClass: false, topLevel: true } }];
    // Pre-order, children in source order: push in reverse.
    while (stack.length) {
      const { node, scope } = stack.pop();
      const pushChildren = (parent, childScope) => {
        const kids = parent.namedChildren;
        for (let i = kids.length - 1; i >= 0; i -= 1) stack.push({ node: kids[i], scope: childScope });
      };
      if (node.type === "module" || SCOPE_NODES.has(node.type)) {
        pushChildren(node, scope);
      } else if (node.type === "decorated_definition") {
        const definition = node.childForFieldName("definition");
        if (definition) stack.push({ node: definition, scope });
      } else if (node.type === "class_definition" || node.type === "function_definition") {
        const nameNode = node.childForFieldName("name");
        if (!nameNode) continue;
        const name = nameNode.text;
        const isClass = node.type === "class_definition";
        const kind = isClass ? "class" : scope.directClass ? "method" : "function";
        const qualified = `${scope.qualified}.${name}`;
        const key = `${file.path}::${qualified}@${node.startPosition.row + 1}`;
        symbols.push({ key, filePath: file.path, parentKey: scope.parentKey, name, qualifiedName: qualified, kind, startLine: node.startPosition.row + 1, endLine: node.endPosition.row + 1 });
        info.byNode.set(`${node.startIndex}:${node.endIndex}`, key);
        info.kinds.set(key, kind);
        if (scope.topLevel && !info.top.has(name)) info.top.set(name, key);
        if (scope.directClass) {
          if (!info.members.has(scope.classKey)) info.members.set(scope.classKey, new Map());
          if (!info.members.get(scope.classKey).has(name)) info.members.get(scope.classKey).set(name, key);
        } else if (!scope.topLevel && scope.parentKey && info.kinds.get(scope.parentKey) !== "class") {
          if (!info.children.has(scope.parentKey)) info.children.set(scope.parentKey, new Map());
          info.children.get(scope.parentKey).set(name, key);
        }
        const body = node.childForFieldName("body");
        if (body) {
          stack.push({
            node: body,
            scope: { parentKey: key, qualified, classKey: isClass ? key : scope.classKey, directClass: isClass, topLevel: false },
          });
        }
      } else if (node.type === "expression_statement" && scope.topLevel) {
        const assignment = node.namedChildren[0];
        const left = assignment?.type === "assignment" ? assignment.childForFieldName("left") : null;
        if (left?.type === "identifier" && !left.text.startsWith("__")) {
          // ALL_CAPS names are constants; other module-level names (a session factory, a settings object) are "other".
          const kind = /^[A-Z][A-Z0-9_]*$/.test(left.text) ? "constant" : "other";
          const qualified = `${scope.qualified}.${left.text}`;
          const key = `${file.path}::${qualified}@${node.startPosition.row + 1}`;
          symbols.push({ key, filePath: file.path, parentKey: scope.parentKey, name: left.text, qualifiedName: qualified, kind, startLine: node.startPosition.row + 1, endLine: node.endPosition.row + 1 });
          info.kinds.set(key, kind);
          if (!info.top.has(left.text)) info.top.set(left.text, key);
        }
      }
    }
  }

  // Resolves a dotted module name written in a file to a file path in the snapshot.
  const resolveModule = (fromPath, dotted, level) => {
    if (!level) return moduleByName.has(dotted) ? dotted : null;
    const base = packageOf(fromPath);
    const keep = base.length - (level - 1);
    if (keep < 0) return null;
    const parts = [...base.slice(0, keep), ...(dotted ? dotted.split(".") : [])];
    const name = parts.join(".");
    return moduleByName.has(name) ? name : null;
  };

  const edges = new Map();
  const addEdge = (fromKey, toKey, kind, line) => {
    if (!fromKey || !toKey) return;
    const id = `${fromKey}|${toKey}|${kind}`;
    if (!edges.has(id)) edges.set(id, { fromKey, toKey, kind, confidence: "high", line });
  };
  const infoOfModule = (dotted) => perFile.get(moduleByName.get(dotted));

  // Pass 2: imports, then calls --------------------------------------------------------------
  for (const info of perFile.values()) {
    const bindings = new Map(); // local name -> {type: "module", dotted} | {type: "symbol", key}

    // Imports can sit anywhere in a file. Collect all of them first.
    const importNodes = [];
    const walk = [info.tree.rootNode];
    while (walk.length) {
      const node = walk.pop();
      if (node.type === "import_statement" || node.type === "import_from_statement") {
        importNodes.push(node);
        continue;
      }
      if (node.type === "call" || node.type === "string" || node.type === "comment") continue;
      for (const child of node.namedChildren) walk.push(child);
    }

    for (const node of importNodes) {
      const line = node.startPosition.row + 1;
      if (node.type === "import_statement") {
        for (const item of node.childrenForFieldName("name")) {
          const aliased = item.type === "aliased_import";
          const dotted = (aliased ? item.childForFieldName("name") : item).text;
          const alias = aliased ? item.childForFieldName("alias")?.text : null;
          const resolved = resolveModule(info.path, dotted, 0);
          if (resolved) addEdge(info.moduleKey, infoOfModule(dotted).moduleKey, "import", line);
          if (alias) bindings.set(alias, { type: "module", dotted });
          else bindings.set(dotted.split(".")[0], { type: "module", dotted: dotted.split(".")[0] });
        }
        continue;
      }
      const moduleNode = node.childForFieldName("module_name");
      let level = 0;
      let dotted = "";
      if (moduleNode?.type === "relative_import") {
        level = (moduleNode.namedChildren.find((child) => child.type === "import_prefix")?.text ?? "").length;
        dotted = moduleNode.namedChildren.find((child) => child.type === "dotted_name")?.text ?? "";
      } else if (moduleNode) {
        dotted = moduleNode.text;
      }
      const base = (() => {
        if (!level) return dotted;
        const pkg = packageOf(info.path);
        const keep = pkg.length - (level - 1);
        return keep < 0 ? null : [...pkg.slice(0, keep), ...(dotted ? dotted.split(".") : [])].join(".");
      })();
      if (base === null) continue;
      const targetModule = moduleByName.has(base) ? infoOfModule(base) : null;
      if (targetModule) addEdge(info.moduleKey, targetModule.moduleKey, "import", line);
      for (const item of node.childrenForFieldName("name")) {
        const aliased = item.type === "aliased_import";
        const importedName = (aliased ? item.childForFieldName("name") : item).text;
        const local = aliased ? item.childForFieldName("alias")?.text : importedName;
        if (!local || importedName.includes(".")) continue;
        const submodule = base ? `${base}.${importedName}` : importedName;
        if (moduleByName.has(submodule)) {
          bindings.set(local, { type: "module", dotted: submodule });
          addEdge(info.moduleKey, infoOfModule(submodule).moduleKey, "import", line);
        } else if (targetModule?.top.has(importedName)) {
          const key = targetModule.top.get(importedName);
          bindings.set(local, { type: "symbol", key, info: targetModule });
          addEdge(info.moduleKey, key, "import", line);
        }
      }
    }

    // Names that are local to a function (parameters and assigned names) hide module names.
    const localsOf = (fn) => {
      const names = new Set();
      const params = fn.childForFieldName("parameters");
      const takeIdentifiers = (node) => {
        const pending = [node];
        while (pending.length) {
          const current = pending.pop();
          if (current.type === "identifier") names.add(current.text);
          else if (["pattern_list", "tuple_pattern", "list_pattern", "list_splat_pattern", "tuple", "list", "parenthesized_expression"].includes(current.type)) pending.push(...current.namedChildren);
        }
      };
      for (const param of params?.namedChildren ?? []) {
        if (param.type === "identifier") names.add(param.text);
        else {
          const nameNode = param.childForFieldName("name") ?? param.namedChildren.find((c) => c.type === "identifier");
          if (nameNode?.type === "identifier") names.add(nameNode.text);
        }
      }
      const pending = [fn.childForFieldName("body")];
      while (pending.length) {
        const node = pending.pop();
        if (!node) continue;
        if (node.type === "function_definition" || node.type === "class_definition") {
          const nested = node.childForFieldName("name");
          if (nested) names.add(nested.text);
          continue;
        }
        if (node.type === "assignment" || node.type === "augmented_assignment") {
          const left = node.childForFieldName("left");
          if (left) takeIdentifiers(left);
        } else if (node.type === "for_statement") {
          const left = node.childForFieldName("left");
          if (left) takeIdentifiers(left);
        } else if (node.type === "as_pattern") {
          const alias = node.childForFieldName("alias");
          if (alias) takeIdentifiers(alias);
        }
        for (const child of node.namedChildren) pending.push(child);
      }
      return names;
    };

    const memberOf = (classKey, name) => {
      for (const candidate of perFile.values()) {
        const map = candidate.members.get(classKey);
        if (map) return map.get(name) ?? null;
      }
      return null;
    };
    const keyKind = (key) => {
      for (const candidate of perFile.values()) if (candidate.kinds.has(key)) return candidate.kinds.get(key);
      return null;
    };

    // Resolves `a`, `a.b`, `a.b.c` written as a callee to a symbol key, or null.
    const resolve = (parts, ctx) => {
      const [root, ...rest] = parts;
      // self and cls are parameters, so check them before the "local name" rule.
      if ((root === "self" || root === "cls") && ctx.classKey) {
        return rest.length === 1 ? memberOf(ctx.classKey, rest[0]) : null;
      }
      if (ctx.locals.has(root)) return null;
      let current = null; // a symbol key
      let moduleDotted = null;
      const nested = ctx.fnKey ? info.children.get(ctx.fnKey)?.get(root) : null;
      if (nested) current = nested;
      else if (info.top.has(root)) current = info.top.get(root);
      else if (bindings.has(root)) {
        const binding = bindings.get(root);
        if (binding.type === "symbol") current = binding.key;
        else moduleDotted = binding.dotted;
      } else return null;

      let remaining = rest;
      if (moduleDotted !== null) {
        while (remaining.length) {
          const candidate = `${moduleDotted}.${remaining[0]}`;
          if (moduleByName.has(candidate) || modulePrefixes.has(candidate)) {
            moduleDotted = candidate;
            remaining = remaining.slice(1);
          } else break;
        }
        const target = moduleByName.has(moduleDotted) ? infoOfModule(moduleDotted) : null;
        if (!target || !remaining.length || !target.top.has(remaining[0])) return null;
        current = target.top.get(remaining[0]);
        remaining = remaining.slice(1);
      }
      if (!remaining.length) return current;
      // Class.method
      if (remaining.length === 1 && keyKind(current) === "class") return memberOf(current, remaining[0]);
      return null;
    };

    const flatten = (node) => {
      const parts = [];
      let current = node;
      while (current?.type === "attribute") {
        const attribute = current.childForFieldName("attribute");
        if (!attribute) return null;
        parts.unshift(attribute.text);
        current = current.childForFieldName("object");
      }
      if (current?.type !== "identifier") return null;
      parts.unshift(current.text);
      return parts;
    };

    // Walk the file with an explicit stack: expression chains can be thousands deep.
    const stack = [{ node: info.tree.rootNode, ctx: { owner: info.moduleKey, fnKey: null, classKey: null, locals: new Set() } }];
    while (stack.length) {
      const { node, ctx } = stack.pop();
      let childCtx = ctx;
      if (node.type === "function_definition" || node.type === "class_definition") {
        const key = info.byNode.get(`${node.startIndex}:${node.endIndex}`);
        if (key) {
          childCtx =
            node.type === "class_definition"
              ? { owner: ctx.owner, fnKey: ctx.fnKey, classKey: key, locals: ctx.locals }
              : { owner: key, fnKey: key, classKey: ctx.classKey, locals: localsOf(node) };
        }
      } else if (node.type === "call") {
        const callee = node.childForFieldName("function");
        const parts = callee ? flatten(callee) : null;
        if (parts) addEdge(ctx.owner, resolve(parts, ctx), "call", node.startPosition.row + 1);
      } else if (node.type === "import_statement" || node.type === "import_from_statement") {
        continue;
      }
      const kids = node.namedChildren;
      for (let i = kids.length - 1; i >= 0; i -= 1) stack.push({ node: kids[i], ctx: childCtx });
    }
  }

  for (const info of perFile.values()) info.tree.delete();
  return { symbols, edges: [...edges.values()] };
}
