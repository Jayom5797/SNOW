import { describe, expect, it } from "vitest";
import { DEFAULT_PRESENTER, TOUR_LIMITS, emptyScene, emptyTour, nextKey, presenterFor, validateDiagram, validateReferences, validateTour } from "./tour-schema.js";

const node = (key, extra = {}) => ({ key, label: `Node ${key}`, x: 10, y: 20, references: [], ...extra });
const ID = "5b1f0d6e-0000-4000-8000-000000000001";
const tourWith = (scene) => ({ schema: 2, scenes: [{ ...emptyScene("s1", "Scene one"), ...scene }] });
const messages = (content, options) => validateTour(content, options).errors.map((error) => `${error.path}: ${error.message}`);
const diagramMessages = (diagram) => validateDiagram(diagram).errors.map((error) => `${error.path}: ${error.message}`);
const diagramWith = (nodes, edges = []) => ({ nodes, edges });

describe("validateTour", () => {
  it("accepts an empty tour and an empty scene", () => {
    expect(validateTour(emptyTour())).toEqual({ ok: true, errors: [] });
    expect(validateTour(tourWith({})).ok).toBe(true);
  });

  it("accepts a full scene: a library diagram, a recording and timed highlights", () => {
    const library = new Map([[ID, diagramWith([node("api"), node("db")], [{ key: "e1", from: "api", to: "db", label: "reads" }])]]);
    const content = tourWith({
      notes: "Start here.",
      recording: { id: "0a1b2c3d-0000-4000-8000-000000000000" },
      diagram_id: ID,
      highlights: [
        { at_ms: 0, nodes: ["api"], edges: [] },
        { at_ms: 4200, nodes: ["db"], edges: ["e1"] },
      ],
    });
    expect(validateTour(content, { diagrams: library })).toEqual({ ok: true, errors: [] });
    expect(validateTour(content).ok).toBe(true);
  });

  it("rejects things that are not tours", () => {
    for (const bad of [null, undefined, 5, "text", [], { scenes: [] }, { schema: 1, scenes: [] }, { schema: 2 }, { schema: 2, scenes: {} }]) {
      expect(validateTour(bad).ok, JSON.stringify(bad)).toBe(false);
    }
  });

  it("rejects unknown properties, including the old embedded diagram", () => {
    expect(messages({ schema: 2, scenes: [], extra: 1 })).toEqual([`.extra: "extra" is not part of the tour format.`]);
    expect(messages(tourWith({ colour: "red" }))[0]).toMatch(/"colour" is not part of the tour format/);
    expect(messages(tourWith({ diagram: { nodes: [], edges: [] } }))[0]).toMatch(/"diagram" is not part of the tour format/);
  });

  it("requires titles, and caps their length", () => {
    expect(messages(tourWith({ title: "   " }))).toContain("scenes[0].title: A scene title can't be empty.");
    expect(messages(tourWith({ title: "x".repeat(TOUR_LIMITS.titleLength + 1) }))[0]).toMatch(/120 characters or fewer/);
    expect(messages(tourWith({ notes: "n".repeat(TOUR_LIMITS.notesLength + 1) }))[0]).toMatch(/2000 characters or fewer/);
  });

  it("requires well-formed, unique scene keys", () => {
    expect(validateTour({ schema: 2, scenes: [emptyScene("a", "A"), emptyScene("a", "B")] }).errors[0].message).toMatch(/"a" is used twice/);
    for (const key of ["", "Has Space", "UPPER", "-lead", "x".repeat(41), 5, null]) {
      expect(validateTour({ schema: 2, scenes: [emptyScene(key, "A")] }).ok, String(key)).toBe(false);
    }
  });

  it("checks the diagram id", () => {
    expect(validateTour(tourWith({ diagram_id: null })).ok).toBe(true);
    for (const bad of ["abc", 5, {}]) expect(validateTour(tourWith({ diagram_id: bad })).ok, String(bad)).toBe(false);
    expect(messages(tourWith({ diagram_id: ID }), { diagrams: new Map() })[0]).toMatch(/not found in your library/);
  });

  it("checks highlights against the scene's diagram when the library is given", () => {
    const library = new Map([[ID, diagramWith([node("a")])]]);
    const withHighlight = (highlights, diagram_id = ID) => tourWith({ diagram_id, highlights });
    expect(messages(withHighlight([{ at_ms: 0, nodes: ["nope"], edges: [] }]), { diagrams: library })[0]).toMatch(/"nope" is not a node in this scene/);
    expect(messages(withHighlight([{ at_ms: 0, nodes: [], edges: ["e9"] }]), { diagrams: library })[0]).toMatch(/"e9" is not an edge in this scene/);
    // Without a library the keys can't be checked, but with no diagram at all nothing can be highlighted.
    expect(validateTour(withHighlight([{ at_ms: 0, nodes: ["nope"], edges: [] }])).ok).toBe(true);
    expect(messages(withHighlight([{ at_ms: 0, nodes: ["a"], edges: [] }], null))[0]).toMatch(/not a node in this scene/);
  });

  it("enforces the scene limit", () => {
    const scenes = Array.from({ length: TOUR_LIMITS.maxScenes + 1 }, (_, i) => emptyScene(`s${i}`, "S"));
    expect(messages({ schema: 2, scenes })[0]).toMatch(/at most 30 scenes/);
  });

  it("checks highlight times: whole milliseconds, in order, within a 5 minute scene", () => {
    const library = new Map([[ID, diagramWith([node("a")])]]);
    const withTimes = (...times) => tourWith({ diagram_id: ID, highlights: times.map((at_ms) => ({ at_ms, nodes: ["a"], edges: [] })) });
    expect(validateTour(withTimes(0, 1000, 1000, 299999), { diagrams: library }).ok).toBe(true);
    expect(messages(withTimes(2000, 1000), { diagrams: library })[0]).toMatch(/time order/);
    for (const bad of [-1, 1.5, TOUR_LIMITS.maxSceneMs + 1, "3"]) expect(validateTour(withTimes(bad), { diagrams: library }).ok, String(bad)).toBe(false);
  });

  it("checks the recording id", () => {
    expect(validateTour(tourWith({ recording: null })).ok).toBe(true);
    expect(validateTour(tourWith({ recording: { id: "not-a-uuid" } })).ok).toBe(false);
    expect(validateTour(tourWith({ recording: "abc" })).ok).toBe(false);
  });

  it("reports every problem, each with a path", () => {
    const errors = validateTour({ schema: 2, scenes: [{ key: "A", title: "", diagram_id: null }] }).errors;
    expect(errors.map((error) => error.path)).toEqual(["scenes[0].key", "scenes[0].title"]);
  });
});

