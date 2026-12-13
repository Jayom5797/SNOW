import { describe, expect, it } from "vitest";
import { validateTour } from "../../../shared/tour-schema.js";
import { EASES, cameraLook, cameraStyle, driftStyle, layerMotion, motionStyle, revealedText } from "./motion.js";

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
    expect(layerMotion(layer(), 500, 0, 5000)).toEqual({ opacity: 1, x: 0, y: 0, scale: 1, rotate: 0, blur: 0, clipRight: 0, reveal: 1, drift: null });
    expect(motionStyle(layerMotion(layer(), 500, 0, 5000))).toEqual({});
  });
  it("starts hidden and ends settled for every entrance", () => {
    for (const preset of ["fade", "slide-up", "slide-down", "slide-left", "slide-right", "zoom", "pop", "spin", "blur"]) {
      const start = layerMotion(layer({ in: preset, ms: 600 }), 0, 0, 5000);
      const done = layerMotion(layer({ in: preset, ms: 600 }), 600, 0, 5000);
      expect(start.opacity, preset).toBeLessThan(0.05);
      expect(done, preset).toEqual({ opacity: 1, x: 0, y: 0, scale: 1, rotate: 0, blur: 0, clipRight: 0, reveal: 1, drift: null });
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

describe("slow drift", () => {
  const drifting = (drift) => ({ key: "p", kind: "image", asset: "a", x: 0, y: 0, w: 3000, animate: { drift } });
  it("starts at its first size, ends at its last, and passes through the middle", () => {
    const l = drifting({ from: 100, to: 130, x: 6, y: -4 });
    expect(layerMotion(l, 0, 0, 10000).drift).toEqual({ scale: 1, x: 0, y: 0 });
    const mid = layerMotion(l, 5000, 0, 10000).drift;
    expect(mid.scale).toBeCloseTo(1.15, 5);
    expect(mid.x).toBeCloseTo(3, 5);
    expect(mid.y).toBeCloseTo(-2, 5);
    expect(layerMotion(l, 10000, 0, 10000).drift).toEqual({ scale: 1.3, x: 6, y: -4 });
  });
  it("never moves outside its start and end", () => {
    const l = drifting({ from: 100, to: 120 });
    expect(layerMotion(l, -500, 0, 1000).drift.scale).toBe(1);
    expect(layerMotion(l, 9000, 0, 1000).drift.scale).toBeCloseTo(1.2, 5);
  });
  it("waits at its first size when the end is unknown", () => {
    expect(layerMotion(drifting({ from: 110, to: 140 }), 4000, 0, Infinity).drift).toEqual({ scale: 1.1, x: 0, y: 0 });
  });
  it("is the same for the same moment, so the video export matches the player", () => {
    const l = drifting({ from: 100, to: 125 });
    expect(layerMotion(l, 3333, 0, 9000)).toEqual(layerMotion(l, 3333, 0, 9000));
  });
  it("is drawn on what is inside the layer, not its box", () => {
    expect(driftStyle(layerMotion(drifting({ from: 100, to: 150 }), 10000, 0, 10000))).toEqual({ transform: "translate(0%, 0%) scale(1.5)", transformOrigin: "center" });
    expect(driftStyle(layerMotion(layer(), 100, 0, 1000))).toBeUndefined();
  });
  it("may sit next to an entrance", () => {
    const both = layerMotion({ ...drifting({ from: 100, to: 120 }), animate: { in: "fade", ms: 600, drift: { from: 100, to: 120 } } }, 300, 0, 6000);
    expect(both.opacity).toBeCloseTo(0.5, 1);
    expect(both.drift.scale).toBeGreaterThan(1);
  });
  it("is accepted by the schema, and refused outside its range", () => {
    const scene = (animate) => ({ schema: 2, scenes: [{ key: "a", title: "t", notes: "", recording: null, diagram_id: null, highlights: [], layers: [{ key: "l", kind: "image", asset: "11111111-1111-1111-1111-111111111111", alt: "", x: 0, y: 0, w: 3000, animate }] }] });
    expect(validateTour(scene({ drift: { from: 100, to: 130, x: 5, y: 0 } })).ok).toBe(true);
    expect(validateTour(scene({ drift: { from: 50, to: 130 } })).ok).toBe(false);
    expect(validateTour(scene({ drift: { from: 100, to: 400 } })).ok).toBe(false);
    expect(validateTour(scene({ drift: { from: 100, to: 130, x: 99 } })).ok).toBe(false);
    expect(validateTour(scene({ drift: { from: 100, to: 130, z: 1 } })).ok).toBe(false);
    expect(validateTour(scene({ drift: 5 })).ok).toBe(false);
  });
});

describe("camera moves", () => {
  it("is nothing without a move", () => {
    expect(cameraLook(null, 0, 0, 1000)).toBeNull();
    expect(cameraStyle(null)).toBeNull();
  });
  it("pushes in from full size to a little bigger", () => {
    expect(cameraLook({ move: "push-in", amount: 20 }, 0, 0, 1000).scale).toBe(1);
    expect(cameraLook({ move: "push-in", amount: 20 }, 1000, 0, 1000).scale).toBeCloseTo(1.2, 5);
  });
  it("pulls out the other way", () => {
    expect(cameraLook({ move: "pull-out", amount: 20 }, 0, 0, 1000).scale).toBeCloseTo(1.2, 5);
    expect(cameraLook({ move: "pull-out", amount: 20 }, 1000, 0, 1000).scale).toBe(1);
  });
  it("pans across without ever showing the edge of the picture", () => {
    for (const move of ["pan-left", "pan-right", "pan-up", "pan-down"]) {
      for (const ms of [0, 250, 500, 750, 1000]) {
        const look = cameraLook({ move, amount: 12 }, ms, 0, 1000);
        // The picture is 12 percent bigger, so it can shift by at most 6 percent of the stage either way.
        expect(Math.abs(look.x)).toBeLessThanOrEqual(6.0001);
        expect(Math.abs(look.y)).toBeLessThanOrEqual(6.0001);
        expect(look.scale).toBeCloseTo(1.12, 5);
      }
    }
    expect(cameraLook({ move: "pan-left", amount: 12 }, 0, 0, 1000).x).toBeGreaterThan(0);
    expect(cameraLook({ move: "pan-left", amount: 12 }, 1000, 0, 1000).x).toBeLessThan(0);
  });
  it("uses a default amount, and holds still when the length is unknown", () => {
    expect(cameraLook({ move: "push-in" }, 500, 0, 1000).scale).toBeGreaterThan(1);
    expect(cameraLook({ move: "push-in", amount: 20 }, 500, 0, Infinity).scale).toBe(1);
  });
  it("turns into one transform", () => {
    expect(cameraStyle({ scale: 1.1, x: 2, y: -1 })).toEqual({ transform: "translate(2%, -1%) scale(1.1)", transformOrigin: "center" });
  });
  it("is accepted by the schema, and refused for an unknown move or amount", () => {
    const tour = (camera) => ({ schema: 2, scenes: [{ key: "a", title: "t", notes: "", recording: null, diagram_id: null, highlights: [], camera }] });
    expect(validateTour(tour({ move: "push-in", amount: 10 })).ok).toBe(true);
    expect(validateTour(tour({ move: "spin" })).ok).toBe(false);
    expect(validateTour(tour({ move: "push-in", amount: 1 })).ok).toBe(false);
    expect(validateTour(tour({ move: "push-in", amount: 90 })).ok).toBe(false);
    expect(validateTour(tour("push-in")).ok).toBe(false);
  });
});