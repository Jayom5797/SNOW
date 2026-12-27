import { describe, expect, it } from "vitest";
import { emptyDiagram, TOUR_LIMITS, validateDiagram } from "../../../shared/tour-schema.js";
import { addEdge, addNode, addReference, checkRange, moveNode, removeEdge, removeNode, removeReference, renameEdge, renameNode, addNodeAt, addNodeFrom, arrowBetween, edgeHandles, routeOf, runsSideways, elbowPath, focalKeys, edgeSlots } from "./diagram.js";

const ref = (start = 1, end = 5) => ({ path: "app/main.py", start_line: start, end_line: end });
// The helpers work on a scene-shaped object: the diagram plus the scene's highlights.
const valid = (scene) => validateDiagram(scene.diagram);
const base = () => ({ diagram: emptyDiagram(), highlights: [] });

function twoNodes() {
  let scene = base();
  const a = addNode(scene, "API");
  const b = addNode(a.scene, "Worker");
  return { scene: b.scene, a: a.key, b: b.key };
}

describe("nodes", () => {
  it("adds nodes with unused keys and spread-out positions", () => {
    const { scene, a, b } = twoNodes();
    expect([a, b]).toEqual(["node-1", "node-2"]);
    const [n1, n2] = scene.diagram.nodes;
    expect(n1.x === n2.x && n1.y === n2.y).toBe(false);
    const linked = addReference(addEdge(scene, a, b, "calls").scene, a, ref()).scene;
    expect(valid(linked).ok).toBe(true);
  });

  it("does not change the scene it was given", () => {
    const scene = base();
    addNode(scene, "X");
    expect(scene.diagram.nodes).toEqual([]);
  });

  it("refuses a node past the limit", () => {
    let scene = base();
    for (let i = 0; i < TOUR_LIMITS.maxNodesPerScene; i += 1) scene = addNode(scene).scene;
    expect(addNode(scene).key).toBeNull();
  });

  it("renames and moves, clamping coordinates", () => {
    const { scene } = twoNodes();
    const moved = moveNode(renameNode(scene, "node-1", "Gateway"), "node-1", 1e9, -1e9);
    expect(moved.diagram.nodes[0]).toMatchObject({ label: "Gateway", x: TOUR_LIMITS.coordinate, y: -TOUR_LIMITS.coordinate });
  });

  it("deleting a node removes its edges and highlight entries", () => {
    const { scene } = twoNodes();
    const linked = addEdge(scene, "node-1", "node-2", "calls");
    const withHighlight = { ...linked.scene, highlights: [{ at_ms: 0, nodes: ["node-1", "node-2"], edges: [linked.key] }] };
    const result = removeNode(withHighlight, "node-1");
    expect(result.diagram.nodes.map((n) => n.key)).toEqual(["node-2"]);
    expect(result.diagram.edges).toEqual([]);
    expect(result.highlights[0]).toMatchObject({ nodes: ["node-2"], edges: [] });
  });
});

describe("edges", () => {
  it("connects two nodes, with or without a label", () => {
    const { scene } = twoNodes();
    const first = addEdge(scene, "node-1", "node-2", "calls");
    expect(first.scene.diagram.edges[0]).toEqual({ key: "edge-1", from: "node-1", to: "node-2", label: "calls" });
    const second = addEdge(first.scene, "node-2", "node-1");
    expect(second.scene.diagram.edges[1]).toEqual({ key: "edge-2", from: "node-2", to: "node-1" });
  });

  it("refuses missing nodes, self loops and repeats, with a reason", () => {
    const { scene } = twoNodes();
    expect(addEdge(scene, "node-1", "nope").reason).toMatch(/nodes/);
    expect(addEdge(scene, "node-1", "node-1").reason).toMatch(/itself/);
    const once = addEdge(scene, "node-1", "node-2").scene;
    const again = addEdge(once, "node-1", "node-2");
    expect(again.key).toBeNull();
    expect(again.scene).toBe(once);
  });

  it("renames, clearing the label when empty, and removes", () => {
    const { scene } = twoNodes();
    const linked = addEdge(scene, "node-1", "node-2", "calls").scene;
    expect(renameEdge(linked, "edge-1", "").diagram.edges[0]).not.toHaveProperty("label");
    expect(renameEdge(linked, "edge-1", "sends").diagram.edges[0].label).toBe("sends");
    const withHighlight = { ...linked, highlights: [{ at_ms: 0, nodes: [], edges: ["edge-1"] }] };
    const removed = removeEdge(withHighlight, "edge-1");
    expect(removed.diagram.edges).toEqual([]);
    expect(removed.highlights[0].edges).toEqual([]);
  });
});

