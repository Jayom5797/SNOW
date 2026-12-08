import { describe, expect, it } from "vitest";
import { analyzePython, moduleNameOf } from "../src/analysis/python.js";

const files = [
  { path: "app/__init__.py", text: "" },
  { path: "app/config.py", text: "SETTINGS = {}\n\n\ndef load():\n    return SETTINGS\n" },
  { path: "app/services/__init__.py", text: "" },
  { path: "app/db.py", text: "SessionLocal = make_session()\nlogger = None\n" },
  { path: "app/services/util.py", text: "def norm(rows, cfg):\n    return rows\n" },
  {
    path: "app/services/clean.py",
    text: [
      "from app.config import load",
      "from . import util",
      "from app.db import SessionLocal",
      "",
      "def clean(rows):",
      "    cfg = load()",
      "    db = SessionLocal()",
      "    return util.norm(rows, cfg)",
      "",
      "def shadowed(load):",
      "    return load()",
      "",
      "class Cleaner:",
      "    def run(self, rows):",
      "        return self.step(rows)",
      "",
      "    def step(self, rows):",
      "        def inner():",
      "            return clean(rows)",
      "        return inner()",
      "",
    ].join("\n"),
  },
  {
    path: "main.py",
    text: [
      "import app.services.clean",
      "from app.services.clean import Cleaner as C",
      "import os",
      "",
      "def main():",
      "    app.services.clean.clean([])",
      "    C()",
      "    os.getcwd()",
      "    other.thing()",
      "",
    ].join("\n"),
  },
];

describe("moduleNameOf", () => {
  it("turns paths into dotted module names", () => {
    expect(moduleNameOf("app/services/clean.py")).toBe("app.services.clean");
    expect(moduleNameOf("app/services/__init__.py")).toBe("app.services");
    expect(moduleNameOf("main.py")).toBe("main");
  });
});

describe("analyzePython", async () => {
  const { symbols, edges } = await analyzePython(files);
  const byQualified = new Map(symbols.map((s) => [s.qualifiedName, s]));
  const nameOf = (key) => symbols.find((s) => s.key === key)?.qualifiedName;
  const edgeList = edges.map((e) => `${e.kind}: ${nameOf(e.fromKey)} -> ${nameOf(e.toKey)}`);

  it("extracts modules, classes, functions, methods and constants with line ranges", () => {
    expect(byQualified.get("app.services.clean")?.kind).toBe("module");
    expect(byQualified.get("app.services.clean.Cleaner")?.kind).toBe("class");
    expect(byQualified.get("app.services.clean.Cleaner.run")?.kind).toBe("method");
    expect(byQualified.get("app.services.clean.clean")?.kind).toBe("function");
    expect(byQualified.get("app.config.SETTINGS")?.kind).toBe("constant");
    const run = byQualified.get("app.services.clean.Cleaner.run");
    expect([run.startLine, run.endLine]).toEqual([14, 15]);
  });

  it("records the parent of each nested definition", () => {
    const step = byQualified.get("app.services.clean.Cleaner.step");
    const inner = byQualified.get("app.services.clean.Cleaner.step.inner");
    expect(nameOf(step.parentKey)).toBe("app.services.clean.Cleaner");
    expect(inner.kind).toBe("function");
    expect(nameOf(inner.parentKey)).toBe("app.services.clean.Cleaner.step");
  });

  it("resolves imports to files in the snapshot", () => {
    expect(edgeList).toContain("import: app.services.clean -> app.config.load");
    expect(edgeList).toContain("import: app.services.clean -> app.services.util");
    expect(edgeList).toContain("import: main -> app.services.clean");
    expect(edgeList).toContain("import: main -> app.services.clean.Cleaner");
  });

  it("resolves calls it can prove", () => {
    expect(edgeList).toContain("call: app.services.clean.clean -> app.config.load");
    expect(edgeList).toContain("call: app.services.clean.clean -> app.services.util.norm");
    expect(edgeList).toContain("call: app.services.clean.Cleaner.run -> app.services.clean.Cleaner.step");
    expect(edgeList).toContain("call: app.services.clean.Cleaner.step.inner -> app.services.clean.clean");
    expect(edgeList).toContain("call: main.main -> app.services.clean.clean");
    expect(edgeList).toContain("call: main.main -> app.services.clean.Cleaner");
  });

  it("tracks module-level variables so calls to them resolve", () => {
    expect(byQualified.get("app.db.SessionLocal")?.kind).toBe("other");
    expect(edgeList).toContain("call: app.services.clean.clean -> app.db.SessionLocal");
    expect(edgeList).toContain("import: app.services.clean -> app.db.SessionLocal");
  });

  it("does not guess: unknown objects, outside modules and shadowed names add no link", () => {
    expect(edgeList.some((e) => e.includes("other"))).toBe(false);
    expect(edgeList.some((e) => e.includes("getcwd") || e.includes("os"))).toBe(false);
    expect(edgeList.some((e) => e.startsWith("call: app.services.clean.shadowed"))).toBe(false);
  });

  it("marks every link high confidence and gives it a line", () => {
    expect(edges.every((e) => e.confidence === "high" && e.line >= 1)).toBe(true);
  });
});
