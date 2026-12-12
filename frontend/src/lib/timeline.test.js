import { describe, expect, it } from "vitest";
import { validateTour } from "../../../shared/tour-schema.js";
import { PLACEHOLDER_MS, clipAt, dropIndex, fitScale, layoutClips, moveClip, playWindow, resetTrim, snapPoints, snapTo, playedLength, playedOffset, splitAtCuts, splitScene, trimEnd, trimStart } from "./timeline.js";

const REC = "5b1f0d6e-0000-4000-8000-000000000001";
const scene = (key, ms, extra = {}) => ({ key, title: key.toUpperCase(), notes: "", recording: ms === null ? null : { id: REC, duration_ms: ms }, diagram_id: null, highlights: [], ...extra });

describe("playWindow", () => {
  it("is the whole recording without a trim", () => expect(playWindow(scene("a", 10000))).toMatchObject({ start: 0, end: 10000, length: 10000, recorded: true }));
  it("follows the trim", () => expect(playWindow(scene("a", 10000, { trim: { start_ms: 2000, end_ms: 7000 } }))).toMatchObject({ start: 2000, end: 7000, length: 5000 }));
  it("never runs past the recording", () => expect(playWindow(scene("a", 10000, { trim: { start_ms: 0, end_ms: 20000 } })).end).toBe(10000));
  it("gives a silent scene the length it was given", () => expect(playWindow(scene("a", null, { duration_ms: 8000 }))).toMatchObject({ length: 8000, end: 8000, recorded: false, timed: true }));
  it("gives an unrecorded scene a placeholder width", () => expect(playWindow(scene("a", null))).toMatchObject({ length: PLACEHOLDER_MS, recorded: false }));
});

describe("layoutClips and clipAt", () => {
  const layout = layoutClips([scene("a", 10000, { trim: { start_ms: 0, end_ms: 4000 } }), scene("b", null), scene("c", 6000)]);
  it("places clips one after another", () => {
    expect(layout.clips.map((clip) => [clip.at, clip.length])).toEqual([[0, 4000], [4000, 3000], [7000, 6000]]);
    expect(layout.total).toBe(13000);
  });
  it("finds the clip and the offset", () => {
    expect(clipAt(layout, 4500)).toMatchObject({ clip: { key: "b" }, offset: 500 });
    expect(clipAt(layout, 7000).clip.key).toBe("c");
  });
  it("clamps before the start and after the end", () => {
    expect(clipAt(layout, -50)).toMatchObject({ clip: { key: "a" }, offset: 0 });
    expect(clipAt(layout, 99999)).toMatchObject({ clip: { key: "c" }, offset: 6000 });
  });
  it("answers null for an empty tour", () => expect(clipAt(layoutClips([]), 0)).toBeNull());
});

describe("trimming", () => {
  const s = scene("a", 10000);
  it("moves the start and keeps the end", () => expect(trimStart(s, 2000).trim).toEqual({ start_ms: 2000, end_ms: 10000 }));
  it("moves the end and keeps the start", () => expect(trimEnd(s, 6000).trim).toEqual({ start_ms: 0, end_ms: 6000 }));
  it("keeps at least half a second", () => {
    expect(trimStart(trimEnd(s, 3000), 9999).trim.start_ms).toBe(2500);
    expect(trimEnd(trimStart(s, 3000), 3100).trim.end_ms).toBe(3500);
  });
  it("cannot go outside the recording", () => {
    expect(trimEnd(s, 50000).trim).toBeUndefined();
    expect(trimStart(s, -500).trim).toBeUndefined();
  });
  it("drops the trim when it covers everything again", () => expect(trimStart(trimStart(s, 1000), 0)).not.toHaveProperty("trim"));
  it("leaves an unrecorded scene alone", () => expect(trimEnd(scene("a", null), 100)).toEqual(scene("a", null)));
  it("rounds to whole milliseconds, as the format needs", () => expect(trimEnd(s, 5000.7).trim.end_ms).toBe(5001));
  it("resets", () => expect(resetTrim(trimEnd(s, 4000))).not.toHaveProperty("trim"));
  it("always produces a valid tour", () => {
    const tour = { schema: 2, scenes: [trimStart(trimEnd(s, 8000), 1500)] };
    expect(validateTour(tour).ok).toBe(true);
  });
});

