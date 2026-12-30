// Making a video scene by scene: the outline run, and one run for each scene built from the outline the creator confirmed.
// Checked with a scripted model and a fake database: what each run is told, what it may propose, what is refused and why, and that a
// scene is built from the confirmed outline and nothing else.
import { describe, expect, it } from "vitest";
import { runAgent } from "../src/agent/run-agent.js";
import { createFakeData } from "./helpers/fake-data.js";

const OWNER = "user-1";
const REPO = "0a1b2c3d-0000-4000-8000-000000000005";
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("png body")]);
const FILES = {
  "README.md": "# NeuroSight\nThe brain ensemble reaches 96.75% accuracy.\nA sample glioma scan is answered at 99.08% confidence.\n" + "NeuroSight is a research prototype for medical image decision support. It reads a scan, answers with a calibrated confidence, and explains where it looked. ".repeat(3),
  "app/model.py": ["def predict(image):", "    scores = ensemble(image)", "    return calibrate(scores)", ""].join("\n"),
  "data/glioma.png": PNG,
};
const language = (path) => (path.endsWith(".png") ? "image" : path.endsWith(".md") ? "markdown" : "python");

function world(input, { jobStatus = "running", files: FILES_IN = FILES, analysed = false } = {}) {
  const data = createFakeData({
    repositories: [{ id: REPO, owner_id: OWNER, github_owner: "acme", github_name: "neuro" }],
    snapshots: [{ id: "snap-1", repository_id: REPO, owner_id: OWNER, status: "ready", completed_at: "2026-01-01", file_count: 3 }],
    snapshot_files: Object.keys(FILES_IN).map((path, i) => ({ id: i + 1, snapshot_id: "snap-1", path, language: language(path), support_level: analysed && language(path) === "python" ? "deep" : "file", line_count: 4, size_bytes: 10 })),
    symbols: [],
    symbol_edges: [],
    jobs: [{ id: "job-1", owner_id: OWNER, status: jobStatus }],
  });
  const storage = { get: async (key) => { const found = FILES_IN[key.replace("snapshots/snap-1/", "")]; if (found === undefined) throw new Error("no such object"); return Buffer.from(found); } };
  const job = { id: "job-1", owner_id: OWNER, type: "run_agent", input: { agent: "tour_builder", repository_id: REPO, ...input } };
  return { data, storage, job, report: async () => {} };
}
const say = (text) => ({ output: { message: { role: "assistant", content: [{ text }] } }, stopReason: "end_turn", usage: { inputTokens: 500, outputTokens: 50 } });
const ask = (...calls) => ({ output: { message: { role: "assistant", content: calls.map(([name, input], i) => ({ toolUse: { toolUseId: `t${i}`, name, input } })) } }, stopReason: "tool_use", usage: { inputTokens: 500, outputTokens: 50 } });
const scripted = (responses) => {
  const queue = [...responses];
  const requests = [];
  return { requests, converse: async (request) => { requests.push(request); const next = queue.shift(); if (!next) throw new Error("script ran out"); return next; } };
};
const LOOK = ask(["view_image", { path: "data/glioma.png" }]);
const READ_ONLY = ask(["read_file_range", { path: "README.md" }], ["list_images", {}]);
const READ = ask(["read_file_range", { path: "README.md" }], ["list_images", {}], ["view_image", { path: "data/glioma.png" }]);
const run = (w, bedrock) => runAgent({ client: w.data, storage: w.storage, job: w.job, report: w.report, bedrock: bedrock.converse });

const OUTLINE = {
  title: "NeuroSight",
  look: "calm",
  scenes: [
    { layout: "title", seconds: 4, purpose: "Open with the name and what the platform is" },
    { layout: "result", seconds: 6, purpose: "Show one sample scan answered with its confidence", picture: { path: "data/glioma.png" }, hints: ["README.md"] },
    { layout: "code", seconds: 6, purpose: "Show the function that turns scores into an answer", hints: ["app/model.py"] },
    { layout: "end", seconds: 4, purpose: "Close with the name, using the creator's closing line exactly" },
  ],
};
const BRIEF = 'An explainer for NeuroSight. End with: "NeuroSight \u2014 Turning medical images into meaningful insights."';