describe("references", () => {
  it("adds, drops unknown fields, and keeps the symbol", () => {
    const { scene } = twoNodes();
    const { scene: next, added } = addReference(scene, "node-1", { ...ref(), symbol: "main", junk: 1 });
    expect(added).toBe(true);
    expect(next.diagram.nodes[0].references).toEqual([{ ...ref(), symbol: "main" }]);
  });

  it("refuses repeats, a missing node and a full node", () => {
    const { scene } = twoNodes();
    const once = addReference(scene, "node-1", ref()).scene;
    expect(addReference(once, "node-1", ref()).added).toBe(false);
    expect(addReference(once, "gone", ref(2, 3)).added).toBe(false);
    let full = scene;
    for (let i = 1; i <= TOUR_LIMITS.maxReferencesPerNode; i += 1) full = addReference(full, "node-1", ref(i, i)).scene;
    expect(addReference(full, "node-1", ref(50, 51)).reason).toMatch(/at most/);
  });

  it("removes by index", () => {
    const { scene } = twoNodes();
    const two = addReference(addReference(scene, "node-1", ref(1, 2)).scene, "node-1", ref(3, 4)).scene;
    expect(removeReference(two, "node-1", 0).diagram.nodes[0].references).toEqual([ref(3, 4)]);
  });
});

describe("checkRange", () => {
  const file = { line_count: 10, language: "python" };
  it("accepts a range inside the file", () => expect(checkRange(file, 1, 10)).toBeNull());
  it("rejects the bad cases with a sentence", () => {
    expect(checkRange(undefined, 1, 2)).toMatch(/file/);
    expect(checkRange({ ...file, language: "image" }, 1, 2)).toMatch(/image/);
    expect(checkRange(file, 1.5, 2)).toMatch(/whole/);
    expect(checkRange(file, 0, 2)).toMatch(/1 or more/);
    expect(checkRange(file, 5, 4)).toMatch(/before/);
    expect(checkRange(file, 1, 11)).toMatch(/10 lines/);
  });
});

describe("addNodeAt and addNodeFrom", () => {
  const base = () => ({ diagram: { nodes: [{ key: "node-1", label: "A", x: 100, y: 100, references: [] }], edges: [] }, highlights: [] });
  it("puts a node where it was asked to", () => {
    const { scene, key } = addNodeAt(base(), 400, 220);
    expect(key).toBe("node-2");
    expect(scene.diagram.nodes[1]).toMatchObject({ x: 400, y: 220, label: "New node", references: [] });
  });
  it("moves a node aside when another one is already there", () => {
    const { scene } = addNodeAt(base(), 110, 105);
    expect(scene.diagram.nodes[1].x).toBe(190);
    expect(scene.diagram.nodes[1].y).toBe(185);
  });
  it("rounds the position and keeps it inside the allowed range", () => {
    const { scene } = addNodeAt(base(), 1e9, -1e9);
    expect(scene.diagram.nodes[1].x).toBe(100000);
    expect(scene.diagram.nodes[1].y).toBe(-100000);
  });
  it("refuses a node past the limit", () => {
    let scene = base();
    for (let i = 0; i < 59; i += 1) scene = addNodeAt(scene, 5000 + i * 200, 5000 + i * 200).scene;
    expect(scene.diagram.nodes).toHaveLength(60);
    expect(addNodeAt(scene, 0, 0).key).toBeNull();
  });
  it("makes the node and its connection in one step", () => {
    const { scene, key, edgeKey } = addNodeFrom(base(), "node-1", 400, 100);
    expect(key).toBe("node-2");
    expect(edgeKey).toBeTruthy();
    expect(scene.diagram.edges).toEqual([expect.objectContaining({ from: "node-1", to: "node-2" })]);
    expect(validateDiagram(scene.diagram).ok).toBe(true);
  });
  it("still adds the node when the starting node is gone", () => {
    const { scene, key, edgeKey } = addNodeFrom(base(), "ghost", 400, 100);
    expect(key).toBe("node-2");
    expect(edgeKey).toBeNull();
    expect(scene.diagram.edges).toEqual([]);
  });
});

