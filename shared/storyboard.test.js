import { describe, expect, it } from "vitest";
import { LOOKS, OUTLINE_LIMITS, STORYBOARD_LIMITS, cameraFor, checkOutline, checkScene, checkStoryboard, layersFor, missingNumbers, outlinePictureProblems, quotedStrings, sceneGoal, shortenScene, fitText, storyboardToScenes, tourSettingsFor } from "./storyboard.js";
import { validateTour } from "./tour-schema.js";

const DIAGRAM = { name: "Flow", nodes: [{ id: "a", label: "A", references: [] }], edges: [] };
const board = (scenes, extra = {}) => ({ title: "How it works", scenes, ...extra });
const good = () =>
  board([
    { layout: "title", seconds: 3, lines: ["SNOW", "Walk through code, out loud"] },
    { layout: "statement", seconds: 5, lines: ["Reading code alone is slow", "New people open the repository", "Then ask someone"] },
    { layout: "diagram", seconds: 8, lines: ["Every box points at real lines"], diagram: DIAGRAM },
    { layout: "end", seconds: 4, lines: ["SNOW", "Record once, share a link", "snow.amplify.app"] },
  ]);

describe("checkStoryboard", () => {
  it("accepts a well formed storyboard and keeps the diagram", () => {
    const result = checkStoryboard(good());
    expect(result.ok).toBe(true);
    expect(result.storyboard.scenes).toHaveLength(4);
    expect(result.storyboard.scenes[2].diagram).toEqual(DIAGRAM);
    expect(result.storyboard.scenes[0]).not.toHaveProperty("diagram");
  });
  it("tidies spaces and drops empty lines", () => {
    const input = good();
    input.scenes[1].lines = ["  Reading   code alone ", "", "   "];
    expect(checkStoryboard(input).storyboard.scenes[1].lines).toEqual(["Reading code alone"]);
  });
  it("needs 3 to 10 scenes", () => {
    expect(checkStoryboard(board(good().scenes.slice(0, 2))).problems[0]).toMatch(/3 to 10 scenes/);
    const many = Array.from({ length: 11 }, () => ({ layout: "statement", seconds: 2, lines: ["x"] }));
    expect(checkStoryboard(board(many)).ok).toBe(false);
  });
  it("refuses an unknown layout, with the scene number", () => {
    const input = good();
    input.scenes[1].layout = "zoom";
    expect(checkStoryboard(input).problems.join(" ")).toMatch(/scene 2: layout must be one of/);
  });
  it("keeps a title first and an end card last", () => {
    const input = good();
    input.scenes.reverse();
    const problems = checkStoryboard(input).problems.join(" ");
    expect(problems).toMatch(/title scene can only be the first/);
    expect(problems).toMatch(/end scene can only be the last/);
  });
  it("keeps seconds between 2 and 20", () => {
    for (const seconds of [1, 21, "x", null]) {
      const input = good();
      input.scenes[1].seconds = seconds;
      expect(checkStoryboard(input).problems.join(" "), String(seconds)).toMatch(/seconds must be from 2 to 20/);
    }
  });
  it("shortens scenes that add up to more than the limit, instead of sending the plan back", () => {
    const scenes = Array.from({ length: 10 }, (_, i) => ({ layout: "statement", seconds: 20, lines: [`Point ${i}`] }));
    const checked = checkStoryboard(board(scenes));
    expect(checked.ok).toBe(true);
    expect(checked.storyboard.scenes.reduce((sum, scene) => sum + scene.seconds, 0)).toBe(STORYBOARD_LIMITS.maxTotalSeconds);
  });
  it("counts lines per layout and their lengths", () => {
    const input = good();
    input.scenes[0].lines = ["one", "two", "three"];
    input.scenes[1].lines = ["x".repeat(STORYBOARD_LIMITS.firstLine + 1)];
    const problems = checkStoryboard(input).problems.join(" ");
    expect(problems).toMatch(/title scene needs 1 to 2 lines/);
    expect(problems).toMatch(/line 1: at most 70 characters/);
  });
  it("refuses dashes used as punctuation", () => {
    const input = good();
    input.scenes[1].lines = ["Slow \u2014 and costly"];
    input.title = "A \u2013 B";
    const problems = checkStoryboard(input).problems.join(" ");
    expect(problems).toMatch(/line 1: do not use dashes/);
    expect(problems).toMatch(/title: do not use dashes/);
  });
  it("refuses a file path as on-screen text, but not a web address or a plain sentence", () => {
    const input = good();
    input.scenes[1].lines = ["Upload CSV file via API endpoint.", "app/routers/jobs.py"];
    expect(checkStoryboard(input).problems.join(" ")).toMatch(/scene 2, line 2: do not put a file path on screen/);
    const fine = good();
    fine.scenes[1].lines = ["The API stores the file, then queues a job", "Open github.com/you/project to read it", "It reads and/or writes rows"];
    expect(checkStoryboard(fine).ok).toBe(true);
  });
  it("needs a diagram on a diagram scene and allows at most three", () => {
    const missing = good();
    delete missing.scenes[2].diagram;
    expect(checkStoryboard(missing).problems.join(" ")).toMatch(/needs a diagram/);
    const four = board([{ layout: "title", seconds: 2, lines: ["T"] }, ...Array.from({ length: 4 }, () => ({ layout: "diagram", seconds: 3, lines: ["c"], diagram: DIAGRAM }))]);
    expect(checkStoryboard(four).problems.join(" ")).toMatch(/at most 3 diagram scenes/);
  });
  it("is not fooled by missing or odd input", () => {
    for (const input of [null, undefined, "x", 4, {}, { scenes: "no" }]) expect(checkStoryboard(input).ok).toBe(false);
  });
});

