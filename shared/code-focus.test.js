import { describe, expect, it } from "vitest";
import { focusAfterDocstring } from "./code-focus.js";

const file = (text) => text.split("\n");
const SOURCE = file([
  "import os",                                   // 1
  "",                                            // 2
  "def run(items):",                             // 3
  '    """Run the thing.',                       // 4
  "",                                            // 5
  "    Args:",                                   // 6
  "        items: what to run.",                 // 7
  '    """',                                     // 8
  "    total = 0",                               // 9
  "    for item in items:",                      // 10
  "        total += item",                       // 11
  "    return total",                            // 12
  "",                                            // 13
  "def other():",                                // 14
  "    return 1",                                // 15
].join("\n"));

describe("focusAfterDocstring", () => {
  it("moves a focus that opens on the signature and a docstring to the first line of logic, keeping its size", () => {
    expect(focusAfterDocstring(SOURCE, 3, 12)).toEqual({ from: 9, to: 15 });
  });
  it("handles a one line docstring", () => {
    const lines = file(['def a():', '    """One line."""', "    x = 1", "    y = 2", "    z = 3", "    return x + y + z"].join("\n"));
    expect(focusAfterDocstring(lines, 1, 6)).toEqual({ from: 3, to: 6 });
  });
  it("leaves a focus that has no docstring alone", () => {
    expect(focusAfterDocstring(SOURCE, 9, 12)).toEqual({ from: 9, to: 12 });
  });
  it("leaves the focus alone when too little code would be left to show", () => {
    const tiny = file(['def a():', '    """Doc."""', "    return 1"].join("\n"));
    expect(focusAfterDocstring(tiny, 1, 3)).toEqual({ from: 1, to: 3 });
  });
  it("skips a block comment that opens a JavaScript function", () => {
    const lines = file(["/**", " * Adds.", " */", "function add(a, b) {", "  const sum = a + b;", "  log(sum);", "  return sum;", "}"].join("\n"));
    expect(focusAfterDocstring(lines, 1, 8)).toEqual({ from: 4, to: 8 });
  });
  it("is safe with bad input", () => {
    expect(focusAfterDocstring(null, 1, 2)).toEqual({ from: 1, to: 2 });
    expect(focusAfterDocstring(SOURCE, 5, 2)).toEqual({ from: 5, to: 2 });
  });
});