import { describe, expect, it } from "vitest";
import { validateDiagram } from "../../../shared/tour-schema.js";
import { proposalToDiagram } from "./proposal.js";

const ref = { path: "app/main.py", start_line: 3, end_line: 5, symbol: "app.main.upload" };
const node = (id, label = id, references = [ref]) => ({ id, label, references });
const proposal = (extra = {}) => ({ name: "Upload flow", nodes: [node("upload", "Upload"), node("clean", "Clean"), node("report", "Report")], edges: [{ from: "upload", to: "clean", label: "rows" }, { from: "clean", to: "report" }], ...extra });

describe("proposalToDiagram", () => {
  it("makes a diagram the editor accepts", () => {
    const result = proposalToDiagram(proposal());
    expect(result.ok).toBe(true);
    expect(validateDiagram(result.content).ok).toBe(true);
    expect(result.name).toBe("Upload flow");
  });
  it("wraps a long chain into bands, so it is not one thin strip wider than the stage", () => {
    const ids = Array.from({ length: 9 }, (_, i) => `s${i}`);
    const { content } = proposalToDiagram({ name: "Chain", nodes: ids.map((id) => node(id)), edges: ids.slice(1).map((id, i) => ({ from: ids[i], to: id })) });
    const widest = Math.max(...content.nodes.map((n) => n.x));
    const tallest = Math.max(...content.nodes.map((n) => n.y));
    expect(widest).toBeLessThanOrEqual(3 * 280);
    expect(tallest).toBeGreaterThan(0);
    expect(new Set(content.nodes.map((n) => `${n.x},${n.y}`)).size).toBe(9);
    // five steps or fewer stay in one band
    const short = proposalToDiagram({ name: "Short", nodes: ids.slice(0, 5).map((id) => node(id)), edges: ids.slice(1, 5).map((id, i) => ({ from: ids[i], to: id })) });
    expect(short.content.nodes.every((n) => n.y === 0)).toBe(true);
  });
  it("uses key, not id, and keeps the references and the edge labels", () => {
    const { content } = proposalToDiagram(proposal());
    expect(content.nodes[0]).toMatchObject({ key: "upload", label: "Upload", references: [ref] });
    expect(content.nodes[0]).not.toHaveProperty("id");
    expect(content.edges).toEqual([{ key: "edge-1", from: "upload", to: "clean", label: "rows" }, { key: "edge-2", from: "clean", to: "report" }]);
  });
  it("lays the nodes out in columns along the connections", () => {
    const { content } = proposalToDiagram(proposal());
    expect(content.nodes.map((n) => n.x)).toEqual([0, 280, 560]);
    expect(content.nodes.map((n) => n.y)).toEqual([0, 0, 0]);
  });
  it("stacks nodes that share a column and puts a node after its furthest source", () => {
    const { content } = proposalToDiagram({ name: "x", nodes: [node("a"), node("b"), node("c"), node("d")], edges: [{ from: "a", to: "c" }, { from: "b", to: "c" }, { from: "a", to: "b" }, { from: "c", to: "d" }] });
    const at = (key) => content.nodes.find((n) => n.key === key);
    expect([at("a").x, at("b").x, at("c").x, at("d").x]).toEqual([0, 280, 560, 840]);
    const both = proposalToDiagram({ name: "x", nodes: [node("a"), node("b"), node("c")], edges: [{ from: "a", to: "b" }, { from: "a", to: "c" }] }).content;
    expect(both.nodes.filter((n) => n.x === 280).map((n) => n.y)).toEqual([0, 140]);
  });
  it("survives a cycle", () => {
    const result = proposalToDiagram({ name: "x", nodes: [node("a"), node("b")], edges: [{ from: "a", to: "b" }, { from: "b", to: "a" }] });
    expect(result.ok).toBe(true);
  });
  it("turns ids into valid, unique keys", () => {
    const { content } = proposalToDiagram({ name: "x", nodes: [node("Upload API!"), node("upload api?"), node(""), node("A".repeat(60))], edges: [] });
    const keys = content.nodes.map((n) => n.key);
    expect(new Set(keys).size).toBe(4);
    expect(keys.every((k) => /^[a-z0-9][a-z0-9_-]{0,39}$/.test(k))).toBe(true);
  });
  it("drops edges to unknown nodes, to itself and duplicates", () => {
    const { content } = proposalToDiagram({ name: "x", nodes: [node("a"), node("b")], edges: [{ from: "a", to: "zzz" }, { from: "a", to: "a" }, { from: "a", to: "b" }, { from: "a", to: "b", label: "again" }] });
    expect(content.edges).toHaveLength(1);
  });
  it("trims long labels and names, and gives empty ones a fallback", () => {
    const result = proposalToDiagram({ name: "n".repeat(300), nodes: [node("a", "L".repeat(200)), node("b", "   ")], edges: [] });
    expect(result.name).toHaveLength(120);
    expect(result.content.nodes[0].label).toHaveLength(80);
    expect(result.content.nodes[1].label).toBe("Node 2");
    expect(proposalToDiagram({ nodes: [node("a")], edges: [] }).name).toBe("Suggested diagram");
  });
  it("refuses an empty proposal and a proposal the format would refuse", () => {
    expect(proposalToDiagram({ name: "x", nodes: [], edges: [] }).ok).toBe(false);
    expect(proposalToDiagram(null).ok).toBe(false);
    const bad = proposalToDiagram({ name: "x", nodes: [node("a", "A", [{ path: "p.py", start_line: 9, end_line: 2 }])], edges: [] });
    expect(bad.ok).toBe(false);
    expect(bad.message).toMatch(/can't be turned into a diagram/);
  });
});
describe("band heights", () => {
  it("makes a band of single boxes shorter than a band that branches", () => {
    // s0 > s1 > s2 > s3 > (a, b) > s5 > s6 : seven steps wrap into two bands of four, and only the second branches.
    const names = ["s0", "s1", "s2", "s3", "a", "b", "s5", "s6"];
    const edges = [["s0", "s1"], ["s1", "s2"], ["s2", "s3"], ["s3", "a"], ["s3", "b"], ["a", "s5"], ["b", "s5"], ["s5", "s6"]].map(([from, to]) => ({ from, to }));
    const { content } = proposalToDiagram({ name: "Branch", nodes: names.map((id) => node(id)), edges });
    const y = Object.fromEntries(content.nodes.map((n) => [n.key, n.y]));
    expect(y.s0).toBe(0);
    // The first band holds one row, so the second starts 180 below it (one row of 140 plus 40), not 320 (two rows).
    const secondBand = Math.min(...content.nodes.filter((n) => n.key === "a" || n.key === "b").map((n) => n.y));
    expect(secondBand).toBe(180);
  });
});
describe("rows that run back and forth", () => {
  it("puts the second row right to left, so the box after the end of a row sits straight below it", () => {
    const ids = Array.from({ length: 9 }, (_, i) => `s${i}`);
    const { content } = proposalToDiagram({ name: "Chain", nodes: ids.map((id) => node(id)), edges: ids.slice(1).map((id, i) => ({ from: ids[i], to: id })) });
    const at = Object.fromEntries(content.nodes.map((n) => [n.key, n]));
    // nine steps wrap into three rows of three: s0 s1 s2 / s5 s4 s3 / s6 s7 s8
    expect(at.s2.x).toBe(2 * 280);
    expect(at.s3.x).toBe(at.s2.x);
    expect(at.s3.y).toBeGreaterThan(at.s2.y);
    expect(at.s5.x).toBe(0);
    expect(at.s6.x).toBe(0);
    expect(at.s3.x).toBeGreaterThan(at.s4.x);
    expect(at.s4.x).toBeGreaterThan(at.s5.x);
    expect(at.s7.x).toBeGreaterThan(at.s6.x);
  });
});