describe("narration", () => {
  const withNarration = (text, seconds = 5) => {
    const input = good();
    input.scenes[1].narration = text;
    input.scenes[1].seconds = seconds;
    return input;
  };
  it("is kept, tidied, and optional", () => {
    expect(checkStoryboard(withNarration("  We clean   the rows first. ")).storyboard.scenes[1].narration).toBe("We clean the rows first.");
    expect(checkStoryboard(good()).storyboard.scenes[1]).not.toHaveProperty("narration");
  });
  it("becomes the scene's script (its notes)", () => {
    const scenes = storyboardToScenes(checkStoryboard(withNarration("We clean the rows first.")).storyboard, [null, null, null, null]);
    expect(scenes[1].notes).toBe("We clean the rows first.");
    expect(scenes[0].notes).toBe("");
    expect(validateTour({ schema: 2, scenes }).ok).toBe(true);
  });
  it("is refused when too long, with dashes, or reading out a file path", () => {
    expect(checkStoryboard(withNarration("x ".repeat(400))).problems.join(" ")).toMatch(/narration is at most 600/);
    expect(checkStoryboard(withNarration("Fast \u2014 and clean.")).problems.join(" ")).toMatch(/dashes as punctuation in the narration/);
    expect(checkStoryboard(withNarration("Open app/routers/jobs.py and read it.")).problems.join(" ")).toMatch(/file path aloud/);
  });
  it("makes a scene as long as its words need instead of sending the model back", () => {
    const talky = Array.from({ length: 60 }, () => "word").join(" ");
    const checked = checkStoryboard(withNarration(talky, 5));
    expect(checked.ok).toBe(true);
    expect(checked.storyboard.scenes[1].seconds).toBe(18);
    expect(checkStoryboard(withNarration(talky, 20)).storyboard.scenes[1].seconds).toBe(20);
  });
  it("refuses words that would not fit even the longest scene", () => {
    const rambling = Array.from({ length: 90 }, () => "word").join(" ");
    expect(checkStoryboard(withNarration(rambling, 5)).problems.join(" ")).toMatch(/too many for one scene/);
  });
  it("still keeps a video that must be short to its length, after making scenes longer", () => {
    const wordy = { title: "Short", scenes: [{ layout: "title", seconds: 3, lines: ["Name"], narration: "word ".repeat(30).trim() }, { layout: "statement", seconds: 4, lines: ["Idea"], narration: "word ".repeat(30).trim() }, { layout: "end", seconds: 3, lines: ["End"], narration: "word ".repeat(30).trim() }] };
    const checked = checkStoryboard(wordy, { maxSeconds: 20 });
    expect(checked.ok).toBe(false);
    expect(checked.problems.join(" ")).toMatch(/add up to 3\d seconds|narration adds up to 90 words/);
  });
});
describe("storyboardToScenes", () => {
  const scenes = () => storyboardToScenes(checkStoryboard(good()).storyboard, [null, null, "11111111-1111-4111-8111-111111111111", null]);
  it("makes scenes that pass the tour format", () => {
    const result = validateTour({ schema: 2, scenes: scenes() });
    expect(result.errors ?? []).toEqual([]);
    expect(result.ok).toBe(true);
  });
  it("gives every scene its own length so the tour plays by itself", () => {
    expect(scenes().map((scene) => scene.duration_ms)).toEqual([3000, 5000, 8000, 4000]);
  });
  it("points only the diagram scene at a diagram", () => {
    expect(scenes().map((scene) => scene.diagram_id)).toEqual([null, null, "11111111-1111-4111-8111-111111111111", null]);
  });
  it("names scenes after their headline or diagram", () => {
    expect(scenes().map((scene) => scene.title)).toEqual(["SNOW", "Reading code alone is slow", "Flow", "SNOW"]);
  });
  it("centers title and end text, left-aligns statements, and puts the caption in a pill", () => {
    const [title, statement, diagram, end] = scenes();
    expect(title.layers.filter((layer) => layer.kind === "text").every((layer) => layer.align === "center")).toBe(true);
    // The words are left-aligned; only the giant number behind them sits on the right.
    expect(statement.layers.filter((layer) => layer.kind === "text" && layer.style !== "numeral").every((layer) => layer.align === undefined)).toBe(true);
    expect(diagram.layers[0]).toMatchObject({ style: "pill", align: "center" });
    expect(end.layers.filter((layer) => layer.kind === "text").map((layer) => layer.style)).toEqual(["display", "plain", "pill"]);
  });
  it("gives a title and an end card a headline in the display serif, a rule that draws itself, then the lines below", () => {
    const [title, , , end] = scenes();
    for (const scene of [title, end]) {
      expect(scene.layers[0]).toMatchObject({ kind: "text", style: "display" });
      expect(scene.layers[1]).toMatchObject({ kind: "shape", shape: "rect", animate: { in: "wipe" } });
      expect(scene.layers.slice(2).every((layer) => (layer.start_ms ?? 0) > (scene.layers[1].start_ms ?? 0))).toBe(true);
      expect(scene.layers[1].y).toBeGreaterThan(scene.layers[0].y);
    }
  });
  it("gives layers unique keys inside each scene", () => {
    for (const scene of scenes()) expect(new Set(scene.layers.map((layer) => layer.key)).size).toBe(scene.layers.length);
  });
  it("keeps a statement's lines from overlapping", () => {
    const ys = layersFor({ layout: "statement", lines: ["a", "b", "c", "d"] }).map((layer) => layer.y);
    expect(Math.max(...ys)).toBeLessThan(9200);
    expect(ys).toEqual([...ys].sort((p, q) => p - q));
    expect(new Set(ys).size).toBe(ys.length);
  });
});

describe("picture scenes (an image from the repository)", () => {
  const ASSET = "5b1f0d6e-0000-4000-8000-0000000000aa";
  const withPicture = (picture) => {
    const input = good();
    input.scenes.splice(2, 0, { layout: "picture", seconds: 4, lines: ["The logo, as shipped"], ...(picture ? { picture } : {}) });
    return input;
  };
  it("accepts a picture scene with the image path and keeps it", () => {
    const result = checkStoryboard(withPicture({ path: "assets/logo.png" }));
    expect(result.ok).toBe(true);
    expect(result.storyboard.scenes[2].picture).toEqual({ path: "assets/logo.png" });
  });
  it("needs a safe path", () => {
    expect(checkStoryboard(withPicture(null)).problems.join(" ")).toMatch(/picture\.path/);
    expect(checkStoryboard(withPicture({ path: "../secret.png" })).ok).toBe(false);
    expect(checkStoryboard(withPicture({ path: "/etc/x.png" })).ok).toBe(false);
  });
  it("allows at most four picture scenes", () => {
    const input = good();
    const picture = { layout: "picture", seconds: 2, lines: ["x"], picture: { path: "a.png" } };
    input.scenes.splice(1, 0, picture, picture, picture, picture, picture);
    expect(checkStoryboard(input).problems.join(" ")).toMatch(/at most 4 picture scenes/);
  });
  it("lays the picture over a caption, and shows only the caption when there is no picture yet", () => {
    const scene = checkStoryboard(withPicture({ path: "assets/logo.png" })).storyboard.scenes[2];
    const layers = layersFor(scene, (path) => (path === "assets/logo.png" ? ASSET : null));
    expect(layers[0]).toMatchObject({ kind: "image", asset: ASSET, x: 500, w: 9000, fit_bottom: 7600 });
    expect(layers[1]).toMatchObject({ kind: "text", style: "pill" });
    expect(layersFor(scene)).toHaveLength(1);
  });
  it("becomes a scene that the tour format accepts", () => {
    const board_ = checkStoryboard(withPicture({ path: "assets/logo.png" })).storyboard;
    const content = { schema: 2, scenes: storyboardToScenes(board_, [], { "assets/logo.png": ASSET }) };
    expect(validateTour(content).ok).toBe(true);
    expect(content.scenes[2].layers.some((layer) => layer.kind === "image" && layer.asset === ASSET)).toBe(true);
  });
});

