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