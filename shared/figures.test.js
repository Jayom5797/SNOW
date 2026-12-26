import { describe, expect, it } from "vitest";
import { countFigures, figuresIn, isDocument } from "./figures.js";

describe("figuresIn", () => {
  it("finds percentages and measured decimals, with their line", () => {
    const lines = ["# NeuroSight", "The brain ensemble reaches 96.75% accuracy on the test set.", "| Chest module | 82.00 % |", "Calibration error ECE = 0.0262 before binning.", "Nothing to see here."];
    const found = figuresIn("README.md", lines);
    expect(found.map((item) => [item.line, item.figures])).toEqual([[2, ["96.75%"]], [3, ["82.00%"]], [4, ["0.0262"]]]);
    expect(found[0].path).toBe("README.md");
  });
  it("does not take digits inside a name for a figure", () => {
    expect(figuresIn("README.md", ["Three CNNs: ResNet50, DenseNet121 and EfficientNet-B0 on COVID-19 data."])).toEqual([]);
  });
  it("needs a measure word for a bare decimal", () => {
    expect(figuresIn("a.md", ["Version 1.2345 of the file"])).toEqual([]);
    expect(figuresIn("a.md", ["Version 1.2345 accuracy"]).length).toBe(1);
  });
  it("stops at the limit and copes with bad input", () => {
    const lines = Array.from({ length: 50 }, (_, i) => `Case ${i}: 9${i % 10}.5% accuracy`);
    expect(figuresIn("a.md", lines, { max: 5 })).toHaveLength(5);
    expect(figuresIn("a.md", null)).toEqual([]);
    expect(figuresIn("a.md", [null, undefined, "", "   "])).toEqual([]);
  });
  it("trims long lines and drops markdown marks", () => {
    const [item] = figuresIn("a.md", [`| **Accuracy** | \`96.75%\` | ${"x".repeat(300)} |`]);
    expect(item.text.length).toBeLessThanOrEqual(160);
    expect(item.text).not.toMatch(/[*`|]/);
  });
});

describe("countFigures and isDocument", () => {
  it("counts distinct figures", () => {
    expect(countFigures([{ figures: ["96.75%", "82%"] }, { figures: ["96.75%"] }])).toBe(2);
    expect(countFigures([])).toBe(0);
  });
  it("picks the documents a repository states results in", () => {
    for (const path of ["README.md", "docs/results.md", "docs/figures/notes.txt", "RESULTS.md", "sub/README.rst", "BENCHMARKS.md"]) expect(isDocument(path)).toBe(true);
    for (const path of ["src/app.py", "data/readme_images/a.png", "package.json"]) expect(isDocument(path)).toBe(false);
  });
});