describe("the look of the whole video", () => {
  const asTour = (look) => {
    const checked = checkStoryboard({ ...good(), look });
    expect(checked.ok).toBe(true);
    return { schema: 2, scenes: storyboardToScenes(checked.storyboard, [], {}), ...tourSettingsFor(checked.storyboard.look) };
  };
  it("is lively when the model says nothing, and refuses a word it does not know", () => {
    expect(checkStoryboard(good()).storyboard.look).toBe("lively");
    const bad = checkStoryboard({ ...good(), look: "wild" });
    expect(bad.ok).toBe(false);
    expect(bad.problems.join(" ")).toMatch(/look must be one of calm, lively, punchy/);
  });
  it("makes a valid tour for each look", () => {
    for (const look of LOOKS) expect(validateTour(asTour(look)).errors).toEqual([]);
  });
  it("lively is the base: no camera, no transition, the layers as they were", () => {
    const tour = asTour("lively");
    expect(tour.scenes.every((scene) => scene.camera === undefined)).toBe(true);
    expect(tour.transition).toBeUndefined();
    expect(tourSettingsFor("lively")).toEqual({ fx: { vignette: true, glow: true, breathe: true, clean_boxes: true, hud: true, backdrop: "depth" } });
  });
  it("every look sets only effects that cost almost nothing to export", () => {
    for (const look of LOOKS) {
      const { fx } = tourSettingsFor(look);
      // The monitor frame and the plain "depth" backdrop are cheap; the other backdrops, grain and blur are not.
      expect(fx.hud).toBe(true);
      expect(fx.backdrop).toBe("depth");
      expect(fx.grain).toBeUndefined();
      expect(fx.motion_blur).toBeUndefined();
    }
  });
  it("calm fades everything in slowly, and sets a fade between scenes", () => {
    const tour = asTour("calm");
    const entrances = tour.scenes.flatMap((scene) => scene.layers.map((layer) => layer.animate));
    expect(entrances.length).toBeGreaterThan(0);
    expect(entrances.every((a) => a.in === "fade" && a.ms === 1000)).toBe(true);
    expect(tour.transition).toEqual({ type: "fade", ms: 700 });
  });
  it("punchy is quick, overshoots, pushes the camera in, and slides between scenes", () => {
    const tour = asTour("punchy");
    const entrances = tour.scenes.flatMap((scene) => scene.layers.map((layer) => layer.animate));
    expect(entrances.every((a) => a.ms === 450 && a.ease === "back")).toBe(true);
    expect(tour.scenes[0].camera).toEqual({ move: "push-in", amount: 12 });
    expect(tour.scenes.at(-1).camera).toBeUndefined();
    expect(tour.transition.type).toBe("slide");
    expect(tour.caption_style).toBe("pop");
  });
  it("brings lines in sooner for punchy and later for calm", () => {
    const scene = { layout: "statement", seconds: 6, lines: ["One", "Two", "Three"] };
    const startOf = (look) => layersFor(scene, () => null, look).map((layer) => layer.start_ms ?? 0);
    const base = startOf("lively");
    expect(startOf("punchy").every((at, i) => at <= base[i])).toBe(true);
    expect(startOf("calm").every((at, i) => at >= base[i])).toBe(true);
  });
  it("lets a repository picture drift, more for punchy than for calm", () => {
    const scene = { layout: "picture", seconds: 6, lines: ["The logo"], picture: { path: "logo.png" } };
    const drift = (look) => layersFor(scene, () => "11111111-1111-1111-1111-111111111111", look).find((layer) => layer.kind === "image").animate.drift;
    expect(drift("lively")).toBeUndefined();
    expect(drift("calm").to).toBeLessThan(drift("punchy").to);
  });
  it("camera moves only where the look wants them", () => {
    expect(cameraFor({ layout: "diagram" }, "calm")).toEqual({ move: "push-in", amount: 6 });
    expect(cameraFor({ layout: "title" }, "calm")).toBeNull();
    expect(cameraFor({ layout: "title" }, "lively")).toBeNull();
  });
});
describe("a video of a set length", () => {
  const scene = (layout, seconds, lines) => ({ layout, seconds, lines, narration: "Short words here." });
  const ten = (...seconds) => ({ title: "Short", scenes: [scene("title", seconds[0], ["Name"]), scene("statement", seconds[1], ["One idea"]), scene("end", seconds[2], ["Name"])] });
  it("accepts scenes that add up to the length", () => {
    expect(checkStoryboard(ten(3, 4, 3), { maxSeconds: 10 }).ok).toBe(true);
  });
  it("shortens the scenes with the most room when they add up to more, never below the shortest scene", () => {
    const checked = checkStoryboard(ten(4, 8, 4), { maxSeconds: 10 });
    expect(checked.ok).toBe(true);
    const seconds = checked.storyboard.scenes.map((scene) => scene.seconds);
    expect(seconds.reduce((sum, value) => sum + value, 0)).toBe(10);
    expect(Math.min(...seconds)).toBeGreaterThanOrEqual(STORYBOARD_LIMITS.minSeconds);
    expect(seconds[1]).toBeLessThan(8);
  });
  it("does not shorten a scene below what its own narration needs", () => {
    const wordy = ten(4, 10, 4);
    wordy.scenes[1].narration = Array.from({ length: 21 }, (_, i) => `w${i}`).join(" ");
    const checked = checkStoryboard(wordy, { maxSeconds: 16 });
    expect(checked.ok).toBe(true);
    expect(checked.storyboard.scenes[1].seconds).toBeGreaterThanOrEqual(Math.ceil((21 - 6) / STORYBOARD_LIMITS.wordsPerSecond));
  });
  it("sends a plan back, saying to use fewer scenes, when even the shortest scenes do not fit", () => {
    const crowded = { title: "Short", scenes: [scene("title", 2, ["Name"]), ...[1, 2, 3, 4].map((n) => scene("statement", 2, [`Idea ${n}`])), scene("end", 2, ["Name"])] };
    const checked = checkStoryboard(crowded, { maxSeconds: 10 });
    expect(checked.ok).toBe(false);
    expect(checked.problems.join(" ")).toMatch(/12 seconds even at their shortest\. Keep the whole video to 10 seconds or less: use fewer scenes/);
  });
  it("refuses narration that is too long to say in the time, and says how many words fit", () => {
    const wordy = ten(3, 4, 3);
    wordy.scenes.forEach((scene) => { scene.narration = "one two three four five six seven eight nine ten eleven twelve"; });
    const checked = checkStoryboard(wordy, { maxSeconds: 10 });
    expect(checked.ok).toBe(false);
    expect(checked.problems.join(" ")).toMatch(/36 words, but a 10 second video can hold about 30.*Cut at least 6 words/);
  });
  it("never allows more than the general limit, and without a length it is unchanged", () => {
    expect(checkStoryboard(ten(4, 5, 4), {}).ok).toBe(true);
    expect(checkStoryboard(ten(20, 20, 20), { maxSeconds: 900 }).ok).toBe(true);
  });
  it("can insist on a diagram scene, and says what it should look like", () => {
    const without = ten(3, 4, 3);
    const checked = checkStoryboard(without, { maxSeconds: 10, needDiagram: true });
    expect(checked.ok).toBe(false);
    expect(checked.problems.join(" ")).toMatch(/diagram scene.*3 or 4 boxes/);
    expect(checkStoryboard(without, { maxSeconds: 10 }).ok).toBe(true);
  });
});
describe("title problems say what is wrong", () => {
  it("says a missing title is missing, and where to put it", () => {
    const input = good();
    delete input.title;
    expect(checkStoryboard(input).problems.join(" ")).toMatch(/title is missing.*top level.*next to "scenes"/);
  });
  it("says how long a title that is too long is", () => {
    const input = good();
    input.title = "x".repeat(130);
    expect(checkStoryboard(input).problems.join(" ")).toMatch(/title must be 1 to 120 characters, it is 130/);
  });
});

