import { describe, expect, it } from "vitest";
import { analyzeWithTags } from "../src/analysis/symbols.js";
import { SYMBOLS_ENABLED, classify } from "../src/languages.js";
import { SYMBOL_FIXTURES } from "./fixtures/symbols.js";

describe("Symbols level: one fixture per language", () => {
  it.each(SYMBOL_FIXTURES.map((fixture) => [`${fixture.language} (${fixture.grammar})`, fixture]))("%s", async (_name, fixture) => {
    const { symbols, edges } = await analyzeWithTags([{ path: fixture.path, text: fixture.text, grammar: fixture.grammar }]);
    const nameOf = (key) => symbols.find((symbol) => symbol.key === key)?.name;

    const defs = symbols.filter((symbol) => !symbol.key.endsWith("::module")).map((symbol) => `${symbol.kind} ${symbol.name}`);
    for (const expected of fixture.defs) expect(defs, `definition "${expected}"`).toContain(expected);

    const links = edges.map((edge) => `${nameOf(edge.fromKey)} -> ${nameOf(edge.toKey)}`);
    for (const expected of fixture.links) expect(links, `link "${expected}"`).toContain(expected);

    // Name-matched links are always low confidence, and this level makes no import links.
    expect(edges.every((edge) => edge.confidence === "low" && edge.kind === "call" && edge.line >= 1)).toBe(true);
    // Every definition has a real line range inside the file.
    const lineCount = fixture.text.split("\n").length;
    expect(symbols.every((symbol) => symbol.startLine >= 1 && symbol.endLine >= symbol.startLine && symbol.endLine <= lineCount)).toBe(true);
  });

  it("has a passing fixture for every language it lists at the Symbols level", () => {
    const covered = new Set(SYMBOL_FIXTURES.map((fixture) => fixture.language));
    for (const language of SYMBOLS_ENABLED) expect(covered, `no fixture for ${language}`).toContain(language);
  });
});

describe("Symbols level: does not guess", () => {
  it("skips a name that has more than three candidate definitions", async () => {
    const files = ["a", "b", "c", "d"].map((letter) => ({ path: `${letter}.js`, grammar: "javascript", text: `export function run() { return 1; }\n` }));
    files.push({ path: "caller.js", grammar: "javascript", text: "function go() { return run(); }\n" });
    const { edges } = await analyzeWithTags(files);
    expect(edges).toHaveLength(0);
  });

  it("prefers the definition in the same file", async () => {
    const { symbols, edges } = await analyzeWithTags([
      { path: "x.js", grammar: "javascript", text: "function run() {}\nfunction go() { run(); }\n" },
      { path: "y.js", grammar: "javascript", text: "function run() {}\n" },
    ]);
    expect(edges).toHaveLength(1);
    expect(symbols.find((symbol) => symbol.key === edges[0].toKey).filePath).toBe("x.js");
  });

  it("does not link a Ruby variable to a method with the same name", async () => {
    const { edges } = await analyzeWithTags([{ path: "a.rb", grammar: "ruby", text: "def greet\n  1\nend\n\ndef other\n  greet = 2\n  greet\nend\n" }]);
    expect(edges).toHaveLength(0);
  });

  it("does not link across language families", async () => {
    const { edges } = await analyzeWithTags([
      { path: "a.go", grammar: "go", text: "package main\nfunc run() {}\n" },
      { path: "b.java", grammar: "java", text: "class B { void go() { run(); } }\n" },
    ]);
    expect(edges).toHaveLength(0);
  });
});

describe("classify", () => {
  it("assigns each file one support level", () => {
    expect(classify("app/main.py")).toMatchObject({ language: "python", supportLevel: "deep" });
    expect(classify("src/a.ts")).toMatchObject({ language: "typescript", supportLevel: "symbols", grammar: "typescript" });
    expect(classify("src/a.tsx")).toMatchObject({ language: "typescript", supportLevel: "symbols", grammar: "tsx" });
    expect(classify("lib/Foo.java")).toMatchObject({ language: "java", supportLevel: "symbols" });
    expect(classify("a.swift")).toMatchObject({ language: "swift", supportLevel: "file", grammar: null });
    expect(classify("README.md")).toMatchObject({ language: "markdown", supportLevel: "file" });
    expect(classify("LICENSE")).toMatchObject({ language: null, supportLevel: "file" });
    expect(classify("Dockerfile")).toMatchObject({ language: "dockerfile", supportLevel: "file" });
  });
});