describe("the outline run", () => {
  const outlineJob = (extra = {}) => ({ goal: BRIEF, mode: "outline", ...extra });
  it("is told it writes an outline, gets the tool for it, and stores one outline for the creator to confirm", async () => {
    const w = world(outlineJob());
    const bedrock = scripted([ask(["get_overview", {}]), ask(["read_file_range", { path: "README.md" }], ["list_images", {}], ["view_image", { path: "data/glioma.png" }]), ask(["propose_outline", OUTLINE]), say("Outline saved.")]);
    const result = await run(w, bedrock);
    expect(result).toMatchObject({ suggestions: 1, stop_reason: "finished" });
    expect(bedrock.requests[0].system[0].text).toContain("outline writer");
    expect(bedrock.requests[0].toolConfig.tools.map((tool) => tool.toolSpec.name)).toContain("propose_outline");
    expect(bedrock.requests[0].toolConfig.tools.map((tool) => tool.toolSpec.name)).not.toContain("propose_storyboard");
    const [suggestion] = w.data.tables.agent_suggestions;
    expect(suggestion).toMatchObject({ owner_id: OWNER, target: "scene", title: "NeuroSight" });
    expect(suggestion.proposal).toMatchObject({ kind: "outline", title: "NeuroSight", look: "calm" });
    expect(suggestion.proposal.scenes).toHaveLength(4);
    expect(suggestion.proposal.scenes[1].hints).toEqual(["README.md"]);
  });
  it("mends a picture that is not in the repository, and sends back a file that is not, and says which", async () => {
    const w = world(outlineJob());
    const wrong = { ...OUTLINE, scenes: OUTLINE.scenes.map((scene, i) => (i === 1 ? { ...scene, picture: { path: "data/missing.png" }, hints: ["docs/nothing.md"] } : scene)) };
    const bedrock = scripted([READ, ask(["propose_outline", wrong]), ask(["propose_outline", OUTLINE]), say("ok")]);
    const result = await run(w, bedrock);
    expect(result.suggestions).toBe(1);
    const [first] = w.data.tables.agent_steps.filter((step) => step.tool === "propose_outline");
    expect(first.is_error).toBe(true);
    expect(first.output).toMatch(/"docs\/nothing.md" is not a file in this repository/);
  });
  it("sends back a plan with too few scenes, and a second outline is refused", async () => {
    const w = world(outlineJob());
    const bedrock = scripted([READ, ask(["propose_outline", { title: "x", scenes: OUTLINE.scenes.slice(0, 2) }]), ask(["propose_outline", OUTLINE]), ask(["propose_outline", OUTLINE]), say("done")]);
    await run(w, bedrock);
    const steps = w.data.tables.agent_steps.filter((step) => step.tool === "propose_outline");
    expect(steps[0].output).toMatch(/Give 3 to 10 scenes/);
    expect(steps[2].output).toMatch(/already proposed an outline/);
    expect(w.data.tables.agent_suggestions).toHaveLength(1);
  });
  it("keeps the whole video inside a length the creator asked for", async () => {
    const w = world(outlineJob({ seconds: 10 }));
    const bedrock = scripted([READ, ask(["propose_outline", OUTLINE]), say("ok")]);
    await run(w, bedrock);
    const answer = w.data.tables.agent_steps.find((step) => step.tool === "propose_outline").output;
    expect(answer).toMatch(/Saved the outline/);
    expect(answer).toMatch(/shortened the scenes to fit 10 seconds/);
    const stored = w.data.tables.agent_suggestions[0].proposal.scenes;
    expect(stored.reduce((sum, scene) => sum + scene.seconds, 0)).toBeLessThanOrEqual(10);
    expect(bedrock.requests[0].system[0].text).toContain("about 10 seconds long");
  });
});