describe("designed scenes: result, steps and stats", () => {
  const ENDS = { layout: "end", seconds: 3, lines: ["NeuroSight"] };
  const START = { layout: "title", seconds: 3, lines: ["NeuroSight"] };
  const result = { layout: "result", seconds: 5, lines: ["Brain MRI"], picture: { path: "data/samples/glioma.jpg", heat: { x: 52, y: 40, r: 20 } }, result: { heading: "Glioma", badge: "Confident", note: "Prediction set: Glioma only.", rows: [{ label: "Confidence", value: 99.08, text: "99.08%" }, { label: "Ensemble", value: 96.75, text: "96.75%" }] } };
  const steps = { layout: "steps", seconds: 5, lines: ["Eight layers"], steps: [{ label: "Quality gate", detail: "Blur, contrast, size" }, { label: "Ensemble" }, { label: "Calibration" }] };
  const stats = { layout: "stats", seconds: 4, lines: ["Measured"], stats: [{ value: "96.75%", label: "Brain accuracy" }, { value: "82.00%", label: "Chest accuracy" }] };
  const plan = (...middle) => ({ title: "NeuroSight", scenes: [START, ...middle, ENDS] });
  const problems = (input, options) => checkStoryboard(input, options).problems?.join(" | ") ?? "";
  it("accepts the three layouts and keeps their content", () => {
    const checked = checkStoryboard(plan(result, steps, stats));
    expect(checked.ok).toBe(true);
    const [, r, s, t] = checked.storyboard.scenes;
    expect(r.result.rows).toHaveLength(2);
    expect(r.picture).toEqual({ path: "data/samples/glioma.jpg", heat: { x: 52, y: 40, r: 20 } });
    expect(s.steps.map((step) => step.label)).toEqual(["Quality gate", "Ensemble", "Calibration"]);
    expect(t.stats[1]).toEqual({ value: "82.00%", label: "Chest accuracy" });
  });
  it("makes tour scenes the schema accepts", () => {
    const checked = checkStoryboard(plan(result, steps, stats));
    const scenes = storyboardToScenes(checked.storyboard, [], { "data/samples/glioma.jpg": "5b1f0d6e-0000-4000-8000-0000000000aa" });
    expect(validateTour({ schema: 2, scenes }).errors).toEqual([]);
    const kinds = scenes.map((scene) => scene.layers.map((layer) => layer.kind));
    expect(kinds[1]).toEqual(expect.arrayContaining(["text", "image", "result"]));
    expect(kinds[2]).toContain("steps");
    expect(kinds[3]).toContain("stats");
  });
  it("puts a heat spot on the picture, and shows a result card alone when there is no picture", () => {
    const withHeat = layersFor(checkStoryboard(plan(result)).storyboard.scenes[1], () => "5b1f0d6e-0000-4000-8000-0000000000aa");
    expect(withHeat.find((layer) => layer.kind === "image").heat).toEqual({ x: 52, y: 40, r: 20 });
    const alone = layersFor({ ...checkStoryboard(plan(result)).storyboard.scenes[1], picture: undefined }, () => null);
    expect(alone.some((layer) => layer.kind === "image")).toBe(false);
    expect(alone.find((layer) => layer.kind === "result").x).toBeLessThan(3000);
  });
  it("refuses a bar that does not match its figure", () => {
    const bad = { ...result, result: { ...result.result, rows: [{ label: "Confidence", value: 40, text: "99.08%" }] } };
    expect(problems(plan(bad))).toMatch(/bar value 40 does not match the figure 99.08%/);
  });
  it("refuses empty, too many and malformed blocks, and says what to send", () => {
    expect(problems(plan({ ...result, result: { heading: "G", rows: [] } }))).toMatch(/give 1 to 6 rows/);
    expect(problems(plan({ ...steps, steps: [{ label: "One" }] }))).toMatch(/give 2 to 8 steps/);
    expect(problems(plan({ ...stats, stats: [] }))).toMatch(/give 1 to 4 stats/);
    expect(problems(plan({ ...result, result: undefined }))).toMatch(/heading is missing/);
    expect(problems(plan({ ...result, picture: { path: "../x.png" } }))).toMatch(/picture.path must be the path of an image/);
    expect(problems(plan({ ...result, picture: { path: "a.png", heat: { x: 500, y: 1, r: 20 } } }))).toMatch(/picture.heat is/);
  });
  it("keeps the writing rules inside the blocks", () => {
    const dashed = { ...stats, stats: [{ value: "1%", label: "Fast \u2014 and safe" }] };
    expect(problems(plan(dashed))).toMatch(/must not use dashes/);
    const path = { ...steps, steps: [{ label: "src/server/raids.ts" }, { label: "B" }] };
    expect(problems(plan(path))).toMatch(/must not be a file path/);
  });
  it("allows at most four of these scenes", () => {
    expect(problems(plan(steps, steps, steps, steps, steps))).toMatch(/at most 4 result, steps or stats scenes/);
  });
});

