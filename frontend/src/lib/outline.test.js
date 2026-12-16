import { describe, expect, it } from "vitest";
import { checkOutline, checkScene } from "../../../shared/storyboard.js";
import { validateTour } from "../../../shared/tour-schema.js";
import { addScene, builtToTourScene, isPlaceholder, moveScene, outlineFromProposal, placeholderContent, placeholderScenes, removeScene, replaceScene, setLook, setTitle, summarize, totalSeconds, updateScene } from "./outline.js";

const OUTLINE = {
  title: "NeuroSight",
  look: "calm",
  scenes: [
    { layout: "title", seconds: 4, purpose: "Open with the name of the platform" },
    { layout: "statement", seconds: 5, purpose: "Say what the problem is in a sentence" },
    { layout: "result", seconds: 6, purpose: "Show one scan with its confidence", picture: { path: "data/glioma.png" }, hints: ["README.md"] },
    { layout: "end", seconds: 4, purpose: "Close with the name and the line" },
  ],
};
const ok = (outline) => checkOutline(outline).ok;

describe("editing an outline", () => {
  it("changes a scene's layout, length and purpose, and leaves the others and the original alone", () => {
    const next = updateScene(OUTLINE, 1, { layout: "steps", seconds: 8, purpose: "List the stages in order" });
    expect(next.scenes[1]).toMatchObject({ layout: "steps", seconds: 8, purpose: "List the stages in order" });
    expect(next.scenes[0]).toEqual(OUTLINE.scenes[0]);
    expect(OUTLINE.scenes[1].layout).toBe("statement");
    expect(ok(next)).toBe(true);
  });
  it("ignores a layout that does not exist and a scene that is not there", () => {
    expect(updateScene(OUTLINE, 1, { layout: "slideshow" }).scenes[1].layout).toBe("statement");
    expect(updateScene(OUTLINE, 9, { seconds: 3 })).toBe(OUTLINE);
  });
  it("moves a scene, and keeps everything else in order", () => {
    const next = moveScene(OUTLINE, 1, 2);
    expect(next.scenes.map((scene) => scene.layout)).toEqual(["title", "result", "statement", "end"]);
    expect(moveScene(OUTLINE, 1, 1)).toBe(OUTLINE);
    expect(moveScene(OUTLINE, 0, 9)).toBe(OUTLINE);
  });
  it("removes a scene but never the last one left", () => {
    expect(removeScene(OUTLINE, 1).scenes).toHaveLength(3);
    expect(removeScene({ ...OUTLINE, scenes: [OUTLINE.scenes[0]] }, 0).scenes).toHaveLength(1);
  });
  it("adds a scene before the end card, so the closing scene stays last, and stops at ten", () => {
    const next = addScene(OUTLINE, "stats");
    expect(next.scenes.map((scene) => scene.layout)).toEqual(["title", "statement", "result", "stats", "end"]);
    expect(next.scenes.at(-1).layout).toBe("end");
    let full = OUTLINE;
    for (let i = 0; i < 12; i += 1) full = addScene(full, "statement");
    expect(full.scenes).toHaveLength(10);
  });
  it("changes the title and the look, and adds up the seconds", () => {
    expect(setTitle(OUTLINE, "A new name").title).toBe("A new name");
    expect(setLook(OUTLINE, "punchy").look).toBe("punchy");
    expect(totalSeconds(OUTLINE)).toBe(19);
  });
  it("is refused by the same check as the helper's outline when the creator breaks a rule", () => {
    const broken = updateScene(OUTLINE, 1, { purpose: "short" });
    expect(checkOutline(broken).problems.join(" ")).toMatch(/scene 2: say in a sentence/);
    expect(checkOutline(moveScene(OUTLINE, 0, 1)).problems.join(" ")).toMatch(/title scene can only be the first/);
  });
});