describe("splitScene", () => {
  const h = (at_ms, node) => ({ at_ms, nodes: [node], edges: [] });
  const base = scene("a", 10000, { highlights: [h(1000, "n1"), h(4000, "n2"), h(8000, "n3")], notes: "mine", confirmed_revision: 2 });
  it("keeps the pictures and text on both halves", () => {
    const layer = { key: "layer-1", kind: "text", x: 100, y: 100, w: 2000, text: "Hi", size: "medium", style: "plain" };
    const r = splitScene([{ ...base, layers: [layer] }], "a", 5000);
    expect(r.scenes[0].layers).toEqual([layer]);
    expect(r.scenes[1].layers).toEqual([layer]);
  });
  it("makes a second scene that shares the recording", () => {
    const r = splitScene([base, scene("z", null)], "a", 5000);
    expect(r.ok).toBe(true);
    expect(r.scenes.map((x) => x.key)).toEqual(["a", r.newKey, "z"]);
    const [first, second] = r.scenes;
    expect(first.trim).toEqual({ start_ms: 0, end_ms: 5000 });
    expect(second.trim).toEqual({ start_ms: 5000, end_ms: 10000 });
    expect(second.recording).toEqual(first.recording);
    expect(second.title).toBe("A (part 2)");
    expect(second.notes).toBe("");
    expect(second.confirmed_revision).toBe(2);
  });
  it("sends each highlight to its own part and carries the one in force", () => {
    const [first, second] = splitScene([base], "a", 5000).scenes;
    expect(first.highlights.map((x) => x.at_ms)).toEqual([1000, 4000]);
    expect(second.highlights).toEqual([h(5000, "n2"), h(8000, "n3")]);
  });
  it("does not carry a highlight when one starts exactly at the cut", () => {
    const [, second] = splitScene([base], "a", 4000).scenes;
    expect(second.highlights.map((x) => x.at_ms)).toEqual([4000, 8000]);
  });
  it("splits a trimmed scene inside its playing part", () => {
    const r = splitScene([trimEnd(trimStart(base, 2000), 9000)], "a", 6000);
    expect(r.scenes[0].trim).toEqual({ start_ms: 2000, end_ms: 6000 });
    expect(r.scenes[1].trim).toEqual({ start_ms: 6000, end_ms: 9000 });
  });
  it("refuses to cut too near either end", () => {
    expect(splitScene([base], "a", 200).ok).toBe(false);
    expect(splitScene([base], "a", 9800).ok).toBe(false);
  });
  it("refuses a scene with no recording and a full tour", () => {
    expect(splitScene([scene("a", null)], "a", 1000).message).toMatch(/recorded/);
    const full = Array.from({ length: 30 }, (_, i) => scene(`s${i}`, 5000));
    expect(splitScene(full, "s0", 2000).message).toMatch(/up to 30/);
  });
  it("gives a valid tour with a unique key and a title within the limit", () => {
    const long = scene("scene-1", 10000, { title: "x".repeat(120) });
    const r = splitScene([long, scene("scene-2", 4000)], "scene-1", 5000);
    expect(r.newKey).toBe("scene-3");
    expect(validateTour({ schema: 2, scenes: r.scenes }).ok).toBe(true);
  });
});