describe("figures must come from what the agent read", () => {
  const CORPUS = "The ensemble reaches 96.75% on brain MRI, and the novelty AUROC is 0.9538. 17 sources, 1,600 test images.";
  const grounded = (text) => missingNumbers(text, CORPUS);
  const stat = (value) => ({ title: "N", scenes: [{ layout: "title", seconds: 3, lines: ["N"] }, { layout: "stats", seconds: 4, lines: ["Measured"], stats: [{ value, label: "x" }] }, { layout: "end", seconds: 3, lines: ["N"] }] });
  it("passes figures that appear in what was read, with or without a thousands comma", () => {
    expect(missingNumbers("96.75% and 0.9538 and 17", CORPUS)).toEqual([]);
    expect(missingNumbers("1600 images", CORPUS)).toEqual([]);
  });
  it("names the figures that are nowhere", () => {
    expect(missingNumbers("98.2% accurate", CORPUS)).toEqual(["98.2"]);
  });
  it("refuses a result row whose figure is a word, because its bar would be made up", () => {
    const row = (text) => ({ layout: "result", seconds: 4, lines: ["R"], result: { heading: "G", rows: [{ label: "Base model", value: 70, text }] } });
    const refused = checkScene(row("From CNNs"));
    expect(refused.ok).toBe(false);
    expect(refused.problems.join(" ")).toMatch(/not a figure/);
    expect(checkScene({ ...row("96.75%"), result: { heading: "G", rows: [{ label: "Accuracy", value: 96.75, text: "96.75%" }] } }).ok).toBe(true);
  });
  it("refuses tool-call syntax that leaked into a line or the narration", () => {
    const scene = (lines, narration = "Fine.") => ({ layout: "statement", seconds: 4, lines, narration });
    expect(checkScene(scene(["Grad-CAM heatmaps", "picture={", "path="])).ok).toBe(false);
    expect(checkScene(scene(["Fine"], "It shows {the result}.")).ok).toBe(false);
    expect(checkScene(scene(["Grad-CAM shows where the model looked"])).ok).toBe(true);
  });  it("refuses placeholder words as a figure, a line or narration", () => {
    const row = (text) => ({ layout: "result", seconds: 4, lines: ["R"], result: { heading: "G", rows: [{ label: "Calibration error", value: 0, text }] } });
    const refused = checkScene(row("TBD"));
    expect(refused.ok).toBe(false);
    expect(refused.problems.join(" ")).toMatch(/placeholder/);
    expect(checkScene({ layout: "statement", seconds: 4, lines: ["The error is yet to be determined"], narration: "Fine." }).ok).toBe(false);
    expect(checkScene({ layout: "statement", seconds: 4, lines: ["Fine"], narration: "Coming soon to a repository near you." }).ok).toBe(false);
    expect(checkScene({ layout: "statement", seconds: 4, lines: ["Calibration is measured on held out scans"], narration: "It is measured on held out scans." }).ok).toBe(true);
  });
  it("can require a narration, and refuses a card heading that repeats the headline", () => {
    const card = (heading, narration) => ({ layout: "result", seconds: 4, lines: ["Brain MRI results"], ...(narration ? { narration } : {}), result: { heading, rows: [{ label: "Accuracy", value: 96.75, text: "96.75%" }] } });
    expect(checkScene(card("Accuracy"), { needNarration: false }).ok).toBe(true);
    const silent = checkScene(card("Accuracy"), { needNarration: true });
    expect(silent.ok).toBe(false);
    expect(silent.problems.join(" ")).toMatch(/narration/);
    const twice = checkScene(card("brain mri results", "Accuracy is shown."), { needNarration: true });
    expect(twice.ok).toBe(false);
    expect(twice.problems.join(" ")).toMatch(/repeats the headline/);
    expect(checkScene(card("Accuracy", "Accuracy is shown."), { needNarration: true }).ok).toBe(true);
  });
  it("does not count a piece of a longer number as read", () => {
    // "75" is inside 96.75, "53" inside 0.9538, "960" inside 1,600 once the comma goes, "96" is the start of 96.75.
    expect(missingNumbers("75 and 53", CORPUS)).toEqual(["75", "53"]);
    expect(missingNumbers("96 percent", CORPUS)).toEqual(["96"]);
    expect(missingNumbers("a score of 17.", CORPUS)).toEqual([]);
  });
  it("ignores one-digit numbers such as a step count", () => {
    expect(missingNumbers("8 layers, 3 tiers", CORPUS)).toEqual([]);
  });
  it("sends back a figure the model invented, and says which", () => {
    const refused = checkStoryboard(stat("99.9%"), { grounded });
    expect(refused.ok).toBe(false);
    expect(refused.problems.join(" ")).toMatch(/"99.9" is not in anything you have read/);
    expect(checkStoryboard(stat("96.75%"), { grounded }).ok).toBe(true);
  });
  it("checks the lines and the narration too", () => {
    const input = stat("96.75%");
    input.scenes[0].lines = ["Reaches 99.99% on every scan"];
    expect(checkStoryboard(input, { grounded }).problems.join(" ")).toMatch(/scene 1, line 1: "99.99"/);
    input.scenes[0].lines = ["N"];
    input.scenes[0].narration = "It is right 87.5 percent of the time.";
    expect(checkStoryboard(input, { grounded }).problems.join(" ")).toMatch(/the narration: "87.5"/);
  });
  it("skips the check when nothing is passed", () => {
    expect(checkStoryboard(stat("99.9%")).ok).toBe(true);
  });
});

