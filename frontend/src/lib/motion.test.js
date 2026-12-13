import { describe, expect, it } from "vitest";
import { validateTour } from "../../../shared/tour-schema.js";
import { EASES, layerMotion, motionStyle, revealedText } from "./motion.js";

const layer = (animate) => ({ key: "layer-1", kind: "text", text: "Hello brave new world", size: "large", style: "plain", x: 1000, y: 1000, w: 5000, ...(animate ? { animate } : {}) });

describe("easing", () => {
  it.each(Object.keys(EASES))("%s starts at 0 and ends at 1", (name) => {
    expect(EASES[name](0)).toBeCloseTo(0, 5);
    expect(EASES[name](1)).toBeCloseTo(1, 5);
  });
  it("back overshoots and spring wobbles, the others stay in range", () => {
    expect(Math.max(...[0.5, 0.6, 0.7, 0.8].map(EASES.back))).toBeGreaterThan(1);
    expect(Math.max(...[0.3, 0.4, 0.5].map(EASES.spring))).toBeGreaterThan(1);
    for (const name of ["linear", "out", "inout"]) for (let p = 0; p <= 1; p += 0.1) expect(EASES[name](p)).toBeLessThanOrEqual(1.0000001);
  });
});

describe("layerMotion", () => {
  it("is untouched when the layer has no motion", () => {
    expect(layerMotion(layer(), 500, 0, 5000)).toEqual({ opacity: 1, x: 0, y: 0, scale: 1, rotate: 0, blur: 0, clipRight: 0, reveal: 1 });
    expect(motionStyle(layerMotion(layer(), 500, 0, 5000))).toEqual({});
  });
  it("starts hidden and ends settled for every entrance", () => {
    for (const preset of ["fade", "slide-up", "slide-down", "slide-left", "slide-right", "zoom", "pop", "spin", "blur"]) {
      const start = layerMotion(layer({ in: preset, ms: 600 }), 0, 0, 5000);
      const done = layerMotion(layer({ in: preset, ms: 600 }), 600, 0, 5000);
      expect(start.opacity, preset).toBeLessThan(0.05);
      expect(done, preset).toEqual({ opacity: 1, x: 0, y: 0, scale: 1, rotate: 0, blur: 0, clipRight: 0, reveal: 1 });
    }
    expect(layerMotion(layer({ in: "wipe", ms: 600 }), 0, 0, 5000).clipRight).toBe(100);
    expect(layerMotion(layer({ in: "wipe", ms: 600 }), 600, 0, 5000).clipRight).toBe(0);
  });
  it("moves part way at the middle of an entrance", () => {
    const mid = layerMotion(layer({ in: "slide-up", ms: 1000, ease: "linear" }), 500, 0, 5000);
    expect(mid.y).toBeCloseTo(20, 5);
    expect(mid.opacity).toBe(1);
  });
  it("measures from when the layer starts to show, not from the scene", () => {
    const l = layer({ in: "fade", ms: 1000, ease: "linear" });
    expect(layerMotion(l, 3500, 3000, 9000).opacity).toBeCloseTo(0.5, 5);
  });
  it("plays an exit towards the end, and not at all with no end known", () => {
    const l = layer({ out: "fade", ms: 1000, ease: "linear" });
    expect(layerMotion(l, 2000, 0, 5000).opacity).toBe(1);
    expect(layerMotion(l, 4500, 0, 5000).opacity).toBeCloseTo(0.5, 5);
    expect(layerMotion(l, 5000, 0, 5000).opacity).toBe(0);
    expect(layerMotion(l, 4999, 0, Infinity).opacity).toBe(1);
  });
  it("is the same answer for the same time, in any order", () => {
    const l = layer({ in: "pop", out: "zoom", ms: 700, ease: "back" });
    const times = [0, 100, 350, 700, 2000, 4500, 4900];
    const forward = times.map((t) => layerMotion(l, t, 0, 5000));
    const backward = [...times].reverse().map((t) => layerMotion(l, t, 0, 5000)).reverse();
    expect(backward).toEqual(forward);
  });
  it("keeps the motion time within its limits", () => {
    expect(layerMotion(layer({ in: "fade", ms: 1 }), 75, 0, 5000).opacity).toBeCloseTo(0.5, 5);
    expect(layerMotion(layer({ in: "fade", ms: 99999, ease: "linear" }), 1500, 0, 5000).opacity).toBeCloseTo(0.5, 5);
  });
  it("reveals a text over time", () => {
    const l = layer({ text: "word", ms: 1000, ease: "linear" });
    expect(layerMotion(l, 0, 0, 5000).reveal).toBe(0);
    expect(layerMotion(l, 750, 0, 5000).reveal).toBeCloseTo(0.5, 5);
    expect(layerMotion(l, 1500, 0, 5000).reveal).toBe(1);
  });
});

describe("revealedText", () => {
  it("shows whole words or letters", () => {
    expect(revealedText("one two three four", 0.5, "word")).toBe("one two");
    expect(revealedText("abcdef", 0.5, "letter")).toBe("abc");
    expect(revealedText("one two", 1, "word")).toBe("one two");
    expect(revealedText("one two", 0, "word")).toBe("");
    expect(revealedText("one two", 0.2, undefined)).toBe("one two");
  });
});

describe("motionStyle", () => {
  it("turns a look into css the browser draws for any time", () => {
    const style = motionStyle({ opacity: 0.5, x: 10, y: 5, scale: 0.8, rotate: -45, blur: 4, clipRight: 30, reveal: 1 });
    expect(style).toEqual({ opacity: 0.5, transform: "translate(10%, 5%) rotate(-45deg) scale(0.8)", filter: "blur(4px)", clipPath: "inset(0 30% 0 0)" });
  });
});

describe("the tour format and motion", () => {
  const scene = (animate, kind = "text") => ({ key: "scene-1", title: "A", notes: "", recording: null, diagram_id: null, highlights: [], duration_ms: 4000, layers: [kind === "text" ? { ...layer(), animate } : { key: "layer-1", kind: "image", asset: "5b1f0d6e-0000-4000-8000-0000000000aa", alt: "", x: 0, y: 0, w: 3000, animate }] });
  const ok = (animate, kind) => validateTour({ schema: 2, scenes: [scene(animate, kind)] }).ok;
  it("accepts names and numbers from the lists", () => {
    expect(ok({ in: "fade", out: "zoom", ms: 800, ease: "spring" })).toBe(true);
    expect(ok({ text: "word" })).toBe(true);
    expect(ok({ in: "slide-up" }, "image")).toBe(true);
  });
  it("refuses anything else", () => {
    expect(ok({ in: "explode" })).toBe(false);
    expect(ok({ ms: 10 })).toBe(false);
    expect(ok({ ms: 5000 })).toBe(false);
    expect(ok({ ms: 600.5 })).toBe(false);
    expect(ok({ ease: "bouncy" })).toBe(false);
    expect(ok({ text: "line" })).toBe(false);
    expect(ok({ text: "word" }, "image")).toBe(false);
    expect(ok({ in: "fade", code: "alert(1)" })).toBe(false);
    expect(ok("fade")).toBe(false);
  });
});