describe("recordings, confirmation and the face layout", () => {
  const RID = "0a1b2c3d-0000-4000-8000-000000000000";
  const layout = { shape: "rounded", corner: "top-left", size: "small", mirror: false };
  it("accepts a camera recording with its length and kind", () => {
    expect(validateTour(tourWith({ recording: { id: RID, duration_ms: 61000, kind: "video" } })).ok).toBe(true);
    expect(validateTour(tourWith({ recording: { id: RID } })).ok).toBe(true);
  });
  it("rejects a bad length or kind", () => {
    expect(validateTour(tourWith({ recording: { id: RID, duration_ms: -1 } })).ok).toBe(false);
    expect(validateTour(tourWith({ recording: { id: RID, duration_ms: TOUR_LIMITS.maxSceneMs + 1 } })).ok).toBe(false);
    expect(validateTour(tourWith({ recording: { id: RID, kind: "film" } })).ok).toBe(false);
    expect(validateTour(tourWith({ recording: { id: RID, size: 3 } })).ok).toBe(false);
  });
  it("accepts a confirmed revision of null or a positive whole number only", () => {
    for (const ok of [null, 1, 12]) expect(validateTour(tourWith({ confirmed_revision: ok })).ok, String(ok)).toBe(true);
    for (const bad of [0, -1, 1.5, "2"]) expect(validateTour(tourWith({ confirmed_revision: bad })).ok, String(bad)).toBe(false);
  });
  it("accepts a face layout on the tour and on a scene", () => {
    expect(validateTour({ ...tourWith({ presenter: layout }), presenter: DEFAULT_PRESENTER }).ok).toBe(true);
  });
  it("rejects a face layout with an unknown shape, corner, size, or a missing mirror", () => {
    for (const bad of [{ ...layout, shape: "star" }, { ...layout, corner: "middle" }, { ...layout, size: "huge" }, { shape: "round", corner: "side", size: "small" }, { ...layout, extra: 1 }, "round"]) {
      expect(validateTour(tourWith({ presenter: bad })).ok, JSON.stringify(bad)).toBe(false);
    }
    expect(validateTour({ ...emptyTour(), presenter: { ...layout, shape: "star" } }).ok).toBe(false);
  });
  it("picks the scene's layout, else the tour's, else the default", () => {
    expect(presenterFor({ presenter: layout }, { presenter: { ...layout, corner: "side" } }).corner).toBe("side");
    expect(presenterFor({ presenter: layout }, {})).toEqual(layout);
    expect(presenterFor({}, {})).toEqual(DEFAULT_PRESENTER);
  });
});