describe("arrows that wrap to the next row", () => {
  const box = (x, y, w = 190, h = 60) => ({ x, y, w, h });
  it("names the way an arrow runs", () => {
    expect(routeOf({ x: 0, y: 0 }, { x: 280, y: 0 })).toBe("right");
    expect(routeOf({ x: 840, y: 180 }, { x: 560, y: 180 })).toBe("left");
    expect(routeOf({ x: 840, y: 0 }, { x: 840, y: 180 })).toBe("down");
    expect(routeOf({ x: 0, y: 0 }, { x: 0, y: 140 })).toBe("down");
    expect(routeOf({ x: 0, y: 300 }, { x: 0, y: 100 })).toBe("up");
    expect(routeOf({ x: 840, y: 0 }, { x: 0, y: 200 })).toBe("down");
    expect(runsSideways({ x: 0, y: 0 }, { x: 280, y: 0 })).toBe(true);
    expect(runsSideways({ x: 840, y: 180 }, { x: 560, y: 180 })).toBe(false);
  });
  it("gives each way its own connection points, and the default ones to a rightward arrow", () => {
    expect(edgeHandles({ x: 0, y: 0 }, { x: 280, y: 0 })).toEqual({});
    expect(edgeHandles({ x: 840, y: 180 }, { x: 560, y: 180 })).toEqual({ sourceHandle: "out-left", targetHandle: "in-right" });
    expect(edgeHandles({ x: 840, y: 0 }, { x: 840, y: 180 })).toEqual({ sourceHandle: "out-bottom", targetHandle: "in-top" });
    expect(edgeHandles({ x: 0, y: 300 }, { x: 0, y: 100 })).toEqual({ sourceHandle: "out-top", targetHandle: "in-bottom" });
  });
  it("draws a rightward arrow from the right side to the left side", () => {
    const arrow = arrowBetween(box(0, 0), box(280, 0));
    expect(arrow.direction).toBe("right");
    expect(arrow.d).toBe("M 190 30 L 280 30");
    expect(arrow.d.endsWith("280 30")).toBe(true);
  });
  it("draws a leftward arrow in a row that runs back, from the left side to the right side of the next box", () => {
    const arrow = arrowBetween(box(840, 180), box(560, 180));
    expect(arrow.direction).toBe("left");
    expect(arrow.d.startsWith("M 840 210")).toBe(true);
    expect(arrow.d.endsWith("750 210")).toBe(true);
  });
  it("draws a wrapped arrow from the bottom of one box to the top of the next", () => {
    const arrow = arrowBetween(box(840, 0), box(840, 180));
    expect(arrow.direction).toBe("down");
    expect(arrow.d.startsWith("M 935 60")).toBe(true);
    expect(arrow.d.endsWith("935 180")).toBe(true);
    expect(arrowBetween(box(0, 300), box(0, 100)).direction).toBe("up");
  });
  it("bends at right angles with rounded corners when the boxes are at different heights, and never draws a diagonal", () => {
    const arrow = arrowBetween(box(0, 0), box(280, 120));
    expect(arrow.d).toMatch(/^M 190 30 L 227 30 Q 235 30 235 38 L 235 142 Q 235 150 243 150 L 280 150$/);
    expect(arrow.mid).toEqual({ x: 235, y: 90 });
  });
  it("keeps a corner from eating more than half of a short side", () => {
    expect(elbowPath([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 6 }], 8)).toBe("M 0 0 L 7 0 Q 10 0 10 3 L 10 6");
  });
});
describe("attach points", () => {
  const box = (x, y, w = 190, h = 60) => ({ x, y, w, h });
  it("gives two arrows leaving the same side different points, ordered by where they go", () => {
    const boxes = new Map([["a", box(0, 0)], ["b", box(0, 200)], ["c", box(400, 200)]]);
    const slots = edgeSlots(boxes, [{ key: "e1", from: "a", to: "c" }, { key: "e2", from: "a", to: "b" }]);
    const first = arrowBetween(boxes.get("a"), boxes.get("b"), slots.get("e2"));
    const second = arrowBetween(boxes.get("a"), boxes.get("c"), slots.get("e1"));
    expect(first.d.split(" ").slice(0, 3).join(" ")).not.toBe(second.d.split(" ").slice(0, 3).join(" "));
  });
  it("also keeps an arrow going in apart from an arrow going out on the same side", () => {
    const boxes = new Map([["a", box(0, 0)], ["b", box(0, 200)], ["c", box(0, 400)]]);
    const slots = edgeSlots(boxes, [{ key: "e1", from: "a", to: "b" }, { key: "e2", from: "b", to: "a" }]);
    expect(slots.get("e1").in).not.toEqual(slots.get("e2").out);
    expect(slots.get("e1").out[1]).toBe(2);
  });
  it("leaves a single arrow in the middle of its side", () => {
    const boxes = new Map([["a", box(0, 0)], ["b", box(280, 0)]]);
    expect(edgeSlots(boxes, [{ key: "e", from: "a", to: "b" }]).get("e")).toEqual({ out: [0, 1], in: [0, 1] });
  });
  it("skips an edge to a box that is not there", () => {
    expect(edgeSlots(new Map([["a", box(0, 0)]]), [{ key: "e", from: "a", to: "x" }]).size).toBe(0);
  });
});
describe("arrows round the boxes in their way", () => {
  const box = (x, y, w = 190, h = 60) => ({ x, y, w, h });
  it("goes straight when nothing is in the way", () => {
    expect(arrowBetween(box(0, 0), box(280, 0), undefined, [box(0, 300)]).d).toBe("M 190 30 L 280 30");
  });
  it("goes round a box that sits in the path of a vertical arrow, and does not touch it", () => {
    const blocker = box(0, 180);
    const arrow = arrowBetween(box(0, 0), box(0, 360), undefined, [blocker]);
    const numbers = arrow.d.match(/-?\d+(?:\.\d+)?/g).map(Number);
    const xs = numbers.filter((_, i) => i % 2 === 0);
    // The route reaches a column outside the blocker (x below 0 or above 190), so no segment crosses it.
    expect(xs.some((x) => x < -6 || x > 196)).toBe(true);
  });
  it("goes round a box in the path of a sideways arrow", () => {
    const arrow = arrowBetween(box(0, 0), box(600, 0), undefined, [box(300, 0)]);
    const ys = arrow.d.match(/-?\d+(?:\.\d+)?/g).map(Number).filter((_, i) => i % 2 === 1);
    expect(ys.some((y) => y < -6 || y > 66)).toBe(true);
  });
  it("keeps the plain route when no way round is clear", () => {
    const wall = [box(-2000, 100, 4000, 40)];
    const arrow = arrowBetween(box(0, 0), box(0, 300), undefined, wall);
    expect(arrow.d.startsWith("M 95 60")).toBe(true);
  });
});
describe("the focal box", () => {
  const nodes = ["a", "b", "c", "d", "e"].map((key) => ({ key }));
  const edge = (from, to) => ({ key: from + to, from, to });
  it("is the box with the most connections when it has three or more", () => {
    expect(focalKeys({ nodes, edges: [edge("a", "b"), edge("a", "c"), edge("d", "a"), edge("c", "e")] })).toEqual(["a"]);
  });
  it("is nothing for a plain chain, where no box stands out", () => {
    expect(focalKeys({ nodes, edges: [edge("a", "b"), edge("b", "c"), edge("c", "d"), edge("d", "e")] })).toEqual([]);
  });
  it("is nothing when three or more boxes tie, so the accent never goes on everything", () => {
    expect(focalKeys({ nodes: nodes.slice(0, 4), edges: [edge("a", "b"), edge("a", "c"), edge("a", "d"), edge("b", "c"), edge("b", "d"), edge("c", "d")] })).toEqual([]);
  });
  it("copes with no diagram", () => {
    expect(focalKeys(null)).toEqual([]);
  });
});
