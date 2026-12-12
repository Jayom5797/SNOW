import { describe, expect, it } from "vitest";
import { tidyDiagram } from "./diagram.js";

const node = (key, x = 0, y = 0, label = key) => ({ key, label, x, y, references: [] });
const edge = (key, from, to) => ({ key, from, to });
const at = (diagram, key) => diagram.nodes.find((item) => item.key === key);

describe("tidyDiagram", () => {
  it("puts each node one column to the right of the node that feeds it", () => {
    const tidy = tidyDiagram({ nodes: [node("c"), node("a"), node("b")], edges: [edge("e1", "a", "b"), edge("e2", "b", "c")] });
    expect(at(tidy, "a").x).toBeLessThan(at(tidy, "b").x);
    expect(at(tidy, "b").x).toBeLessThan(at(tidy, "c").x);
    expect(new Set(tidy.nodes.map((item) => item.y)).size).toBe(1);
  });

  it("uses the longest path, so a node fed from two sides sits after both", () => {
    const tidy = tidyDiagram({ nodes: [node("a"), node("b"), node("c")], edges: [edge("e1", "a", "b"), edge("e2", "b", "c"), edge("e3", "a", "c")] });
    expect(at(tidy, "c").x).toBe(at(tidy, "b").x + 300);
  });

  it("stacks nodes of one column in the order they were drawn, top to bottom", () => {
    const tidy = tidyDiagram({ nodes: [node("a", 0, 0), node("low", 400, 300), node("high", 400, 10)], edges: [edge("e1", "a", "low"), edge("e2", "a", "high")] });
    expect(at(tidy, "high").y).toBeLessThan(at(tidy, "low").y);
    expect(at(tidy, "high").x).toBe(at(tidy, "low").x);
  });

  it("centres a short column against the tallest one", () => {
    const tidy = tidyDiagram({ nodes: [node("a", 0, 0), node("b", 0, 100), node("c", 0, 200), node("d")], edges: [edge("e1", "a", "d"), edge("e2", "b", "d"), edge("e3", "c", "d")] });
    expect(at(tidy, "d").y).toBe(at(tidy, "b").y);
  });

  it("copes with a loop and with an edge to itself", () => {
    const tidy = tidyDiagram({ nodes: [node("a"), node("b"), node("c")], edges: [edge("e1", "a", "b"), edge("e2", "b", "c"), edge("e3", "c", "a"), edge("e4", "b", "b")] });
    expect(tidy.nodes).toHaveLength(3);
    expect(at(tidy, "a").x).toBeLessThan(at(tidy, "b").x);
    expect(at(tidy, "b").x).toBeLessThan(at(tidy, "c").x);
  });

  it("lines up nodes with no connections in the first column", () => {
    const tidy = tidyDiagram({ nodes: [node("a", 500, 500), node("b", 10, 10)], edges: [] });
    expect(tidy.nodes.map((item) => item.x)).toEqual([40, 40]);
    expect(at(tidy, "b").y).toBeLessThan(at(tidy, "a").y);
  });

  it("changes nothing but positions, and leaves the input alone", () => {
    const input = { nodes: [{ ...node("a", 5, 5), references: [{ path: "x.py", start_line: 1, end_line: 2 }] }, node("b", 9, 9)], edges: [edge("e1", "a", "b")] };
    const copy = JSON.parse(JSON.stringify(input));
    const tidy = tidyDiagram(input);
    expect(input).toEqual(copy);
    expect(tidy.edges).toEqual(input.edges);
    expect(at(tidy, "a").references).toEqual(input.nodes[0].references);
    expect(at(tidy, "a").label).toBe("a");
  });

  it("returns an empty diagram as it is", () => {
    const empty = { nodes: [], edges: [] };
    expect(tidyDiagram(empty)).toBe(empty);
  });
});