describe("reading what the helper proposed", () => {
  it("keeps a good proposal as it is", () => {
    expect(outlineFromProposal({ kind: "outline", ...OUTLINE })).toEqual(OUTLINE);
  });
  it("still shows a proposal that breaks a rule, so the creator can repair it", () => {
    const outline = outlineFromProposal({ title: "N", scenes: [{ layout: "title", seconds: 3, purpose: "x" }, { layout: "nonsense", seconds: 3, purpose: "y" }] });
    expect(outline.scenes).toHaveLength(1);
    expect(outline.title).toBe("N");
  });
});

describe("placeholders", () => {
  it("make one scene for each outline scene, as the tour format accepts, with its length", () => {
    const content = placeholderContent(OUTLINE);
    expect(content.scenes).toHaveLength(4);
    expect(content.scenes[2].duration_ms).toBe(6000);
    expect(content.scenes.map((scene) => scene.key)).toEqual(["scene-1", "scene-2", "scene-3", "scene-4"]);
    expect(validateTour(content).errors).toEqual([]);
    expect(content.fx).toMatchObject({ hud: true, backdrop: "depth" });
  });
  it("are recognised until the scene is built or touched", () => {
    const [first] = placeholderScenes(OUTLINE);
    expect(isPlaceholder(first)).toBe(true);
    expect(isPlaceholder({ ...first, layers: [...first.layers, { key: "layer-1" }] })).toBe(false);
    expect(isPlaceholder({ ...first, layers: [] })).toBe(false);
  });
  it("say what they are waiting for", () => {
    expect(placeholderScenes(OUTLINE)[2].title).toMatch(/^Result: Show one scan/);
  });
});

describe("a built scene replaces its placeholder", () => {
  const built = checkScene({ layout: "statement", seconds: 5, lines: ["A classifier answers which class", "It cannot say when it is unsure"], narration: "Hello there." }).scene;
  const scene = builtToTourScene({ built, index: 1, look: "calm" });
  it("is numbered by where it sits and is a scene the tour format accepts", () => {
    expect(scene.key).toBe("scene-2");
    expect(scene.layers.find((layer) => layer.style === "numeral").text).toBe("02");
    expect(scene.duration_ms).toBe(5000);
    expect(scene.notes).toBe("Hello there.");
  });
  it("goes in at its own place and nowhere else", () => {
    const draft = placeholderContent(OUTLINE);
    const replaced = replaceScene(draft, 1, scene);
    expect(replaced.ok).toBe(true);
    expect(replaced.content.scenes[1]).toBe(scene);
    expect(replaced.content.scenes[0]).toBe(draft.scenes[0]);
    expect(replaced.content.scenes[3]).toBe(draft.scenes[3]);
    expect(validateTour(replaced.content).errors).toEqual([]);
  });
  it("never overwrites a scene the creator has already changed, and says it was kept", () => {
    const draft = placeholderContent(OUTLINE);
    draft.scenes[1] = { ...draft.scenes[1], layers: [{ key: "layer-1", kind: "text", text: "Mine", size: "small", style: "plain", x: 0, y: 0, w: 1000 }] };
    const replaced = replaceScene(draft, 1, scene);
    expect(replaced.ok).toBe(false);
    expect(replaced.kept).toBe(true);
    expect(replaced.content).toBe(draft);
  });
  it("is not put in when the scene is gone from the tour", () => {
    const draft = placeholderContent(OUTLINE);
    draft.scenes.splice(1, 1);
    const replaced = replaceScene(draft, 1, scene);
    expect(replaced.ok).toBe(false);
    expect(replaced.kept).toBeUndefined();
  });
});

describe("summarize", () => {
  it("counts the scenes in each state, and says when every one is finished", () => {
    expect(summarize([{ status: "ready" }, { status: "building" }, { status: "waiting" }, { status: "failed" }])).toEqual({ ready: 1, failed: 1, building: 1, waiting: 1, total: 4, finished: false });
    expect(summarize([{ status: "ready" }, { status: "failed" }]).finished).toBe(true);
    expect(summarize([]).finished).toBe(true);
  });
});
