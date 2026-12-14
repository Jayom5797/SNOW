import { describe, expect, it } from "vitest";
import { describeStep, elapsedText, phaseOf, recentActivity } from "./agentProgress.js";

const tool = (id, name, input = {}, extra = {}) => ({ id, kind: "tool", tool: name, input: JSON.stringify(input), ...extra });

describe("describeStep", () => {
  it("says what each tool did in plain words", () => {
    expect(describeStep(tool(1, "read_file_range", { path: "app/main.py", start_line: 1, end_line: 40 }))).toBe("Read app/main.py, lines 1 to 40");
    expect(describeStep(tool(2, "list_files", { prefix: "app/" }))).toBe("Looked through the files in app/");
    expect(describeStep(tool(3, "search_symbols", { query: "upload" }))).toBe('Searched for "upload" in the code');
    expect(describeStep(tool(4, "get_symbol_links", { qualified_name: "app.upload" }))).toBe("Followed what app.upload calls");
    expect(describeStep(tool(5, "propose_storyboard"))).toBe("Wrote the scenes");
  });
  it("says so when a step did not work, and skips model turns and bad input", () => {
    expect(describeStep(tool(1, "read_file_range", { path: "x.py" }, { is_error: true }))).toBe("Read x.py (did not work, trying another way)");
  });
  it("calls a refused proposal the checks sending it back, not a failure", () => {
    expect(describeStep(tool(2, "propose_storyboard", {}, { is_error: true }))).toBe("Wrote the scenes (the checks sent it back, so it is fixing it)");
    expect(describeStep(tool(3, "propose_diagram", {}, { is_error: true }))).toBe("Drew a diagram (the checks sent it back, so it is fixing it)");
  });
  it("skips model turns and bad input", () => {
    expect(describeStep({ id: 2, kind: "model" })).toBeNull();
    expect(describeStep({ id: 3, kind: "tool", tool: "list_files", input: "not json" })).toBe("Looked through the files");
  });
});

describe("recentActivity and phaseOf", () => {
  const steps = [tool(1, "list_files"), { id: 2, kind: "model" }, tool(3, "read_file_range", { path: "a.py" }), tool(4, "read_file_range", { path: "b.py" }), tool(5, "search_symbols", { query: "run" }), tool(6, "read_file_range", { path: "c.py" })];
  it("keeps the last few things done, newest last", () => {
    expect(recentActivity(steps, 3).map((item) => item.id)).toEqual([4, 5, 6]);
  });
  it("picks the orb and heading from the last tool", () => {
    expect(phaseOf([])).toEqual({ orb: "connecting", heading: "Getting started" });
    expect(phaseOf(steps).orb).toBe("working");
    expect(phaseOf([tool(1, "search_symbols")]).orb).toBe("searching");
    expect(phaseOf([tool(1, "get_symbol_links")]).orb).toBe("weaving");
    expect(phaseOf([tool(1, "propose_storyboard")]).orb).toBe("composing");
  });
});

describe("elapsedText", () => {
  it("counts minutes and seconds since the start", () => {
    const start = "2026-12-12T10:00:00.000Z";
    expect(elapsedText(start, Date.parse(start) + 42000)).toBe("0:42");
    expect(elapsedText(start, Date.parse(start) + 125000)).toBe("2:05");
    expect(elapsedText("nonsense")).toBe("");
  });
});