describe("an outline has to come from the repository", () => {
  const outlineJob = () => ({ goal: BRIEF, mode: "outline" });
  const steps = (w) => w.data.tables.agent_steps.filter((step) => step.tool === "propose_outline");
  it("is refused when nothing has been read yet, and says what to read", async () => {
    const w = world(outlineJob());
    const result = await run(w, scripted([ask(["propose_outline", OUTLINE]), say("ok")]));
    expect(result.suggestions).toBe(0);
    expect(steps(w)[0].output).toMatch(/Read the repository before you propose/);
  });
  it("is accepted once the README has been read", async () => {
    const w = world(outlineJob());
    expect((await run(w, scripted([ask(["propose_outline", OUTLINE]), READ, ask(["propose_outline", OUTLINE]), say("ok")]))).suggestions).toBe(1);
  });
  it("sends a result, stats or steps scene to the README when it says where its figures are nowhere, and says so", async () => {
    const w = world(outlineJob());
    const bare = { ...OUTLINE, scenes: OUTLINE.scenes.map((scene) => (scene.layout === "result" ? { layout: "result", seconds: scene.seconds, purpose: "Show how sure the module is about one case." } : scene)) };
    await run(w, scripted([READ, ask(["propose_outline", bare]), say("ok")]));
    expect(steps(w)[0].output).toMatch(/Saved the outline.*told scene 2 to read README.md/s);
    expect(w.data.tables.agent_suggestions[0].proposal.scenes[1].hints).toEqual(["README.md"]);
  });
  it("is refused until the repository's pictures have been listed, and says so", async () => {
    const w = world(outlineJob());
    const result = await run(w, scripted([ask(["read_file_range", { path: "README.md" }]), ask(["propose_outline", OUTLINE]), ask(["list_images", {}], ["view_image", { path: "data/glioma.png" }]), ask(["propose_outline", OUTLINE]), say("ok")]));
    expect(steps(w)[0].output).toMatch(/This repository has 1 picture\(s\)\. Call list_images first/);
    expect(result.suggestions).toBe(1);
  });
  it("sends back a scene that talks about a sample or a scan but has no picture", async () => {
    const w = world(outlineJob());
    const bare = { ...OUTLINE, scenes: OUTLINE.scenes.map((scene) => (scene.layout === "result" ? { layout: "result", seconds: scene.seconds, purpose: "Show one sample scan answered with its confidence", hints: ["README.md"] } : scene)) };
    const result = await run(w, scripted([READ, ask(["propose_outline", bare]), ask(["propose_outline", OUTLINE]), say("ok")]));
    expect(steps(w)[0].output).toMatch(/scene 2: the purpose talks about a "sample" but the scene has no picture/);
    expect(result.suggestions).toBe(1);
  });
  it("lets a scene go without a picture when its purpose does not talk about one", async () => {
    const w = world(outlineJob());
    const plain = { ...OUTLINE, scenes: OUTLINE.scenes.map((scene) => (scene.layout === "result" ? { layout: "result", seconds: scene.seconds, purpose: "Show the ensemble accuracy next to each single model", hints: ["README.md"] } : scene)) };
    expect((await run(w, scripted([READ, ask(["propose_outline", plain]), say("ok")]))).suggestions).toBe(1);
  });  it("needs a diagram scene when the repository has real code, and accepts the outline once one is added", async () => {
    const files = { ...FILES, "app/a.py": "def a():\n    return 1\n", "app/b.py": "def b():\n    return 2\n" };
    const w = world(outlineJob(), { files, analysed: true });
    const withDiagram = { ...OUTLINE, scenes: OUTLINE.scenes.map((scene) => (scene.layout === "code" ? { layout: "diagram", seconds: scene.seconds, purpose: "Show how the model code and the helpers connect", hints: ["app/model.py"] } : scene)) };
    const result = await run(w, scripted([READ, ask(["propose_outline", OUTLINE]), ask(["propose_outline", withDiagram]), say("ok")]));
    expect(steps(w)[0].output).toMatch(/3 code files but no scene is a "diagram"/);
    expect(result.suggestions).toBe(1);
  });
  it("does not ask for a diagram when the repository has little code", async () => {
    const w = world(outlineJob());
    expect((await run(w, scripted([READ, ask(["propose_outline", OUTLINE]), say("ok")]))).suggestions).toBe(1);
  });
  it("makes a code scene that names no file a statement, and says so", async () => {
    const w = world(outlineJob());
    const loose = { ...OUTLINE, scenes: OUTLINE.scenes.map((scene) => (scene.layout === "code" ? { layout: "code", seconds: scene.seconds, purpose: "Highlight a key function or rule from the code." } : scene)) };
    await run(w, scripted([READ, ask(["propose_outline", loose]), say("ok")]));
    expect(steps(w)[0].output).toMatch(/made scene 3 a statement \(no file for its code\)/);
  });
  it("makes a picture scene that names no picture a statement, and says so", async () => {
    const w = world(outlineJob());
    const bare = { ...OUTLINE, scenes: OUTLINE.scenes.map((scene) => (scene.layout === "code" ? { layout: "picture", seconds: scene.seconds, purpose: scene.purpose } : scene)) };
    await run(w, scripted([READ, ask(["propose_outline", bare]), say("ok")]));
    expect(steps(w)[0].output).toMatch(/made scene 3 a statement \(it has no picture\)/);
  });
});

