import { describe, expect, it } from "vitest";
import { highlightLines, highlightName, splitHighlighted } from "./highlight.js";

describe("splitHighlighted", () => {
  it("closes and reopens spans that cross a line break", () => {
    const lines = splitHighlighted('<span class="hljs-comment">/* a\nb */</span> x');
    expect(lines).toEqual(['<span class="hljs-comment">/* a</span>', '<span class="hljs-comment">b */</span> x']);
  });

  it("keeps nested spans in order across lines", () => {
    const lines = splitHighlighted('<span class="o">1<span class="i">2\n3</span>4</span>');
    expect(lines).toEqual(['<span class="o">1<span class="i">2</span></span>', '<span class="o"><span class="i">3</span>4</span>']);
  });

  it("returns one empty line for empty input and keeps blank lines", () => {
    expect(splitHighlighted("")).toEqual([""]);
    expect(splitHighlighted("a\n\nb")).toEqual(["a", "", "b"]);
  });
});

describe("highlightLines", () => {
  it("colors Python and keeps one row per source line", async () => {
    const lines = await highlightLines('def f():\n    """doc\n    more"""\n    return 1\n', "python");
    expect(lines).toHaveLength(5);
    expect(lines[0]).toContain("hljs-keyword");
    expect(lines[1]).toContain("hljs-string");
    expect(lines[2]).toContain("hljs-string");
  });

  it("escapes the code's own markup so it cannot run", async () => {
    const lines = await highlightLines('document.write("<script>alert(1)</script>");', "javascript");
    const html = lines.join("\n");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("returns null for plain text and unknown languages", async () => {
    expect(await highlightLines("hello", "text")).toBeNull();
    expect(await highlightLines("hello", null)).toBeNull();
    expect(await highlightLines("hello", "cobol")).toBeNull();
  });

  it("maps worker language names to highlight.js names", () => {
    expect(highlightName("shell")).toBe("bash");
    expect(highlightName("typescript")).toBe("typescript");
    expect(highlightName("csv")).toBeNull();
  });
});
