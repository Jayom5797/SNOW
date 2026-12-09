import { describe, expect, it } from "vitest";
import { LIMITS, SCALE, SHOW, annotationsAt, createAnnotationRecorder, sanitizeAnnotations } from "./annotations.js";

describe("the recorder", () => {
  it("answers null when nothing happened", () => {
    expect(createAnnotationRecorder().finish()).toBeNull();
  });

  it("stores positions as whole numbers from 0 to 10000, clamped to the stage", () => {
    const recorder = createAnnotationRecorder();
    recorder.move(100, 0.5, 0.25);
    recorder.move(300, -2, 3);
    expect(recorder.finish().events).toEqual([["m", 100, 5000, 2500], ["m", 300, 0, SCALE]]);
  });

  it("drops moves that are too soon or too small to matter", () => {
    const recorder = createAnnotationRecorder();
    recorder.move(0, 0.5, 0.5);
    recorder.move(20, 0.8, 0.8);
    recorder.move(120, 0.5005, 0.5005);
    recorder.move(200, 0.6, 0.6);
    expect(recorder.finish().events.map((event) => event[1])).toEqual([0, 200]);
  });

  it("records clicks and pen strokes with each point's time after the start", () => {
    const recorder = createAnnotationRecorder();
    recorder.click(500, 0.1, 0.2);
    recorder.startStroke(1000, "#ff9a3d", 0.1, 0.1);
    recorder.extendStroke(1040, 0.2, 0.2);
    recorder.extendStroke(1042, 0.2001, 0.2001);
    recorder.endStroke();
    recorder.extendStroke(1100, 0.5, 0.5);
    expect(recorder.finish().events).toEqual([["c", 500, 1000, 2000], ["s", 1000, "#ff9a3d", [[0, 1000, 1000], [40, 2000, 2000]]]]);
  });

  it("stops adding at the limits", () => {
    const recorder = createAnnotationRecorder();
    for (let i = 0; i < LIMITS.maxEvents + 50; i += 1) recorder.click(i, 0.1, 0.1);
    expect(recorder.count).toBe(LIMITS.maxEvents);
    const strokes = createAnnotationRecorder();
    strokes.startStroke(0, "#ff9a3d", 0, 0);
    for (let i = 1; i < LIMITS.maxStrokePoints + 100; i += 1) strokes.extendStroke(i, (i % 100) / 100, Math.floor(i / 100) / 20);
    expect(strokes.finish().events[0][3].length).toBeLessThanOrEqual(LIMITS.maxStrokePoints);
  });
});

describe("sanitizeAnnotations", () => {
  it("keeps good events in time order and drops damaged ones", () => {
    const events = sanitizeAnnotations({ v: 1, events: [["m", 300, 10, 10], ["m", -5, 1, 1], ["m", 100, 20000, 5], ["c", 200, 5, 5], ["x", 1, 1, 1], "nope", ["s", 50, "red", [[0, 1, 1]]], ["s", 60, "#aabbcc", [[0, 1, 1], [-1, 1, 1], [5, 99999, 1]]]] });
    expect(events).toEqual([["s", 60, "#aabbcc", [[0, 1, 1]]], ["c", 200, 5, 5], ["m", 300, 10, 10]]);
  });
  it("answers an empty list for anything that is not annotations", () => {
    for (const bad of [null, undefined, {}, { v: 2, events: [] }, { v: 1, events: "x" }]) expect(sanitizeAnnotations(bad)).toEqual([]);
  });
});

describe("annotationsAt", () => {
  const events = [["m", 1000, 2000, 3000], ["m", 1500, 4000, 5000], ["c", 2000, 6000, 6000], ["s", 3000, "#ff9a3d", [[0, 1000, 1000], [500, 2000, 2000], [1000, 3000, 3000]]]];

  it("shows the latest pointer position, and hides it when it hasn't moved for a while", () => {
    expect(annotationsAt(events, 500).pointer).toBeNull();
    expect(annotationsAt(events, 1200).pointer).toEqual({ x: 0.2, y: 0.3 });
    expect(annotationsAt(events, 1700).pointer).toEqual({ x: 0.4, y: 0.5 });
    expect(annotationsAt(events.slice(0, 3), 1500 + SHOW.pointerMs + 1).pointer).toBeNull();
  });

  it("shows a click ripple for a moment, with how far along it is", () => {
    expect(annotationsAt(events, 1999).clicks).toEqual([]);
    expect(annotationsAt(events, 2000).clicks).toEqual([{ x: 0.6, y: 0.6, progress: 0 }]);
    expect(annotationsAt(events, 2000 + SHOW.clickMs / 2).clicks[0].progress).toBeCloseTo(0.5);
    expect(annotationsAt(events, 2000 + SHOW.clickMs + 1).clicks).toEqual([]);
  });

  it("draws a stroke as it is drawn, then holds it, then fades it out", () => {
    expect(annotationsAt(events, 2999).strokes).toEqual([]);
    expect(annotationsAt(events, 3200).strokes[0].points).toHaveLength(1);
    expect(annotationsAt(events, 3600).strokes[0].points).toHaveLength(2);
    expect(annotationsAt(events, 4000).strokes[0]).toMatchObject({ color: "#ff9a3d", fade: 0 });
    expect(annotationsAt(events, 4000).strokes[0].points).toHaveLength(3);
    const fading = annotationsAt(events, 4000 + SHOW.strokeHoldMs + SHOW.strokeFadeMs / 2).strokes[0];
    expect(fading.fade).toBeCloseTo(0.5);
    expect(annotationsAt(events, 4000 + SHOW.strokeHoldMs + SHOW.strokeFadeMs).strokes).toEqual([]);
  });

  it("puts the pointer at the pen tip while drawing", () => {
    expect(annotationsAt(events, 3600).pointer).toEqual({ x: 0.2, y: 0.2 });
  });

  it("answers nothing for no events", () => {
    expect(annotationsAt([], 5000)).toEqual({ pointer: null, clicks: [], strokes: [] });
  });
});