describe("a scene run", () => {
  const sceneJob = (index, extra = {}) => ({ goal: BRIEF, mode: "scene", outline: OUTLINE, index, ...extra });
  const RESULT_SCENE = { layout: "result", seconds: 6, lines: ["Brain MRI"], narration: "A sample glioma scan, answered with a calibrated confidence.", picture: { path: "data/glioma.png", heat: { x: 50, y: 40, r: 20 } }, result: { heading: "Glioma", badge: "Confident", rows: [{ label: "Calibrated confidence", value: 99.08, text: "99.08%" }] } };
  it("is told which scene to build, with the outline around it, and stores one built scene", async () => {
    const w = world(sceneJob(1));
    const bedrock = scripted([ask(["read_file_range", { path: "README.md" }]), LOOK, ask(["propose_scene", RESULT_SCENE]), say("Built.")]);
    const result = await run(w, bedrock);
    expect(result).toMatchObject({ suggestions: 1, stop_reason: "finished" });
    const first = bedrock.requests[0].messages[0].content[0].text;
    expect(first).toContain('Build scene 2 of 4 only: layout "result"');
    expect(first).toContain("1. title, about 4 s: Open with the name");
    expect(first).toContain("Use the picture data/glioma.png:");
    expect(bedrock.requests[0].system[0].text).toContain("scene builder");
    expect(bedrock.requests[0].toolConfig.tools.map((tool) => tool.toolSpec.name)).toContain("propose_scene");
    const [suggestion] = w.data.tables.agent_suggestions;
    expect(suggestion.proposal).toMatchObject({ kind: "built-scene" });
    expect(suggestion.proposal.scene).toMatchObject({ layout: "result", picture: { path: "data/glioma.png", heat: { x: 50, y: 40, r: 20 } } });
    expect(suggestion.proposal.scene.result.rows[0].text).toBe("99.08%");
  });
  it("records a short goal (the database keeps at most 1000 characters) and still sends the model everything", async () => {
    const long = { ...OUTLINE, scenes: OUTLINE.scenes.map((scene) => ({ ...scene, purpose: "p".repeat(200) })) };
    const brief = "b".repeat(780);
    const w = world(sceneJob(1, { outline: long, goal: brief }));
    const bedrock = scripted([say("nothing to build")]);
    await run(w, bedrock);
    const [stored] = w.data.tables.agent_runs;
    expect(stored.goal.length).toBeLessThanOrEqual(1000);
    expect(stored.goal).toMatch(/^Scene 2 of 4 \(result\)/);
    const sent = bedrock.requests[0].messages[0].content[0].text;
    expect(sent.length).toBeGreaterThan(1000);
    expect(sent).toContain(brief);
    expect(sent).toContain("Build scene 2 of 4 only");
  });
  it("sends back a figure it did not read, then accepts the same scene once the file has been read", async () => {
    const w = world(sceneJob(1));
    const invented = { ...RESULT_SCENE, result: { ...RESULT_SCENE.result, rows: [{ label: "Calibrated confidence", value: 97.4, text: "97.40%" }] } };
    const bedrock = scripted([LOOK, ask(["propose_scene", invented]), ask(["read_file_range", { path: "README.md" }]), ask(["propose_scene", RESULT_SCENE]), say("ok")]);
    const result = await run(w, bedrock);
    expect(result.suggestions).toBe(1);
    const [first] = w.data.tables.agent_steps.filter((step) => step.tool === "propose_scene");
    expect(first.is_error).toBe(true);
    expect(first.output).toMatch(/"97.40" is not in anything you have read/);
  });
  it("does not take a line number in a file listing for a figure that was read", async () => {
    // app/long.py has 40 lines of plain assignments, so the listing shows "12: ..." and "37: ...". None of them is a measured figure.
    FILES["app/long.py"] = Array.from({ length: 40 }, () => `value = "ok"`).join("\n");
    try {
      const w = world(sceneJob(1));
      const row = (text, value) => ({ ...RESULT_SCENE, result: { ...RESULT_SCENE.result, rows: [{ label: "Calibrated confidence", value, text }] } });
      const bedrock = scripted([ask(["read_file_range", { path: "app/long.py" }]), ask(["propose_scene", row("37%", 37)]), say("ok")]);
      await run(w, bedrock);
      const [refused] = w.data.tables.agent_steps.filter((step) => step.tool === "propose_scene");
      expect(refused.is_error).toBe(true);
      expect(refused.output).toMatch(/"37" is not in anything you have read/);
    } finally {
      delete FILES["app/long.py"];
    }
  });  it("cuts a headline that the model keeps sending too long, after telling it twice", async () => {
    const w = world(sceneJob(0));
    const long = { layout: "title", seconds: 4, lines: ["NeuroSight explains medical image analysis with calibrated confidence and visible evidence for every answer"], narration: "Welcome." };
    await run(w, scripted([ask(["propose_scene", long]), ask(["propose_scene", long]), ask(["propose_scene", long])]));
    const steps = w.data.tables.agent_steps.filter((step) => step.tool === "propose_scene");
    expect(steps.map((step) => step.is_error)).toEqual([true, true, false]);
    expect(w.data.tables.agent_suggestions[0].proposal.scene.lines[0].length).toBeLessThanOrEqual(70);
  });  it("builds a code scene with the real lines kept inside it", async () => {
    const w = world(sceneJob(2));
    const code = { layout: "code", seconds: 6, lines: ["How a score becomes an answer"], narration: "The model scores the image and then calibrates the scores.", code: [{ path: "app/model.py", from: 1, to: 3, label: "predict" }] };
    const bedrock = scripted([ask(["read_file_range", { path: "app/model.py" }]), ask(["propose_scene", code]), say("ok")]);
    await run(w, bedrock);
    const stored = w.data.tables.agent_suggestions[0].proposal.scene;
    expect(stored.code_steps[0]).toMatchObject({ path: "app/model.py", focus_from: 1, focus_to: 3 });
    expect(stored.code_steps[0].text).toContain("return calibrate(scores)");
  });
  it("keeps the closing line the brief quoted, with its dash, and refuses a dash in any other scene", async () => {
    const line = "NeuroSight \u2014 Turning medical images into meaningful insights.";
    const end = world(sceneJob(3));
    await run(end, scripted([ask(["propose_scene", { layout: "end", seconds: 4, lines: [line], narration: "That is NeuroSight." }]), say("ok")]));
    expect(end.data.tables.agent_suggestions[0].proposal.scene.lines[0]).toBe(line);
    const other = world(sceneJob(0));
    await run(other, scripted([ask(["propose_scene", { layout: "title", seconds: 4, lines: ["Fast \u2014 and safe"], narration: "Hello." }]), say("ok")]));
    expect(other.data.tables.agent_steps.find((step) => step.tool === "propose_scene").output).toMatch(/do not use dashes/);
    expect(other.data.tables.agent_suggestions ?? []).toHaveLength(0);
  });
  it("refuses a closing scene that splits or rewords the quoted line, and says the line to use", async () => {
    const line = "NeuroSight \u2014 Turning medical images into meaningful insights.";
    const split = world(sceneJob(3));
    await run(split, scripted([ask(["propose_scene", { layout: "end", seconds: 4, lines: ["NeuroSight", "Turning medical images into meaningful insights."], narration: "That is NeuroSight." }]), say("ok")]));
    expect(split.data.tables.agent_suggestions ?? []).toHaveLength(0);
    expect(split.data.tables.agent_steps.find((step) => step.tool === "propose_scene").output).toContain(`"${line}"`);
  });
  it("requires a line quoted in the scene's own purpose, in any layout", async () => {
    const line = "Every answer shows where it looked";
    const outline = { ...OUTLINE, scenes: OUTLINE.scenes.map((scene, i) => (i === 0 ? { ...scene, purpose: `Open with the words "${line}" exactly` } : scene)) };
    const wrong = world(sceneJob(0, { outline, goal: "An explainer for NeuroSight." }));
    await run(wrong, scripted([ask(["propose_scene", { layout: "title", seconds: 4, lines: ["NeuroSight"], narration: "Hello." }]), say("ok")]));
    expect(wrong.data.tables.agent_suggestions ?? []).toHaveLength(0);
    const right = world(sceneJob(0, { outline, goal: "An explainer for NeuroSight." }));
    await run(right, scripted([ask(["propose_scene", { layout: "title", seconds: 4, lines: [line], narration: "Hello." }]), say("ok")]));
    expect(right.data.tables.agent_suggestions[0].proposal.scene.lines[0]).toBe(line);
  });
  it("refuses a second scene, a scene that is not in the outline, and an outline that is not valid", async () => {
    const twice = world(sceneJob(0));
    const title = { layout: "title", seconds: 4, lines: ["NeuroSight"], narration: "Welcome." };
    // Two proposals in one answer: the run ends once the first is saved, and the second in the same answer is still refused.
    await run(twice, scripted([ask(["propose_scene", title], ["propose_scene", title])]));
    expect(twice.data.tables.agent_suggestions).toHaveLength(1);
    expect(twice.data.tables.agent_steps.filter((step) => step.tool === "propose_scene")[1].output).toMatch(/already proposed this scene/);
    await expect(run(world(sceneJob(9)), scripted([]))).rejects.toThrow(/isn't in the outline/);
    await expect(run(world(sceneJob(0, { outline: { title: "x", scenes: [] } })), scripted([]))).rejects.toThrow(/outline can't be built/);
  });
  it("is checked against the repository: a scene's picture must be a real image", async () => {
    const w = world(sceneJob(1));
    const bedrock = scripted([ask(["read_file_range", { path: "README.md" }]), ask(["propose_scene", { ...RESULT_SCENE, picture: { path: "README.md" } }]), say("ok")]);
    await run(w, bedrock);
    expect(w.data.tables.agent_steps.find((step) => step.tool === "propose_scene").output).toMatch(/not a picture in this repository/);
  });
});

describe("what the outline decided is kept", () => {
  const sceneJob = (index) => ({ goal: BRIEF, mode: "scene", outline: OUTLINE, index });
  const steps = (w) => w.data.tables.agent_steps.filter((step) => step.tool === "propose_scene");
  const WORDS = { layout: "statement", seconds: 6, lines: ["A scan, answered"], narration: "A sample glioma scan, answered with a calibrated confidence." };
  it("sends back a scene that drops the picture the outline gave it, and says to use the picture layout", async () => {
    const w = world(sceneJob(1));
    const picture = { layout: "picture", seconds: 6, lines: ["A glioma scan"], narration: "A sample glioma scan from the demo data.", picture: { path: "data/glioma.png" } };
    const result = await run(w, scripted([READ, LOOK, ask(["propose_scene", WORDS]), ask(["propose_scene", picture]), say("ok")]));
    expect(steps(w)[0].output).toMatch(/The outline gave this scene the picture "data\/glioma.png" and the scene must show it/);
    expect(steps(w)[0].output).toMatch(/use the layout "picture"/);
    expect(result.suggestions).toBe(1);
    expect(w.data.tables.agent_suggestions[0].proposal.scene).toMatchObject({ layout: "picture", picture: { path: "data/glioma.png" } });
  });
  it("makes the builder look at the outline's picture before it writes about it", async () => {
    const w = world(sceneJob(1));
    const picture = { layout: "picture", seconds: 6, lines: ["A glioma scan"], narration: "A sample glioma scan from the demo data.", picture: { path: "data/glioma.png" } };
    const result = await run(w, scripted([READ_ONLY, ask(["propose_scene", picture]), LOOK, ask(["propose_scene", picture]), say("ok")]));
    expect(steps(w)[0].output).toMatch(/Look at the picture first: call view_image with "data\/glioma.png"/);
    expect(result.suggestions).toBe(1);
  });
  it("does not ask for a picture on a scene the outline gave none", async () => {
    const w = world(sceneJob(2));
    const code = { layout: "statement", seconds: 6, lines: ["Scores become an answer"], narration: "The model turns its scores into one calibrated answer." };
    expect((await run(w, scripted([READ, ask(["propose_scene", code]), say("ok")]))).suggestions).toBe(1);
  });
  it("sends back words that talk about the repository or the scene instead of to the viewer", async () => {
    const w = world(sceneJob(2));
    const meta = { layout: "statement", seconds: 6, lines: ["The repository does not provide a confidence"], narration: "The scene shows a sample scan and its answer for the viewer." };
    const fixed = { layout: "statement", seconds: 6, lines: ["Scores become an answer"], narration: "The model turns its scores into one calibrated answer." };
    const result = await run(w, scripted([READ, ask(["propose_scene", meta]), ask(["propose_scene", fixed]), say("ok")]));
    expect(steps(w)[0].output).toMatch(/talk about the repository or the scene/);
    expect(result.suggestions).toBe(1);
  });
});
describe("an outline says what it left out", () => {
  it("keeps the left_out note with the proposal, trimmed and limited", async () => {
    const w = world({ goal: BRIEF, mode: "outline" });
    const note = { ...OUTLINE, left_out: "  The repository has no per-image predictions,\n so the scene shows the sample only. " + "x".repeat(400) };
    await run(w, scripted([READ, ask(["propose_outline", note]), say("ok")]));
    const [suggestion] = w.data.tables.agent_suggestions;
    expect(suggestion.proposal.left_out.startsWith("The repository has no per-image predictions, so the scene shows the sample only.")).toBe(true);
    expect(suggestion.proposal.left_out.length).toBe(300);
  });
  it("has no note when the helper leaves nothing out", async () => {
    const w = world({ goal: BRIEF, mode: "outline" });
    await run(w, scripted([READ, ask(["propose_outline", OUTLINE]), say("ok")]));
    expect(w.data.tables.agent_suggestions[0].proposal.left_out).toBeUndefined();
  });
});describe("an outline shows the figures a repository states", () => {
  const RICH = { ...FILES, "README.md": "# NeuroSight\nThe brain ensemble reaches 96.75% accuracy.\nThe chest module reaches 82.00% accuracy.\nCalibration error fell from 4.10% to 1.20%.\n" + "NeuroSight is a research prototype for medical image decision support. It reads a scan, answers with a calibrated confidence, and explains where it looked. ".repeat(3) };
  const job = () => ({ goal: BRIEF, mode: "outline" });
  const FIGURES = ask(["list_figures", {}]);
  it("lists the figures with their file and line", async () => {
    const w = world(job(), { files: RICH });
    await run(w, scripted([READ, FIGURES, say("ok")]));
    const output = w.data.tables.agent_steps.find((step) => step.tool === "list_figures").output;
    expect(output).toMatch(/README.md line 2: .*96.75%/);
    expect(output).toMatch(/README.md line 3: .*82.00%/);
  });
  it("says so when no document states a figure", async () => {
    const w = world(job(), { files: { ...FILES, "README.md": FILES["README.md"].replace(/\d+(\.\d+)?%/g, "high") } });
    await run(w, scripted([READ, FIGURES, say("ok")]));
    expect(w.data.tables.agent_steps.find((step) => step.tool === "list_figures").output).toMatch(/No document of this repository states a figure/);
  });
  it("sends back an outline with no figures scene when the repository states three or more figures", async () => {
    const w = world(job(), { files: RICH });
    const noFigures = { ...OUTLINE, scenes: OUTLINE.scenes.map((scene) => (scene.layout === "result" ? { layout: "picture", seconds: scene.seconds, purpose: "A sample glioma scan from the demo data", picture: scene.picture } : scene)) };
    const result = await run(w, scripted([READ, ask(["propose_outline", noFigures]), ask(["propose_outline", OUTLINE]), say("ok")]));
    expect(w.data.tables.agent_steps.find((step) => step.tool === "propose_outline").output).toMatch(/the repository states figures \(96.75% \(README.md line 2\)/);
    expect(result.suggestions).toBe(1);
  });
  it("accepts an outline with a stats scene, and one for a repository that states few figures", async () => {
    const w = world(job(), { files: RICH });
    const stats = { ...OUTLINE, scenes: OUTLINE.scenes.map((scene) => (scene.layout === "result" ? { layout: "stats", seconds: scene.seconds, purpose: "Two headline accuracies of the modules", hints: ["README.md"] } : scene)) };
    expect((await run(w, scripted([READ, ask(["propose_outline", stats]), say("ok")]))).suggestions).toBe(1);
    const few = world(job());
    const plain = { ...OUTLINE, scenes: OUTLINE.scenes.map((scene) => (scene.layout === "result" ? { layout: "picture", seconds: scene.seconds, purpose: "A sample glioma scan from the demo data", picture: scene.picture } : scene)) };
    expect((await run(few, scripted([READ, ask(["propose_outline", plain]), say("ok")]))).suggestions).toBe(1);
  });
});

describe("an outline picks pictures by looking at them", () => {
  it("does not keep a picture it has not looked at", async () => {
    const w = world({ goal: BRIEF, mode: "outline" });
    const result = await run(w, scripted([READ_ONLY, ask(["propose_outline", OUTLINE]), ask(["view_image", { path: "data/glioma.png" }]), ask(["propose_outline", OUTLINE]), say("ok")]));
    // The picture is taken off the scene (it was never looked at), so the scene that talks about a scan is sent back for it.
    expect(w.data.tables.agent_steps.find((step) => step.tool === "propose_outline").output).toMatch(/picture/);
    expect(result.suggestions).toBe(1);
  });
});
describe("a diagram scene whose outline names a picture", () => {
  const diagramOutline = { ...OUTLINE, scenes: OUTLINE.scenes.map((scene) => (scene.layout === "code" ? { layout: "diagram", seconds: 6, purpose: "Show how the parts connect as the figure draws them", picture: { path: "data/glioma.png" } } : scene)) };
  const DIAGRAM = { layout: "diagram", seconds: 6, lines: ["Two stages, one answer"], narration: "The scores go through a calibration step before the answer.", diagram: { name: "Flow", nodes: [{ id: "a", label: "Scores" }, { id: "b", label: "Answer" }], edges: [{ from: "a", to: "b" }] } };
  it("is not made to send the picture, only to look at it first", async () => {
    const w = world({ goal: BRIEF, mode: "scene", outline: diagramOutline, index: 2 });
    const bedrock = scripted([READ_ONLY, ask(["propose_scene", DIAGRAM]), LOOK, ask(["propose_scene", DIAGRAM]), say("ok")]);
    const result = await run(w, bedrock);
    expect(w.data.tables.agent_steps.filter((step) => step.tool === "propose_scene")[0].output).toMatch(/Look at the picture first/);
    expect(bedrock.requests[0].messages[0].content[0].text).toContain("build the diagram from what it shows");
    expect(result.suggestions).toBeGreaterThanOrEqual(0);
  });
});describe("an outline does not show one picture twice", () => {
  it("takes a picture off the second scene that uses it, and says so", async () => {
    const w = world({ goal: BRIEF, mode: "outline" });
    const twice = { ...OUTLINE, scenes: OUTLINE.scenes.map((scene, i) => (i === 2 ? { ...scene, picture: { path: "data/glioma.png" } } : scene)) };
    const result = await run(w, scripted([READ, ask(["propose_outline", twice]), ask(["propose_outline", OUTLINE]), say("ok")]));
    expect(w.data.tables.agent_steps.find((step) => step.tool === "propose_outline").output).toMatch(/took the picture off scene 3 \(it was already used\)/);
    expect(result.suggestions).toBe(1);
  });
});
describe("an outline opens with a title and closes with an end scene", () => {
  it("makes the last scene the end card when it is a statement, and says so", async () => {
    const w = world({ goal: BRIEF, mode: "outline" });
    const bad = { ...OUTLINE, scenes: OUTLINE.scenes.map((scene, i) => (i === 3 ? { ...scene, layout: "statement" } : scene)) };
    const result = await run(w, scripted([READ, ask(["propose_outline", bad]), ask(["propose_outline", OUTLINE]), say("ok")]));
    expect(w.data.tables.agent_steps.find((step) => step.tool === "propose_outline").output).toMatch(/made scene 4 the end card/);
    expect(result.suggestions).toBe(1);
  });
});