describe("words in quotation marks in the brief", () => {
  const brief = 'End with: "NeuroSight \u2014 Turning medical images into meaningful insights." Use the word "fast" once.';
  const plan = (last) => ({ title: "N", scenes: [{ layout: "title", seconds: 3, lines: ["N"] }, { layout: "statement", seconds: 3, lines: ["Why"] }, { layout: "end", seconds: 3, lines: [last] }] });
  it("finds the quoted line and ignores short emphasis", () => {
    expect(quotedStrings(brief)).toEqual(["NeuroSight \u2014 Turning medical images into meaningful insights."]);
  });
  it("keeps that exact line with its dash, and still refuses a dash anywhere else", () => {
    const line = "NeuroSight \u2014 Turning medical images into meaningful insights.";
    expect(checkStoryboard(plan(line), { verbatim: quotedStrings(brief) }).ok).toBe(true);
    expect(checkStoryboard(plan(line)).problems.join(" ")).toMatch(/do not use dashes/);
    expect(checkStoryboard(plan("Fast \u2014 and safe"), { verbatim: quotedStrings(brief) }).problems.join(" ")).toMatch(/do not use dashes/);
  });
  it("moves the block down when the headline is long enough to wrap", () => {
    const base = { layout: "steps", seconds: 4, lines: ["Short"], steps: [{ label: "A" }, { label: "B" }] };
    const at = (lines) => layersFor({ ...base, lines }).find((layer) => layer.kind === "steps").y;
    expect(at(["Eight layers make one answer accountable"])).toBeGreaterThan(at(["Short"]));
  });
  it("sets a long closing line smaller so it does not fill the frame", () => {
    const layers = layersFor({ layout: "end", seconds: 3, lines: ["NeuroSight \u2014 Turning medical images into meaningful insights."] });
    expect(layers[0].size).toBe("medium");
    expect(layersFor({ layout: "end", seconds: 3, lines: ["NeuroSight"] })[0].size).toBe("large");
  });
});

describe("text scenes are not slides", () => {
  const statement = { layout: "statement", seconds: 6, lines: ["A classifier answers which class", "It cannot say when it is out of its depth", "NeuroSight also says how much to trust the answer"] };
  const layers = (index) => layersFor(statement, () => null, "lively", index);
  it("puts a giant faint scene number behind the words, only when the scene number is known", () => {
    const behind = layers(3).filter((layer) => layer.behind);
    expect(behind).toHaveLength(1);
    expect(behind[0]).toMatchObject({ kind: "text", text: "03", style: "numeral", align: "right" });
    expect(layers(0).some((layer) => layer.behind)).toBe(false);
  });
  it("reveals the headline word by word and draws a rule under it", () => {
    const [, headline, rule] = layers(2);
    expect(headline.animate).toMatchObject({ in: "slide-up", text: "word" });
    expect(rule).toMatchObject({ kind: "shape", shape: "rect", animate: { in: "wipe" } });
    expect(rule.y).toBeGreaterThan(headline.y);
  });
  it("gives each supporting line its own marker that arrives with it", () => {
    const all = layers(2);
    const lines = all.filter((layer) => layer.kind === "text" && layer.size === "medium");
    const markers = all.filter((layer) => layer.shape === "diamond");
    expect(lines).toHaveLength(2);
    expect(markers).toHaveLength(2);
    lines.forEach((line, i) => expect(markers[i].start_ms).toBe(line.start_ms));
  });
  it("makes tours the schema accepts, with the monitor frame and the depth backdrop in their settings", () => {
    const board = { title: "N", scenes: [{ layout: "title", seconds: 3, lines: ["N"] }, statement, { layout: "end", seconds: 3, lines: ["N"] }] };
    const checked = checkStoryboard(board);
    const tour = { schema: 2, scenes: storyboardToScenes(checked.storyboard, [], {}), ...tourSettingsFor("lively") };
    expect(validateTour(tour).errors).toEqual([]);
    expect(tour.scenes[1].layers.some((layer) => layer.text === "02")).toBe(true);
  });
  it("keeps every layer of a statement inside the stage", () => {
    for (const layer of layers(2)) {
      expect(layer.x).toBeGreaterThanOrEqual(0);
      expect(layer.x + layer.w).toBeLessThanOrEqual(10000);
    }
  });
});

