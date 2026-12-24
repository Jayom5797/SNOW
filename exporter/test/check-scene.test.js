import { describe, expect, it } from "vitest";
import { JAIL_FLAGS, PROBE_PREFIX, judgedFrames, layoutProblemsOf, parseProbeLine } from "../src/check-scene.mjs";
import { handler } from "../src/check-lambda.mjs";

describe("judgedFrames", () => {
  it("judges 80 percent of the scene and its last frame", () => {
    expect(judgedFrames(300)).toEqual([240, 299]);
    expect(judgedFrames(150)).toEqual([120, 149]);
  });
  it("copes with a very short scene", () => {
    expect(judgedFrames(1)).toEqual([0]);
  });
});

describe("parseProbeLine", () => {
  const report = { items: [], blocks: [] };
  it("reads a probe line", () => {
    expect(parseProbeLine(`${PROBE_PREFIX}240:${JSON.stringify(report)}`)).toEqual({ frame: 240, report });
  });
  it("ignores any other console line", () => {
    expect(parseProbeLine("hello")).toBeNull();
    expect(parseProbeLine(undefined)).toBeNull();
    expect(parseProbeLine(`${PROBE_PREFIX}nonsense`)).toBeNull();
    expect(parseProbeLine(`${PROBE_PREFIX}12:{broken`)).toBeNull();
  });
});

describe("layoutProblemsOf", () => {
  const hero = { text: "Glioma", x: 200, y: 200, w: 600, h: 140, font: 120, opacity: 1, block: null };
  const panel = { id: 1, kind: "panel", x: 110, y: 100, w: 1700, h: 884, opacity: 1 };
  it("says the scene drew nothing when no frame was measured", () => {
    expect(layoutProblemsOf({}, 300)).toEqual(["The layout could not be measured (the scene drew nothing)."]);
  });
  it("judges both frames and lists each problem once", () => {
    const bad = { items: [hero, { text: "tiny", x: 300, y: 600, w: 100, h: 20, font: 12, opacity: 1, block: null }], blocks: [panel] };
    const problems = layoutProblemsOf({ 240: bad, 299: bad }, 300);
    expect(problems.filter((problem) => /tiny/.test(problem))).toHaveLength(1);
  });
  it("is empty for a good scene", () => {
    expect(layoutProblemsOf({ 240: { items: [hero], blocks: [panel] }, 299: { items: [hero], blocks: [panel] } }, 300)).toEqual([]);
  });
  it("caps the number of problems", () => {
    const many = { items: Array.from({ length: 20 }, (_, i) => ({ text: `t${i}`, x: 200, y: 200 + i, w: 20, h: 20, font: 10, opacity: 1, block: null })), blocks: [] };
    expect(layoutProblemsOf({ 240: many, 299: many }, 300, 3).length).toBeLessThanOrEqual(3);
  });
});

describe("the jail", () => {
  it("sends every non-local address to a proxy that is not there", () => {
    expect(JAIL_FLAGS["proxy-server"]).toBe("http://127.0.0.1:9");
    expect(JAIL_FLAGS["proxy-bypass-list"]).toBe("127.0.0.1;localhost");
  });
});

describe("the checker Lambda refuses a bad request without calling a browser", () => {
  it("refuses a missing, empty or huge file", async () => {
    for (const code of [undefined, "", 42, "x".repeat(40001)]) {
      const answer = await handler({ code });
      expect(answer.ok).toBe(false);
      expect(answer.stage).toBe("refused");
    }
  });
  it("refuses facts that are too large", async () => {
    const answer = await handler({ code: "export const Scene = 1;", facts: { big: "x".repeat(70000) } });
    expect(answer).toMatchObject({ ok: false, stage: "refused" });
  });
});
