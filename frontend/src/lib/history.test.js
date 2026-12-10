import { describe, expect, it } from "vitest";
import { createHistory, isTextTarget, restoreTour } from "./history.js";

const clock = (start = 0) => {
  let t = start;
  return { now: () => t, tick: (ms) => (t += ms) };
};

describe("createHistory", () => {
  it("goes back and forward", () => {
    const h = createHistory();
    h.record("one");
    h.record("two");
    expect(h.undo("three")).toBe("two");
    expect(h.undo("two")).toBe("one");
    expect(h.undo("one")).toBeNull();
    expect(h.redo("one")).toBe("two");
    expect(h.redo("two")).toBe("three");
    expect(h.redo("three")).toBeNull();
  });
  it("forgets the redo steps after a new edit", () => {
    const h = createHistory();
    h.record("one");
    h.undo("two");
    expect(h.canRedo()).toBe(true);
    h.record("one");
    expect(h.canRedo()).toBe(false);
  });
  it("merges quick edits in one group into a single step", () => {
    const c = clock();
    const h = createHistory({ now: c.now });
    h.record("a", "title");
    c.tick(300);
    h.record("ab", "title");
    c.tick(300);
    h.record("abc", "title");
    expect(h.undo("abcd")).toBe("a");
    expect(h.canUndo()).toBe(false);
  });
  it("starts a new step after a pause, for another group, or with no group", () => {
    const c = clock();
    const h = createHistory({ now: c.now, coalesceMs: 1000 });
    h.record("a", "title");
    c.tick(2000);
    h.record("b", "title");
    h.record("c", "notes");
    h.record("d");
    h.record("e");
    expect(h.undo("f")).toBe("e");
    expect(h.undo("e")).toBe("d");
    expect(h.undo("d")).toBe("c");
    expect(h.undo("c")).toBe("b");
    expect(h.undo("b")).toBe("a");
  });
  it("keeps at most `limit` steps", () => {
    const h = createHistory({ limit: 3 });
    for (let i = 0; i < 10; i += 1) h.record(i);
    expect([h.undo("x"), h.undo(0), h.undo(0), h.undo(0)]).toEqual([9, 8, 7, null]);
  });
  it("does not merge after an undo", () => {
    const c = clock();
    const h = createHistory({ now: c.now });
    h.record("a", "g");
    h.undo("b");
    h.record("a", "g");
    expect(h.canUndo()).toBe(true);
  });
  it("clears", () => {
    const h = createHistory();
    h.record("a");
    h.undo("b");
    h.clear();
    expect([h.canUndo(), h.canRedo()]).toEqual([false, false]);
  });
});

describe("restoreTour", () => {
  const r1 = { id: "r1", duration_ms: 5000 };
  const r2 = { id: "r2", duration_ms: 7000 };
  const s = (key, recording, extra = {}) => ({ key, title: key, notes: "", recording, diagram_id: null, highlights: [], ...extra });
  it("brings back an earlier title but keeps the recording that exists now", () => {
    const target = { schema: 2, scenes: [s("a", r1, { title: "Old", trim: { start_ms: 0, end_ms: 2000 }, highlights: [{ at_ms: 100, nodes: [], edges: [] }] })] };
    const current = { schema: 2, scenes: [s("a", r2, { title: "New" })] };
    const result = restoreTour(target, current);
    expect(result.scenes[0].title).toBe("Old");
    expect(result.scenes[0].recording).toEqual(r2);
    expect(result.scenes[0]).not.toHaveProperty("trim");
    expect(result.scenes[0].highlights).toEqual([]);
  });
  it("keeps the current recording after it was removed", () => {
    const result = restoreTour({ schema: 2, scenes: [s("a", r1)] }, { schema: 2, scenes: [s("a", null)] });
    expect(result.scenes[0].recording).toBeNull();
  });
  it("leaves scenes alone when the recording is the same, trim included", () => {
    const target = { schema: 2, scenes: [s("a", r1, { trim: { start_ms: 0, end_ms: 2000 } })] };
    expect(restoreTour(target, { schema: 2, scenes: [s("a", r1)] })).toEqual(target);
  });
  it("brings back a deleted scene as it was", () => {
    const target = { schema: 2, scenes: [s("a", r1), s("b", r2)] };
    expect(restoreTour(target, { schema: 2, scenes: [s("a", r1)] })).toEqual(target);
  });
});

describe("isTextTarget", () => {
  it("is true for fields and editable elements only", () => {
    expect(isTextTarget({ tagName: "INPUT" })).toBe(true);
    expect(isTextTarget({ tagName: "TEXTAREA" })).toBe(true);
    expect(isTextTarget({ tagName: "DIV", isContentEditable: true })).toBe(true);
    expect(isTextTarget({ tagName: "BUTTON" })).toBe(false);
    expect(isTextTarget(null)).toBe(false);
  });
});
describe("restoreTour with cuts", () => {
  const r1 = { id: "r1", duration_ms: 5000 };
  const r2 = { id: "r2", duration_ms: 7000 };
  const s = (recording, extra = {}) => ({ key: "a", title: "a", notes: "", recording, diagram_id: null, highlights: [], ...extra });
  it("keeps the current cuts when the recording is not the one the earlier version had", () => {
    const result = restoreTour({ schema: 2, scenes: [s(r1, { cuts: [{ start_ms: 0, end_ms: 500 }] })] }, { schema: 2, scenes: [s(r2, { cuts: [{ start_ms: 100, end_ms: 400 }] })] });
    expect(result.scenes[0].cuts).toEqual([{ start_ms: 100, end_ms: 400 }]);
    const none = restoreTour({ schema: 2, scenes: [s(r1, { cuts: [{ start_ms: 0, end_ms: 500 }] })] }, { schema: 2, scenes: [s(r2)] });
    expect(none.scenes[0]).not.toHaveProperty("cuts");
  });
  it("brings back earlier cuts of the same recording", () => {
    const earlier = { schema: 2, scenes: [s(r1, { cuts: [{ start_ms: 0, end_ms: 500 }] })] };
    expect(restoreTour(earlier, { schema: 2, scenes: [s(r1)] })).toEqual(earlier);
  });
});