describe("the outline", () => {
  const outline = (scenes, extra = {}) => ({ title: "NeuroSight", look: "calm", scenes, ...extra });
  const scene = (layout, extra = {}) => ({ layout, seconds: 5, purpose: "Say what this scene is for", ...extra });
  const good = () => outline([scene("title"), scene("statement"), scene("diagram"), scene("result", { picture: { path: "data/glioma.jpg" }, hints: ["docs/results.md"] }), scene("end")]);
  const problems = (input, options) => checkOutline(input, options).problems?.join(" | ") ?? "";
  it("accepts a plain outline and keeps what the creator can see and change", () => {
    const checked = checkOutline(good());
    expect(checked.ok).toBe(true);
    expect(checked.outline.scenes[3]).toEqual({ layout: "result", seconds: 5, purpose: "Say what this scene is for", picture: { path: "data/glioma.jpg" }, hints: ["docs/results.md"] });
    expect(checked.outline.look).toBe("calm");
  });
  it("needs a title and three to ten scenes", () => {
    expect(problems(outline([scene("title"), scene("end")]))).toMatch(/Give 3 to 10 scenes \(there are 2\)/);
    expect(problems({ ...good(), title: "" })).toMatch(/title is missing/);
  });
  it("keeps the title scene first and the end scene last, and every purpose real", () => {
    expect(problems(outline([scene("statement"), scene("title"), scene("end")]))).toMatch(/title scene can only be the first/);
    expect(problems(outline([scene("title"), scene("end"), scene("statement")]))).toMatch(/end scene can only be the last/);
    expect(problems(outline([scene("title"), scene("statement", { purpose: "short" }), scene("end")]))).toMatch(/scene 2: say in a sentence/);
    expect(problems(outline([scene("title"), scene("statement", { purpose: "x".repeat(300) }), scene("end")]))).toMatch(/purpose is at most 220/);
  });
  it("checks seconds, the total, and the counts of each kind of scene", () => {
    expect(problems(outline([scene("title"), scene("statement", { seconds: 90 }), scene("end")]))).toMatch(/seconds must be from 2 to 20/);
    expect(problems(good(), { maxSeconds: 10 })).toMatch(/add up to 25 seconds. Keep the whole video to 10/);
    const many = outline([scene("title"), ...Array.from({ length: 5 }, () => scene("steps")), scene("end")]);
    expect(problems(many)).toMatch(/at most 4 result, steps or stats scenes/);
    expect(problems(outline([scene("title"), ...Array.from({ length: 4 }, () => scene("diagram")), scene("end")]))).toMatch(/at most 3 diagram scenes/);
  });
  it("refuses an unsafe picture path and too many files to read first", () => {
    expect(problems(outline([scene("title"), scene("picture", { picture: { path: "../secret.png" } }), scene("end")]))).toMatch(/picture.path must be the path of an image/);
    expect(problems(outline([scene("title"), scene("code", { hints: ["a.py", "b.py", "c.py", "d.py"] }), scene("end")]))).toMatch(/at most 3 files to read first/);
  });
  it("accepts a change the creator makes, by running the same check again", () => {
    const edited = good();
    edited.scenes[1].purpose = "A new sentence about why this matters";
    edited.scenes.splice(2, 1);
    expect(checkOutline(edited).ok).toBe(true);
    expect(checkOutline(edited).outline.scenes).toHaveLength(4);
  });
  it("has limits that match the plan's", () => {
    expect(OUTLINE_LIMITS.minScenes).toBe(STORYBOARD_LIMITS.minScenes);
    expect(OUTLINE_LIMITS.maxScenes).toBe(STORYBOARD_LIMITS.maxScenes);
  });
});

describe("one scene on its own", () => {
  const statement = { layout: "statement", seconds: 4, lines: ["A classifier answers which class", "It cannot say when it is unsure"] };
  it("is checked with the plan's writing rules, without the rules about the whole video", () => {
    expect(checkScene(statement).ok).toBe(true);
    expect(checkScene({ layout: "title", seconds: 3, lines: ["NeuroSight"] }).ok).toBe(true);
    expect(checkScene({ layout: "end", seconds: 3, lines: ["NeuroSight"] }).ok).toBe(true);
  });
  it("still refuses a dash, a made up figure and a bar that does not match", () => {
    expect(checkScene({ ...statement, lines: ["Fast \u2014 and safe"] }).problems.join(" ")).toMatch(/do not use dashes/);
    expect(checkScene({ layout: "stats", seconds: 4, lines: ["Measured"], stats: [{ value: "99.9%", label: "x" }] }, { grounded: () => ["99.9"] }).problems.join(" ")).toMatch(/"99.9" is not in anything you have read/);
    const bar = { layout: "result", seconds: 4, lines: ["R"], result: { heading: "G", rows: [{ label: "c", value: 40, text: "99.08%" }] } };
    expect(checkScene(bar).problems.join(" ")).toMatch(/does not match the figure/);
  });
  it("keeps a closing line the brief quoted, with its dash", () => {
    const line = "NeuroSight \u2014 Turning medical images into meaningful insights.";
    expect(checkScene({ layout: "end", seconds: 3, lines: [line] }, { verbatim: [line] }).ok).toBe(true);
  });
  it("is numbered by where it sits in the video when it becomes a tour scene", () => {
    const checked = checkScene(statement).scene;
    const [made] = storyboardToScenes({ look: "lively", scenes: [checked] }, [], {}, { offset: 3 });
    expect(made.key).toBe("scene-4");
    expect(made.layers.find((layer) => layer.style === "numeral").text).toBe("04");
  });
});

describe("what a scene builder is told", () => {
  const outline = { title: "NeuroSight", look: "lively", scenes: [{ layout: "title", seconds: 4, purpose: "Open with the name" }, { layout: "result", seconds: 6, purpose: "Show one prediction with its confidence", picture: { path: "data/glioma.jpg" }, hints: ["README.md"] }, { layout: "end", seconds: 4, purpose: "Close with the name" }] };
  it("names the brief, lists every scene, and says which one to build", () => {
    const goal = sceneGoal({ brief: "An explainer for NeuroSight.", outline, index: 1 });
    expect(goal).toContain("An explainer for NeuroSight.");
    expect(goal).toContain("1. title, about 4 s: Open with the name");
    expect(goal).toContain("3. end, about 4 s: Close with the name");
    expect(goal).toContain('Build scene 2 of 3 only: layout "result", about 6 seconds.');
    expect(goal).toContain("Use the picture data/glioma.jpg:");
    expect(goal).toContain("Files worth reading first: README.md.");
  });
  it("leaves out the picture and the files when the scene has none", () => {
    const goal = sceneGoal({ brief: "b", outline, index: 0 });
    expect(goal).not.toContain("Use the picture");
    expect(goal).not.toContain("Files worth reading");
  });
});