describe("moving, dropping and snapping", () => {
  const scenes = [scene("a", 4000), scene("b", 4000), scene("c", 4000)];
  it("moves a clip", () => expect(moveClip(scenes, 0, 2).map((x) => x.key)).toEqual(["b", "c", "a"]));
  it("clamps and ignores no-ops", () => {
    expect(moveClip(scenes, 2, 9).map((x) => x.key)).toEqual(["a", "b", "c"]);
    expect(moveClip(scenes, 5, 0)).toBe(scenes);
  });
  it("finds the drop place from the middle of the dragged clip", () => {
    const layout = layoutClips(scenes);
    expect(dropIndex(layout, "a", 1000)).toBe(0);
    expect(dropIndex(layout, "a", 7000)).toBe(1);
    expect(dropIndex(layout, "a", 11500)).toBe(2);
  });
  it("snaps within the threshold only", () => {
    expect(snapTo(4080, [0, 4000, 8000], 100)).toBe(4000);
    expect(snapTo(4200, [0, 4000, 8000], 100)).toBe(4200);
    expect(snapTo(3990, [4000, 3985], 100)).toBe(3985);
  });
  it("offers clip edges and visible highlights as snap points", () => {
    const withHighlight = [scene("a", 10000, { trim: { start_ms: 2000, end_ms: 8000 }, highlights: [{ at_ms: 1000, nodes: [], edges: [] }, { at_ms: 5000, nodes: [], edges: [] }] })];
    expect(snapPoints(layoutClips(withHighlight), withHighlight)).toEqual([0, 0, 6000, 3000]);
  });
  it("fits the scale to the width within bounds", () => {
    expect(fitScale(10000, 1000)).toBe(100);
    expect(fitScale(1000, 100000)).toBe(120);
    expect(fitScale(1000000, 100)).toBe(4);
    expect(fitScale(0, 500)).toBe(40);
  });
});
describe("splitting a scene with cuts", () => {
  const withCuts = scene("a", 10000, { cuts: [{ start_ms: 1000, end_ms: 1500 }, { start_ms: 4000, end_ms: 6000 }, { start_ms: 9000, end_ms: 9400 }] });
  it("gives each part the cuts that fall in it, and cuts a spanning cut in two", () => {
    const [first, second] = splitScene([withCuts], "a", 5000).scenes;
    expect(first.cuts).toEqual([{ start_ms: 1000, end_ms: 1500 }, { start_ms: 4000, end_ms: 5000 }]);
    expect(second.cuts).toEqual([{ start_ms: 5000, end_ms: 6000 }, { start_ms: 9000, end_ms: 9400 }]);
  });
  it("drops a piece that would be too short, and leaves no empty list", () => {
    const [first, second] = splitScene([scene("a", 10000, { cuts: [{ start_ms: 4000, end_ms: 5050 }] })], "a", 5000).scenes;
    expect(first.cuts).toEqual([{ start_ms: 4000, end_ms: 5000 }]);
    expect(second).not.toHaveProperty("cuts");
  });
  it("always produces a valid tour", () => {
    expect(validateTour({ schema: 2, scenes: splitScene([withCuts], "a", 5000).scenes }).ok).toBe(true);
  });
});

