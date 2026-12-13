import { describe, expect, it } from "vitest";
import { validateDiagram, validateTour } from "../../../shared/tour-schema.js";
import { highlightAllFor, highlightAllInScene, readingOrder } from "./highlightAll.js";
import { SAMPLE_DIAGRAM_NAME, isSampleName, sampleDiagram, sampleNameFits } from "./sampleDiagram.js";

describe("the sample diagram", () => {
  it("is a valid four step flow with no code behind it", () => {
    const d = sampleDiagram();
    expect(validateDiagram(d).ok).toBe(true);
    expect(d.nodes.map((n) => n.label)).toEqual(["Input", "Processing", "Storage", "Output"]);
    expect(d.nodes.every((n) => n.references.length === 0)).toBe(true);
    expect(d.edges).toHaveLength(3);
  });
  it("says in its name that it is a sample, and the name fits", () => {
    expect(isSampleName(SAMPLE_DIAGRAM_NAME)).toBe(true);
    expect(isSampleName("Upload flow")).toBe(false);
    expect(sampleNameFits).toBe(true);
  });
  it("is a fresh object every time, so one scene's edit never changes another's", () => {
    expect(sampleDiagram()).not.toBe(sampleDiagram());
  });
});

describe("highlight everything", () => {
  const diagram = sampleDiagram();
  it("reads the boxes left to right, then top to bottom", () => {
    const shuffled = { nodes: [diagram.nodes[2], diagram.nodes[0], diagram.nodes[3], diagram.nodes[1]], edges: diagram.edges };
    expect(readingOrder(shuffled).map((n) => n.label)).toEqual(["Input", "Processing", "Storage", "Output"]);
  });
  it("lights each box in turn, then the whole diagram", () => {
    const list = highlightAllFor(diagram, { startMs: 0, lengthMs: 8000 });
    expect(list).toHaveLength(5);
    expect(list.slice(0, 4).map((h) => h.nodes)).toEqual([["node-1"], ["node-2"], ["node-3"], ["node-4"]]);
    expect(list[4].nodes).toEqual(["node-1", "node-2", "node-3", "node-4"]);
    expect(list[4].edges).toEqual(["edge-1", "edge-2", "edge-3"]);
  });
  it("lights the line that leads into each box from the box before", () => {
    const list = highlightAllFor(diagram, { startMs: 0, lengthMs: 8000 });
    expect(list[0].edges).toEqual([]);
    expect(list[1].edges).toEqual(["edge-1"]);
    expect(list[3].edges).toEqual(["edge-3"]);
  });
  it("is in time order, inside the scene, and spaced out", () => {
    const list = highlightAllFor(diagram, { startMs: 1000, lengthMs: 10000 });
    const times = list.map((h) => h.at_ms);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    expect(new Set(times).size).toBe(times.length);
    expect(times[0]).toBeGreaterThanOrEqual(1000);
    expect(times.at(-1)).toBeLessThan(11000);
  });
  it("still works for a very short scene, never putting two at the same moment", () => {
    const times = highlightAllFor(diagram, { startMs: 0, lengthMs: 1500 }).map((h) => h.at_ms);
    expect(new Set(times).size).toBe(times.length);
  });
  it("gives nothing for a diagram with no boxes", () => {
    expect(highlightAllFor({ nodes: [], edges: [] }, { startMs: 0, lengthMs: 5000 })).toEqual([]);
  });
  it("replaces the scene's highlights, and the result is a valid tour", () => {
    const scene = { key: "a", title: "t", notes: "", recording: null, diagram_id: null, highlights: [{ at_ms: 5, nodes: ["node-9"], edges: [] }], duration_ms: 6000 };
    const next = highlightAllInScene(scene, diagram);
    expect(next.highlights).toHaveLength(5);
    expect(next.highlights.every((h) => h.nodes[0] !== "node-9")).toBe(true);
    expect(validateTour({ schema: 2, scenes: [{ ...next, diagram_id: "11111111-1111-4111-8111-111111111111" }] }).ok).toBe(true);
  });
  it("starts at the trim start of a recorded scene, so it lines up with what is played", () => {
    const scene = { key: "a", title: "t", notes: "", recording: { id: "11111111-1111-4111-8111-111111111111", duration_ms: 20000, kind: "audio" }, trim: { start_ms: 4000, end_ms: 14000 }, diagram_id: null, highlights: [] };
    const next = highlightAllInScene(scene, diagram);
    expect(next.highlights[0].at_ms).toBeGreaterThanOrEqual(4000);
    expect(next.highlights.at(-1).at_ms).toBeLessThan(14000);
  });
  it("leaves a scene alone when the diagram has no boxes", () => {
    const scene = { key: "a", title: "t", highlights: [] };
    expect(highlightAllInScene(scene, { nodes: [], edges: [] })).toBe(scene);
  });
});