describe("text that is too long is cut for a model that will not do it", () => {
  it("cuts at a word and never leaves a dangling connective", () => {
    const cut = fitText("NeuroSight enhances interpretability with Grad-CAM, calibration, and a decision layer.", 56);
    expect(cut.length).toBeLessThanOrEqual(56);
    expect(cut).toBe("NeuroSight enhances interpretability with Grad-CAM");
    expect(fitText("Short", 56)).toBe("Short");
    expect(fitText("The model reads the scan and of", 20)).not.toMatch(/\b(and|of|the)$/i);
  });
  it("cuts a narration at the end of a sentence when it can", () => {
    const text = "One short sentence here. Another sentence that runs on and on past the limit of the field.";
    expect(fitText(text, 40, { sentences: true })).toBe("One short sentence here.");
  });
  it("shortens a scene's lines, narration and card text, keeps a quoted line and drops extra lines", () => {
    const tagline = "NeuroSight \u2014 Turning medical images into meaningful insights and so much more than that please";
    const scene = { layout: "result", seconds: 5, lines: ["A headline that is far too long to fit on one line of the screen at all, really", "Second line", "Third line"], narration: "Fine.", result: { heading: "H".repeat(80), note: "n ".repeat(80), rows: [{ label: "L ".repeat(40), value: 50, text: "50%" }] } };
    const out = shortenScene(scene);
    expect(out.lines).toHaveLength(2);
    expect(out.lines[0].length).toBeLessThanOrEqual(70);
    expect(out.result.heading.length).toBeLessThanOrEqual(60);
    expect(out.result.note.length).toBeLessThanOrEqual(120);
    expect(out.result.rows[0].label.length).toBeLessThanOrEqual(40);
    expect(out.result.rows[0].text).toBe("50%");
    expect(shortenScene({ layout: "end", lines: [tagline] }, { keep: [tagline] }).lines).toEqual([tagline]);
    expect(scene.lines).toHaveLength(3);
  });
});
describe("outlinePictureProblems", () => {
  const scene = (purpose, extra = {}) => ({ layout: "result", seconds: 6, purpose, ...extra });
  it("asks for a picture on a scene that talks about a sample, a screenshot or a scan", () => {
    for (const word of ["sample image", "a screenshot of the app", "one scan case", "the Grad-CAM heat map"]) {
      expect(outlinePictureProblems({ scenes: [scene(`Show ${word} answered`)] }, { imageCount: 3 })).toHaveLength(1);
    }
  });
  it("is satisfied by a picture, by a picture layout, or by a repository with no pictures", () => {
    expect(outlinePictureProblems({ scenes: [scene("Show a sample scan", { picture: { path: "a.png" } })] }, { imageCount: 3 })).toEqual([]);
    expect(outlinePictureProblems({ scenes: [{ layout: "picture", seconds: 5, purpose: "A screenshot of the dashboard" }] }, { imageCount: 3 })).toEqual([]);
    expect(outlinePictureProblems({ scenes: [scene("Show a sample scan")] }, { imageCount: 0 })).toEqual([]);
  });
  it("does not ask a code, title or end scene for a picture", () => {
    for (const layout of ["steps", "stats"]) expect(outlinePictureProblems({ scenes: [{ layout, seconds: 5, purpose: "The stages include a Grad-CAM overlay" }] }, { imageCount: 3 })).toEqual([]);
    for (const layout of ["code", "title", "end"]) expect(outlinePictureProblems({ scenes: [{ layout, seconds: 5, purpose: "Show the code that reads a scan" }] }, { imageCount: 3 })).toEqual([]);
  });
  it("does not trigger on the word image alone", () => {
    expect(outlinePictureProblems({ scenes: [scene("How the image classifier combines three models")] }, { imageCount: 3 })).toEqual([]);
  });
});
describe("checkScene refuses a caption that only says it is a picture", () => {
  const scene = (lines, narration = "A glioma sample from the demo data, one of four classes.") => ({ layout: "picture", seconds: 6, lines, narration, picture: { path: "data/glioma.png" } });
  it("sends back a headline that starts with The picture shows", () => {
    for (const line of ["The picture shows a brain MRI scan", "This image shows a glioma", "This figure illustrates the ensemble"]) {
      const result = checkScene(scene([line]), { needNarration: true });
      expect(result.ok).toBe(false);
      expect(result.problems.join(" ")).toMatch(/The picture shows/);
    }
  });
  it("lets the voice-over say the picture shows something: only the words on screen are held to it", () => {
    const spoken = scene(["Brain MRI reliability, before and after"], "The picture shows observed accuracy against mean predicted confidence.");
    expect(checkScene(spoken, { needNarration: true }).ok).toBe(true);
  });  it("accepts a headline that names what the picture is", () => {
    expect(checkScene(scene(["Glioma sample, brain MRI", "One of four classes the model separates"]), { needNarration: true }).ok).toBe(true);
  });
});
describe("digits that belong to a name are not figures", () => {
  it("does not ask for ResNet50, DenseNet121, EfficientNet-B0, VGG-16 or COVID-19 in the files", () => {
    expect(missingNumbers("Three CNNs: ResNet50, DenseNet121 and EfficientNet-B0, plus VGG-16 on COVID-19 data.", "nothing here")).toEqual([]);
  });
  it("still asks for a real figure next to a name", () => {
    expect(missingNumbers("ResNet50 reaches 97.4% on its own.", "ResNet50 only")).toEqual(["97.4"]);
    expect(missingNumbers("accuracy 85 for ResNet50", "no figures")).toEqual(["85"]);
  });
});
describe("sceneGoal for a diagram scene that has a picture", () => {
  const outline = { title: "T", look: "calm", scenes: [{ layout: "title", seconds: 3, purpose: "Open with the name of it" }, { layout: "diagram", seconds: 8, purpose: "Show the architecture of the system", picture: { path: "docs/arch.png" } }, { layout: "end", seconds: 3, purpose: "Close with the name" }] };
  it("says to build the diagram from the picture and not to send the picture", () => {
    const goal = sceneGoal({ brief: "b", outline, index: 1 });
    expect(goal).toContain("Look at the picture docs/arch.png with view_image and build the diagram from what it shows");
    expect(goal).not.toContain("The scene must keep it");
  });
});
describe("shortenScene cuts step cards and stats", () => {
  const long = "Base CNNs produce probability vectors, which a logistic regression meta-learner combines into one answer.";
  it("cuts a step detail that is a little over its limit at a word, and drops cards past the maximum", () => {
    const steps = Array.from({ length: 10 }, (_, i) => ({ label: `Step ${i}`, detail: long }));
    const shortened = shortenScene({ layout: "steps", lines: ["Steps"], steps });
    expect(shortened.steps).toHaveLength(8);
    expect(shortened.steps[0].detail.length).toBeLessThanOrEqual(80);
    expect(long.startsWith(shortened.steps[0].detail.replace(/[.,]$/, ""))).toBe(true);
  });
  it("cuts a stat label and leaves the figure alone", () => {
    const shortened = shortenScene({ layout: "stats", lines: ["Numbers"], stats: [{ value: "96.75%", label: "Ensemble accuracy across all four classes on the held out test set of images" }] });
    expect(shortened.stats[0].value).toBe("96.75%");
    expect(shortened.stats[0].label.length).toBeLessThanOrEqual(40);
  });
});