describe("splitAtCuts", () => {
  const h = (at_ms, node) => ({ at_ms, nodes: [node], edges: [] });
  const cut = (start_ms, end_ms) => ({ start_ms, end_ms });
  const base = (extra = {}) => scene("a", 10000, { highlights: [h(1000, "n1"), h(6000, "n2")], notes: "mine", ...extra });
  it("makes one scene for each kept part, in order, sharing the recording", () => {
    const r = splitAtCuts([base({ cuts: [cut(2000, 3000), cut(5000, 6500)] }), scene("z", null)], "a");
    expect(r.ok).toBe(true);
    expect(r.scenes.map((x) => x.trim)).toEqual([{ start_ms: 0, end_ms: 2000 }, { start_ms: 3000, end_ms: 5000 }, { start_ms: 6500, end_ms: 10000 }, undefined]);
    expect(r.scenes.map((x) => x.key).slice(0, 3)).toEqual(r.keys);
    expect(r.keys[0]).toBe("a");
    expect(r.scenes[1].title).toBe("A (part 2)");
    expect(r.scenes[2].title).toBe("A (part 3)");
    expect(r.scenes[1].recording).toEqual(r.scenes[0].recording);
    expect(r.scenes.slice(0, 3).every((x) => x.cuts === undefined)).toBe(true);
    expect(r.scenes[0].notes).toBe("mine");
    expect(r.scenes[1].notes).toBe("");
    expect(r.scenes[3].key).toBe("z");
  });
  it("sends highlights to their part and repeats the one in force", () => {
    const [one, two, three] = splitAtCuts([base({ cuts: [cut(2000, 3000), cut(5000, 6500)] })], "a").scenes;
    expect(one.highlights).toEqual([h(1000, "n1")]);
    expect(two.highlights).toEqual([h(3000, "n1")]);
    // the highlight at 6.0 s fell inside a skipped part, so it is the one in force when part 3 starts at 6.5 s
    expect(three.highlights).toEqual([h(6500, "n2")]);
  });
  it("starts or ends cleanly when a cut touches an end of the scene", () => {
    const r = splitAtCuts([base({ cuts: [cut(0, 1500), cut(9000, 10000)] })], "a");
    expect(r.scenes.map((x) => x.trim)).toEqual([{ start_ms: 1500, end_ms: 9000 }]);
  });
  it("works inside a trimmed scene and drops kept parts that are too short", () => {
    const r = splitAtCuts([base({ trim: { start_ms: 2000, end_ms: 9000 }, cuts: [cut(2100, 4000), cut(4100, 5000)] })], "a");
    expect(r.scenes.map((x) => x.trim)).toEqual([{ start_ms: 5000, end_ms: 9000 }]);
  });
  it("refuses a scene with nothing to split, without a recording, or all skipped", () => {
    expect(splitAtCuts([base()], "a").ok).toBe(false);
    expect(splitAtCuts([scene("s", null)], "s").message).toMatch(/recorded/);
    expect(splitAtCuts([base({ cuts: [cut(0, 10000)] })], "a").message).toMatch(/Everything/);
  });
  it("refuses when the tour would pass the scene limit", () => {
    const many = Array.from({ length: 30 }, (_, i) => scene(`s${i}`, null));
    many[0] = base({ key: "a", cuts: [cut(2000, 3000)] });
    expect(splitAtCuts(many, "a").message).toMatch(/up to 30/);
  });
});

describe("played time (the timeline closes up the cuts)", () => {
  const cut = (start_ms, end_ms) => ({ start_ms, end_ms });
  const cutScene = scene("a", 10000, { cuts: [cut(2000, 3000), cut(6000, 6500)] });
  it("draws the clip as long as it plays", () => {
    expect(playedLength(cutScene)).toBe(8500);
    expect(layoutClips([cutScene, scene("b", 4000)]).clips.map((c) => [c.at, c.length])).toEqual([[0, 8500], [8500, 4000]]);
  });
  it("counts only the time that has played before a point", () => {
    expect(playedOffset(cutScene, 1500)).toBe(1500);
    expect(playedOffset(cutScene, 2500)).toBe(2000);
    expect(playedOffset(cutScene, 3000)).toBe(2000);
    expect(playedOffset(cutScene, 7000)).toBe(5500);
    expect(playedOffset(cutScene, 99999)).toBe(8500);
  });
  it("starts from the trim, and is unchanged when nothing is cut", () => {
    expect(playedOffset(scene("a", 10000, { trim: { start_ms: 1000, end_ms: 9000 }, cuts: [cut(2000, 3000)] }), 4000)).toBe(2000);
    expect(playedLength(scene("a", 10000))).toBe(10000);
    expect(playedOffset(scene("c", null), 500)).toBe(0);
  });
  it("snaps to a highlight where it is drawn, after the cuts closed up", () => {
    const withMark = scene("a", 10000, { cuts: [cut(2000, 3000)], highlights: [{ at_ms: 4000, nodes: ["n"], edges: [] }] });
    const layout = layoutClips([withMark]);
    expect(snapPoints(layout, [withMark])).toContain(3000);
  });
});