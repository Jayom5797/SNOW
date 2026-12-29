import { describe, expect, it } from "vitest";
import { encodeCode } from "../../../shared/code-text.js";
import { TOUR_LIMITS, emptyScene } from "../../../shared/tour-schema.js";
import { MAX_CHANGE_CHARS, designedCount, resultFits, whyNotChangeable, whyNotDesignable, withDesign, withoutDesign } from "./design.js";

const layer = { key: "l1", kind: "text", x: 1000, y: 1000, w: 5000, text: "Hello", size: "large", style: "plain" };
const composition = { source: encodeCode("export const Scene = () => null;"), js: encodeCode("exports.Scene = function () { return null; };"), facts: { title: "T" } };
const sceneOf = (key, extra = {}) => ({ ...emptyScene(key, `Scene ${key}`), layers: [layer], ...extra });
const tour = (scenes) => ({ schema: 2, scenes });

describe("withDesign and withoutDesign", () => {
  it("adds the designed version and keeps the ordinary layers beside it", () => {
    const scene = withDesign(sceneOf("a"), composition);
    expect(scene.composition).toEqual(composition);
    expect(scene.layers).toEqual([layer]);
  });
  it("goes back to the simple version without touching anything else", () => {
    const designed = withDesign(sceneOf("a", { notes: "Said aloud." }), composition);
    const back = withoutDesign(designed);
    expect(back.composition).toBeUndefined();
    expect(back).toEqual(sceneOf("a", { notes: "Said aloud." }));
  });
  it("does not change the scene it was given", () => {
    const scene = sceneOf("a");
    withDesign(scene, composition);
    expect(scene.composition).toBeUndefined();
  });
});

describe("designedCount and whyNotDesignable", () => {
  it("counts the other designed scenes", () => {
    const content = tour([sceneOf("a", { composition }), sceneOf("b", { composition }), sceneOf("c")]);
    expect(designedCount(content)).toBe(2);
    expect(designedCount(content, "a")).toBe(1);
  });
  it("lets a built scene be designed", () => {
    expect(whyNotDesignable(tour([sceneOf("a")]), sceneOf("a"))).toBeNull();
  });
  it("says why not, in plain words", () => {
    expect(whyNotDesignable(tour([]), null)).toMatch(/Choose a scene/);
    expect(whyNotDesignable(tour([emptyScene("a", "A")]), emptyScene("a", "A"))).toMatch(/no text or picture/);
    const scenes = Array.from({ length: TOUR_LIMITS.maxCompositions }, (_, i) => sceneOf(`d${i}`, { composition }));
    expect(whyNotDesignable(tour([...scenes, sceneOf("x")]), sceneOf("x"))).toMatch(/at most 10 designed scenes/);
  });
  it("lets a scene that is already designed be designed again, when the tour is full", () => {
    const scenes = Array.from({ length: TOUR_LIMITS.maxCompositions }, (_, i) => sceneOf(`d${i}`, { composition }));
    expect(whyNotDesignable(tour(scenes), scenes[0])).toBeNull();
  });
});

describe("resultFits", () => {
  it("accepts a result that fits the tour format", () => {
    expect(resultFits(tour([sceneOf("a")]), "a", { composition })).toEqual({ ok: true });
  });
  it("refuses an empty result, and one that breaks a limit", () => {
    expect(resultFits(tour([sceneOf("a")]), "a", null).ok).toBe(false);
    expect(resultFits(tour([sceneOf("a")]), "a", {}).ok).toBe(false);
    const huge = { ...composition, source: "A".repeat(TOUR_LIMITS.compositionSourceLength + 4) };
    const answer = resultFits(tour([sceneOf("a")]), "a", { composition: huge });
    expect(answer.ok).toBe(false);
    expect(answer.message).toMatch(/can't be put on this scene/);
  });
});
describe("whyNotChangeable", () => {
  const designed = withDesign(sceneOf("a"), composition);
  it("lets a designed scene be changed with a request", () => {
    expect(whyNotChangeable(designed, "put the picture on the right")).toBeNull();
    expect(whyNotChangeable(designed, "y".repeat(MAX_CHANGE_CHARS))).toBeNull();
  });
  it("asks for a first design when there is none", () => {
    expect(whyNotChangeable(sceneOf("a"), "make it bigger")).toMatch(/Design this scene first/);
    expect(whyNotChangeable(null, "make it bigger")).toMatch(/Design this scene first/);
  });
  it("says what is wrong with the request, in plain words", () => {
    expect(whyNotChangeable(designed, "")).toMatch(/Write what should change/);
    expect(whyNotChangeable(designed, "   ")).toMatch(/Write what should change/);
    expect(whyNotChangeable(designed, "x".repeat(MAX_CHANGE_CHARS + 1))).toMatch(/Keep the change to 300 characters/);
  });
});

describe("whyNotDesignable for a scene made from a written idea", () => {
  it("accepts a scene with a plan and no layers", () => {
    const scene = { key: "scene-1", title: "x", notes: "", recording: null, diagram_id: null, highlights: [], layers: [], plan: { idea: "Five stops along one route.", skills: [], facts: { title: "x" } } };
    expect(whyNotDesignable({ scenes: [scene] }, scene)).toBeNull();
    expect(whyNotDesignable({ scenes: [{ ...scene, plan: undefined }] }, { ...scene, plan: undefined })).toMatch(/no text or picture/);
  });
});