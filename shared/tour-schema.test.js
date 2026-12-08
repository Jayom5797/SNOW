import { describe, expect, it } from "vitest";
import { TOUR_LIMITS, emptyScene, emptyTour, nextKey, validateReferences, validateTour } from "./tour-schema.js";

const node = (key, extra = {}) => ({ key, label: `Node ${key}`, x: 10, y: 20, references: [], ...extra });
const tourWith = (scene) => ({ schema: 1, scenes: [{ ...emptyScene("s1", "Scene one"), ...scene }] });
const messages = (content) => validateTour(content).errors.map((error) => `${error.path}: ${error.message}`);

describe("validateTour", () => {
  it("accepts an empty tour and an empty scene", () => {
    expect(validateTour(emptyTour())).toEqual({ ok: true, errors: [] });
    expect(validateTour(tourWith({})).ok).toBe(true);
  });

  it("accepts a full scene: nodes with references, edges, a recording and timed highlights", () => {
    const content = tourWith({
      notes: "Start here.",
      recording: { id: "0a1b2c3d-0000-4000-8000-000000000000" },
      diagram: {
        nodes: [
          node("api", { references: [{ path: "app/main.py", start_line: 11, end_line: 19, symbol: "app.main.app" }] }),
          node("db", { x: -5.5 }),
        ],
        edges: [{ key: "e1", from: "api", to: "db", label: "reads" }],
      },
      highlights: [
        { at_ms: 0, nodes: ["api"], edges: [] },
        { at_ms: 4200, nodes: ["db"], edges: ["e1"] },
      ],
    });
    expect(validateTour(content)).toEqual({ ok: true, errors: [] });
  });

  it("rejects things that are not tours", () => {
    for (const bad of [null, undefined, 5, "text", [], { scenes: [] }, { schema: 2, scenes: [] }, { schema: 1 }, { schema: 1, scenes: {} }]) {
      expect(validateTour(bad).ok, JSON.stringify(bad)).toBe(false);
    }
  });

  it("rejects unknown properties instead of keeping them", () => {
    expect(messages({ schema: 1, scenes: [], extra: 1 })).toEqual([`.extra: "extra" is not part of the tour format.`]);
    expect(messages(tourWith({ colour: "red" }))[0]).toMatch(/"colour" is not part of the tour format/);
    expect(messages(tourWith({ diagram: { nodes: [node("a", { shape: "box" })], edges: [] } }))[0]).toMatch(/"shape"/);
  });

  it("requires titles and labels, and caps their length", () => {
    expect(messages(tourWith({ title: "   " }))).toContain("scenes[0].title: A scene title can't be empty.");
    expect(messages(tourWith({ title: "x".repeat(TOUR_LIMITS.titleLength + 1) }))[0]).toMatch(/120 characters or fewer/);
    expect(messages(tourWith({ diagram: { nodes: [node("a", { label: "" })], edges: [] } }))[0]).toMatch(/label can't be empty/);
    expect(messages(tourWith({ notes: "n".repeat(TOUR_LIMITS.notesLength + 1) }))[0]).toMatch(/2000 characters or fewer/);
  });

  it("requires well-formed, unique keys", () => {
    expect(validateTour({ schema: 1, scenes: [emptyScene("a", "A"), emptyScene("a", "B")] }).errors[0].message).toMatch(/"a" is used twice/);
    for (const key of ["", "Has Space", "UPPER", "-lead", "x".repeat(41), 5, null]) {
      expect(validateTour({ schema: 1, scenes: [emptyScene(key, "A")] }).ok, String(key)).toBe(false);
    }
    expect(messages(tourWith({ diagram: { nodes: [node("a"), node("a")], edges: [] } }))[0]).toMatch(/node key "a" is used twice/);
  });

  it("keeps edges and highlights pointing at things that exist in the same scene", () => {
    const diagram = { nodes: [node("a")], edges: [{ key: "e1", from: "a", to: "missing" }] };
    expect(messages(tourWith({ diagram }))[0]).toMatch(/"to" must be the key of a node/);
    const withHighlight = (highlights) => tourWith({ diagram: { nodes: [node("a")], edges: [] }, highlights });
    expect(messages(withHighlight([{ at_ms: 0, nodes: ["nope"], edges: [] }]))[0]).toMatch(/"nope" is not a node in this scene/);
    expect(messages(withHighlight([{ at_ms: 0, nodes: [], edges: ["e9"] }]))[0]).toMatch(/"e9" is not an edge in this scene/);
  });

  it("checks node positions", () => {
    for (const x of [NaN, Infinity, "1", null, TOUR_LIMITS.coordinate + 1]) {
      expect(validateTour(tourWith({ diagram: { nodes: [node("a", { x })], edges: [] } })).ok, String(x)).toBe(false);
    }
  });

  it("checks code reference shape", () => {
    const withRef = (ref) => tourWith({ diagram: { nodes: [node("a", { references: [ref] })], edges: [] } });
    expect(validateTour(withRef({ path: "a.py", start_line: 1, end_line: 1 })).ok).toBe(true);
    expect(messages(withRef({ path: "a.py", start_line: 5, end_line: 2 }))[0]).toMatch(/can't come before/);
    expect(messages(withRef({ path: "a.py", start_line: 0, end_line: 2 }))[0]).toMatch(/first line/);
    expect(messages(withRef({ path: "a.py", start_line: 1.5, end_line: 2 }))[0]).toMatch(/first line/);
    expect(messages(withRef({ path: "", start_line: 1, end_line: 2 }))[0]).toMatch(/file path can't be empty/);
    expect(messages(withRef({ path: "a.py", start_line: 1, end_line: 2, snapshot: "x" }))[0]).toMatch(/"snapshot" is not part/);
  });

  it("enforces the size limits", () => {
    const many = (count, make) => Array.from({ length: count }, (_, i) => make(i));
    expect(messages({ schema: 1, scenes: many(TOUR_LIMITS.maxScenes + 1, (i) => emptyScene(`s${i}`, "S")) })[0]).toMatch(/at most 30 scenes/);
    expect(messages(tourWith({ diagram: { nodes: many(TOUR_LIMITS.maxNodesPerScene + 1, (i) => node(`n${i}`)), edges: [] } }))[0]).toMatch(/at most 60 nodes/);
    expect(messages(tourWith({ diagram: { nodes: [node("a", { references: many(11, (i) => ({ path: "a", start_line: 1, end_line: i + 1 })) })], edges: [] } }))[0]).toMatch(/at most 10 code references/);
  });

  it("checks highlight times: whole milliseconds, in order, within a 5 minute scene", () => {
    const withTimes = (...times) => tourWith({ diagram: { nodes: [node("a")], edges: [] }, highlights: times.map((at_ms) => ({ at_ms, nodes: ["a"], edges: [] })) });
    expect(validateTour(withTimes(0, 1000, 1000, 299999)).ok).toBe(true);
    expect(messages(withTimes(2000, 1000))[0]).toMatch(/time order/);
    for (const bad of [-1, 1.5, TOUR_LIMITS.maxSceneMs + 1, "3"]) expect(validateTour(withTimes(bad)).ok, String(bad)).toBe(false);
  });

  it("checks the recording id", () => {
    expect(validateTour(tourWith({ recording: null })).ok).toBe(true);
    expect(validateTour(tourWith({ recording: { id: "not-a-uuid" } })).ok).toBe(false);
    expect(validateTour(tourWith({ recording: "abc" })).ok).toBe(false);
  });

  it("reports every problem, each with a path", () => {
    const errors = validateTour({ schema: 1, scenes: [{ key: "A", title: "", diagram: { nodes: [], edges: [] } }] }).errors;
    expect(errors.map((error) => error.path)).toEqual(["scenes[0].key", "scenes[0].title"]);
  });
});

describe("validateReferences", () => {
  const files = new Map([
    ["app/main.py", { line_count: 30, language: "python" }],
    ["logo.png", { line_count: 0, language: "image" }],
  ]);
  const withRef = (ref) => tourWith({ diagram: { nodes: [node("a", { references: [ref] })], edges: [] } });

  it("accepts references that exist in the snapshot", () => {
    expect(validateReferences(withRef({ path: "app/main.py", start_line: 1, end_line: 30 }), files)).toEqual({ ok: true, errors: [] });
  });

  it("rejects a missing file, a range past the end, and an image", () => {
    expect(validateReferences(withRef({ path: "nope.py", start_line: 1, end_line: 2 }), files).errors[0].message).toMatch(/isn't in this tour's imported commit/);
    expect(validateReferences(withRef({ path: "app/main.py", start_line: 25, end_line: 31 }), files).errors[0].message).toMatch(/30 lines, so lines 25 to 31 don't exist/);
    expect(validateReferences(withRef({ path: "logo.png", start_line: 1, end_line: 1 }), files).errors[0].message).toMatch(/is an image/);
  });

  it("names where each bad reference is", () => {
    const content = tourWith({ diagram: { nodes: [node("a", { references: [{ path: "app/main.py", start_line: 1, end_line: 2 }, { path: "x.py", start_line: 1, end_line: 2 }] })], edges: [] } });
    expect(validateReferences(content, files).errors[0].path).toBe("scenes[0].diagram.nodes[0].references[1]");
  });
});

describe("nextKey", () => {
  it("picks the smallest unused number", () => {
    expect(nextKey("scene", [])).toBe("scene-1");
    expect(nextKey("scene", ["scene-1", "scene-3"])).toBe("scene-2");
  });
});