describe("validateDiagram", () => {
  it("accepts an empty diagram and a full one, and returns the keys it found", () => {
    expect(validateDiagram({ nodes: [], edges: [] }).ok).toBe(true);
    const result = validateDiagram(diagramWith([node("api", { references: [{ path: "app/main.py", start_line: 11, end_line: 19, symbol: "app.main.app" }] }), node("db", { x: -5.5 })], [{ key: "e1", from: "api", to: "db", label: "reads" }]));
    expect(result.ok).toBe(true);
    expect([...result.nodes]).toEqual(["api", "db"]);
    expect([...result.edges]).toEqual(["e1"]);
  });

  it("rejects things that are not diagrams", () => {
    for (const bad of [null, undefined, 5, [], { nodes: [] }, { edges: [] }, { nodes: {}, edges: [] }]) expect(validateDiagram(bad).ok, JSON.stringify(bad)).toBe(false);
  });

  it("rejects unknown properties", () => {
    expect(diagramMessages(diagramWith([node("a", { shape: "box" })]))[0]).toMatch(/"shape"/);
    expect(diagramMessages({ nodes: [], edges: [], theme: "x" })[0]).toMatch(/"theme"/);
  });

  it("requires labels and well-formed unique keys", () => {
    expect(diagramMessages(diagramWith([node("a", { label: "" })]))[0]).toMatch(/label can't be empty/);
    expect(diagramMessages(diagramWith([node("a"), node("a")]))[0]).toMatch(/node key "a" is used twice/);
    expect(validateDiagram(diagramWith([node("Bad Key")])).ok).toBe(false);
  });

  it("keeps edges pointing at nodes that exist", () => {
    expect(diagramMessages(diagramWith([node("a")], [{ key: "e1", from: "a", to: "missing" }]))[0]).toMatch(/"to" must be the key of a node/);
  });

  it("checks node positions", () => {
    for (const x of [NaN, Infinity, "1", null, TOUR_LIMITS.coordinate + 1]) expect(validateDiagram(diagramWith([node("a", { x })])).ok, String(x)).toBe(false);
  });

  it("checks code reference shape", () => {
    const withRef = (ref) => diagramWith([node("a", { references: [ref] })]);
    expect(validateDiagram(withRef({ path: "a.py", start_line: 1, end_line: 1 })).ok).toBe(true);
    expect(diagramMessages(withRef({ path: "a.py", start_line: 5, end_line: 2 }))[0]).toMatch(/can't come before/);
    expect(diagramMessages(withRef({ path: "a.py", start_line: 0, end_line: 2 }))[0]).toMatch(/first line/);
    expect(diagramMessages(withRef({ path: "a.py", start_line: 1.5, end_line: 2 }))[0]).toMatch(/first line/);
    expect(diagramMessages(withRef({ path: "", start_line: 1, end_line: 2 }))[0]).toMatch(/file path can't be empty/);
    expect(diagramMessages(withRef({ path: "a.py", start_line: 1, end_line: 2, snapshot: "x" }))[0]).toMatch(/"snapshot" is not part/);
  });

  it("enforces the size limits", () => {
    const many = (count, make) => Array.from({ length: count }, (_, i) => make(i));
    expect(diagramMessages(diagramWith(many(TOUR_LIMITS.maxNodesPerScene + 1, (i) => node(`n${i}`))))[0]).toMatch(/at most 60 nodes/);
    expect(diagramMessages(diagramWith([node("a", { references: many(11, (i) => ({ path: "a", start_line: 1, end_line: i + 1 })) })]))[0]).toMatch(/at most 10 code references/);
  });
});

describe("validateReferences", () => {
  const files = new Map([
    ["app/main.py", { line_count: 30, language: "python" }],
    ["logo.png", { line_count: 0, language: "image" }],
  ]);
  const withRef = (ref) => diagramWith([node("a", { references: [ref] })]);

  it("accepts references that exist in the snapshot", () => {
    expect(validateReferences(withRef({ path: "app/main.py", start_line: 1, end_line: 30 }), files)).toEqual({ ok: true, errors: [] });
  });

  it("rejects a missing file, a range past the end, and an image", () => {
    expect(validateReferences(withRef({ path: "nope.py", start_line: 1, end_line: 2 }), files).errors[0].message).toMatch(/isn't in this diagram's imported commit/);
    expect(validateReferences(withRef({ path: "app/main.py", start_line: 25, end_line: 31 }), files).errors[0].message).toMatch(/30 lines, so lines 25 to 31 don't exist/);
    expect(validateReferences(withRef({ path: "logo.png", start_line: 1, end_line: 1 }), files).errors[0].message).toMatch(/is an image/);
  });

  it("names where each bad reference is", () => {
    const diagram = diagramWith([node("a", { references: [{ path: "app/main.py", start_line: 1, end_line: 2 }, { path: "x.py", start_line: 1, end_line: 2 }] })]);
    expect(validateReferences(diagram, files).errors[0].path).toBe("nodes[0].references[1]");
  });
});

describe("nextKey", () => {
  it("picks the smallest unused number", () => {
    expect(nextKey("scene", [])).toBe("scene-1");
    expect(nextKey("scene", ["scene-1", "scene-3"])).toBe("scene-2");
  });
});

describe("trim", () => {
  const rec = { id: ID, duration_ms: 10000 };
  it("accepts a trim on a recorded scene", () => {
    expect(messages(tourWith({ recording: rec, trim: { start_ms: 500, end_ms: 9000 } }))).toEqual([]);
  });
  it("rejects a trim on a scene with no recording", () => {
    expect(messages(tourWith({ trim: { start_ms: 0, end_ms: 2000 } })).join("\n")).toMatch(/Only a scene with a recording can be trimmed/);
  });
  it.each([
    [{ start_ms: 2000, end_ms: 2200 }, /at least 500/],
    [{ start_ms: 3000, end_ms: 1000 }, /at least 500/],
    [{ start_ms: -1, end_ms: 1000 }, /trim start/],
    [{ start_ms: 0, end_ms: 400000 }, /trim end/],
    [{ start_ms: 0.5, end_ms: 1000 }, /trim start/],
    [{ start_ms: 0 }, /trim end/],
    [{ start_ms: 0, end_ms: 1000, extra: 1 }, /not part of the tour format/],
    ["soon", /must be an object/],
  ])("rejects the trim %j", (trim, pattern) => {
    expect(messages(tourWith({ recording: rec, trim })).join("\n")).toMatch(pattern);
  });
});

describe("cuts", () => {
  const rec = { id: ID, duration_ms: 10000 };
  it("accepts ordered cuts on a recorded scene, and none", () => {
    expect(messages(tourWith({ recording: rec, cuts: [{ start_ms: 500, end_ms: 900 }, { start_ms: 900, end_ms: 2000 }] }))).toEqual([]);
    expect(messages(tourWith({ recording: rec, cuts: [] }))).toEqual([]);
  });
  it("needs a recording", () => {
    expect(messages(tourWith({ cuts: [{ start_ms: 0, end_ms: 500 }] })).join("\n")).toMatch(/Only a scene with a recording can have cuts/);
    expect(messages(tourWith({ cuts: [] }))).toEqual([]);
  });
  it.each([
    [[{ start_ms: 0, end_ms: 50 }], /at least 100/],
    [[{ start_ms: 500, end_ms: 900 }, { start_ms: 800, end_ms: 1500 }], /time order and must not overlap/],
    [[{ start_ms: 2000, end_ms: 3000 }, { start_ms: 100, end_ms: 900 }], /time order/],
    [[{ start_ms: -1, end_ms: 500 }], /whole numbers of milliseconds/],
    [[{ start_ms: 0, end_ms: 400000 }], /whole numbers of milliseconds/],
    [[{ start_ms: 0.5, end_ms: 900 }], /whole numbers of milliseconds/],
    [[{ start_ms: 0, end_ms: 900, why: "x" }], /not part of the tour format/],
    ["all", /must be a list/],
    [["x"], /must be an object/],
  ])("rejects the cuts %j", (cuts, pattern) => {
    expect(messages(tourWith({ recording: rec, cuts })).join("\n")).toMatch(pattern);
  });
  it("allows at most 300", () => {
    const cuts = Array.from({ length: 301 }, (_, i) => ({ start_ms: i * 200, end_ms: i * 200 + 150 }));
    expect(messages(tourWith({ recording: rec, cuts })).join("\n")).toMatch(/at most 300/);
  });
});

describe("code steps", () => {
  const step = (extra = {}) => ({ path: "app/a.py", language: "python", start_line: 10, text: "a = 1\nb = 2\nc = 3", focus_from: 11, focus_to: 12, ...extra });
  it("accepts a step whose focus lies inside the lines shown", () => {
    expect(messages(tourWith({ code: [step()] }))).toEqual([]);
  });
  it("refuses a focus outside the lines, or ending before it starts", () => {
    expect(messages(tourWith({ code: [step({ focus_to: 14 })] })).join()).toContain("inside the lines shown (10 to 12)");
    expect(messages(tourWith({ code: [step({ focus_from: 12, focus_to: 11 })] })).join()).toContain("at or after its start");
  });
  it("refuses unknown properties, empty code and too many steps", () => {
    expect(messages(tourWith({ code: [step({ extra: 1 })] })).length).toBeGreaterThan(0);
    expect(messages(tourWith({ code: [step({ text: "" })] })).length).toBeGreaterThan(0);
    expect(messages(tourWith({ code: Array.from({ length: TOUR_LIMITS.maxCodeSteps + 1 }, () => step()) })).join()).toContain("at most");
  });
});

describe("effects and the newer transitions and shapes", () => {
  it("accepts the effects, the new transitions and the new shapes", () => {
    const scene = { ...emptyScene("s1", "One"), layers: [{ key: "l1", kind: "shape", shape: "star", fill: "flame", x: 1000, y: 1000, w: 1000, h: 1000 }] };
    const tour = { schema: 2, scenes: [scene], transition: { type: "iris", ms: 800 }, fx: { backdrop: "aurora", vignette: true, grain: true, glow: true, leaks: true, breathe: true, motion_blur: "light" } };
    expect(messages(tour)).toEqual([]);
    for (const type of ["flip", "cube", "iris", "clock", "push", "blur"]) expect(messages({ ...tour, transition: { type, ms: 500 } })).toEqual([]);
    for (const shape of ["rect", "ellipse", "triangle", "diamond", "star", "ring"]) expect(messages({ ...tour, scenes: [{ ...scene, layers: [{ ...scene.layers[0], shape }] }] })).toEqual([]);
  });
  it("refuses unknown effects, a backdrop it does not have, and an effect set to false", () => {
    const base = { schema: 2, scenes: [emptyScene("s1", "One")] };
    expect(messages({ ...base, fx: { sparkle: true } }).join()).toContain("sparkle");
    expect(messages({ ...base, fx: { backdrop: "plasma" } }).join()).toContain("backdrop must be one of");
    expect(messages({ ...base, fx: { grain: false } }).join()).toContain("must be true");
    expect(messages({ ...base, fx: { motion_blur: "extreme" } }).join()).toContain("motion blur must be one of");
  });
});

describe("designed blocks and the heat overlay", () => {
  const at = { x: 1000, y: 2000, w: 5000 };
  const result = { key: "r1", kind: "result", ...at, heading: "Glioma", badge: "Confident", note: "From the ensemble.", rows: [{ label: "DenseNet-121", value: 96.06, text: "96.06%" }, { label: "ResNet-50", value: 94.88, text: "94.88%" }] };
  const steps = { key: "s1", kind: "steps", ...at, columns: 4, items: [{ label: "Quality gate", detail: "Blur and contrast" }, { label: "Ensemble" }] };
  const stats = { key: "t1", kind: "stats", ...at, items: [{ value: "96.75%", label: "Accuracy" }] };
  const withLayer = (layer) => tourWith({ layers: [layer] });
  it("accepts a result card, step cards and a row of figures", () => {
    for (const layer of [result, steps, stats]) expect(messages(withLayer(layer))).toEqual([]);
  });
  it("takes the same motion and timing as any layer", () => {
    expect(messages(withLayer({ ...result, start_ms: 500, animate: { in: "slide-up", ms: 700 } }))).toEqual([]);
  });
  it("needs a heading and at least one row, and at most six", () => {
    expect(messages(withLayer({ ...result, heading: "" })).join(" ")).toMatch(/heading can't be empty/);
    expect(messages(withLayer({ ...result, rows: [] })).join(" ")).toMatch(/needs 1 to 6 rows/);
    expect(messages(withLayer({ ...result, rows: Array.from({ length: 7 }, () => result.rows[0]) })).join(" ")).toMatch(/needs 1 to 6 rows/);
  });
  it("keeps a bar between 0 and 100 and the figure short", () => {
    expect(messages(withLayer({ ...result, rows: [{ label: "a", value: 140, text: "1%" }] })).join(" ")).toMatch(/bar value must be a number from 0 to 100/);
    expect(messages(withLayer({ ...result, rows: [{ label: "a", value: 50, text: "x".repeat(13) }] })).join(" ")).toMatch(/12 characters or fewer/);
  });
  it("needs two to eight steps and 2 to 4 columns", () => {
    expect(messages(withLayer({ ...steps, items: [{ label: "One" }] })).join(" ")).toMatch(/needs 2 to 8 items/);
    expect(messages(withLayer({ ...steps, columns: 5 })).join(" ")).toMatch(/columns must be a whole number from 2 to 4/);
  });
  it("needs one to four figures", () => {
    expect(messages(withLayer({ ...stats, items: [] })).join(" ")).toMatch(/needs 1 to 4 items/);
    expect(messages(withLayer({ ...stats, items: Array.from({ length: 5 }, () => stats.items[0]) })).join(" ")).toMatch(/needs 1 to 4 items/);
  });
  it("refuses a height, text or anything else these blocks do not have", () => {
    expect(messages(withLayer({ ...result, h: 500 })).join(" ")).toMatch(/h/);
    expect(messages(withLayer({ ...stats, text: "no" })).join(" ")).toMatch(/text/);
    expect(messages(withLayer({ ...result, rows: [{ label: "a", value: 1, text: "1", css: "x" }] })).join(" ")).toMatch(/css/);
  });
  it("accepts the hud text style", () => {
    expect(messages(withLayer({ key: "h1", kind: "text", ...at, text: "MODULE: BRAIN_MRI", size: "small", style: "hud" }))).toEqual([]);
  });
  it("accepts a heat overlay on a picture and checks it", () => {
    const picture = { key: "p1", kind: "image", asset: ID, ...at };
    expect(messages(withLayer({ ...picture, heat: { x: 50, y: 40, r: 22, at_ms: 900 } }))).toEqual([]);
    expect(messages(withLayer({ ...picture, heat: { x: 120, y: 40, r: 22 } })).join(" ")).toMatch(/x must be a number from 0 to 100/);
    expect(messages(withLayer({ ...picture, heat: { x: 50, y: 40, r: 80 } })).join(" ")).toMatch(/radius must be a number from 5 to 50/);
    expect(messages(withLayer({ ...picture, heat: { x: 50, y: 40, r: 20, css: 1 } })).join(" ")).toMatch(/css/);
  });
});
