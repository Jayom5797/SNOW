import { describe, expect, it } from "vitest";
import { MIN_SIZE, clampRect, defaultRect, loadInspectorState, nodesWithCode, referencesFor, saveInspectorState, scrollTarget, stepIndex } from "./inspector.js";

const viewport = { width: 1280, height: 800 };
const memory = () => {
  const data = new Map();
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
};

describe("windows", () => {
  it("starts bottom right and inside the screen", () => {
    const rect = defaultRect(viewport);
    expect(rect.x + rect.width).toBeLessThanOrEqual(viewport.width);
    expect(rect.y + rect.height).toBeLessThanOrEqual(viewport.height);
    expect(rect.width).toBeGreaterThanOrEqual(MIN_SIZE.width);
  });
  it("keeps a dragged window on screen", () => {
    expect(clampRect({ x: -50, y: -10, width: 400, height: 300 }, viewport)).toEqual({ x: 0, y: 0, width: 400, height: 300 });
    expect(clampRect({ x: 5000, y: 5000, width: 400, height: 300 }, viewport)).toEqual({ x: 880, y: 500, width: 400, height: 300 });
  });
  it("never lets a window shrink below the minimum or grow past the screen", () => {
    const small = clampRect({ x: 0, y: 0, width: 10, height: 10 }, viewport);
    expect([small.width, small.height]).toEqual([MIN_SIZE.width, MIN_SIZE.height]);
    const big = clampRect({ x: 0, y: 0, width: 9999, height: 9999 }, viewport);
    expect([big.width, big.height]).toEqual([1280, 800]);
  });
});

describe("references", () => {
  const diagram = {
    nodes: [
      { key: "a", label: "Upload API", references: [{ path: "app/main.py", start_line: 3, end_line: 5, symbol: "upload" }, { path: "app/util.py", start_line: 1, end_line: 2 }] },
      { key: "b", label: "Cleaner", references: [] },
      { key: "c", label: "Report", references: [{ path: "app/report.py", start_line: 10, end_line: 20 }] },
    ],
  };
  it("collects references of the chosen nodes in diagram order, tagged with the node", () => {
    const list = referencesFor(diagram, ["c", "a"]);
    expect(list.map((item) => `${item.nodeLabel}:${item.path}`)).toEqual(["Upload API:app/main.py", "Upload API:app/util.py", "Report:app/report.py"]);
    expect(list[0]).toMatchObject({ nodeKey: "a", symbol: "upload" });
  });
  it("answers empty for no nodes or an unknown diagram", () => {
    expect(referencesFor(diagram, [])).toEqual([]);
    expect(referencesFor(null, ["a"])).toEqual([]);
  });
  it("lists the nodes that have code, with counts", () => {
    expect(nodesWithCode(diagram)).toEqual([{ key: "a", label: "Upload API", count: 2 }, { key: "c", label: "Report", count: 1 }]);
  });
  it("steps through references and wraps around", () => {
    expect([stepIndex(0, 3, 1), stepIndex(2, 3, 1), stepIndex(0, 3, -1), stepIndex(0, 0, 1)]).toEqual([1, 0, 2, 0]);
  });
  it("scrolls to a few lines above the range", () => {
    expect([scrollTarget(1), scrollTarget(3), scrollTarget(40)]).toEqual([1, 1, 37]);
  });
});

describe("remembering", () => {
  it("round trips the mode, the window and the last reference per tour", () => {
    const storage = memory();
    saveInspectorState(storage, "t1", { mode: "floating", rect: { x: 1, y: 2, width: 400, height: 300 }, last: { path: "a.py", start_line: 3, end_line: 5, nodeKey: "a" } });
    saveInspectorState(storage, "t2", { mode: "maximized", rect: null, last: null });
    expect(loadInspectorState(storage, "t1")).toEqual({ mode: "floating", rect: { x: 1, y: 2, width: 400, height: 300 }, last: { path: "a.py", start_line: 3, end_line: 5, nodeKey: "a" } });
    expect(loadInspectorState(storage, "t2").mode).toBe("maximized");
  });
  it("starts docked when nothing is stored, or the stored value is broken", () => {
    expect(loadInspectorState(memory(), "t1")).toEqual({ mode: "docked", rect: null, last: null });
    const broken = { getItem: () => "{not json", setItem: () => {} };
    expect(loadInspectorState(broken, "t1").mode).toBe("docked");
    const odd = memory();
    odd.setItem("codetrail.inspector", JSON.stringify({ t1: { mode: "sideways", rect: { x: "a" }, last: { path: 5 } } }));
    expect(loadInspectorState(odd, "t1")).toEqual({ mode: "docked", rect: null, last: null });
  });
  it("does not throw when storage refuses to write", () => {
    expect(() => saveInspectorState({ getItem: () => null, setItem: () => { throw new Error("full"); } }, "t1", { mode: "docked" })).not.toThrow();
  });
});
