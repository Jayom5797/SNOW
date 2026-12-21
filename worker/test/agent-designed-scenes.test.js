// Result, steps and stats scenes in a plan, and the rule behind them: a figure on screen must come from a file the agent read.
// Checked here: the plan is stored with its card and its heat spot; a figure that is nowhere in what was read is sent back and
// names the figure; reading the file that has it makes the same plan pass; a picture path must be a real image; the words the
// brief puts in quotation marks are kept with their dash; and the agent's own proposal never counts as something it read.
import { describe, expect, it } from "vitest";
import { createTourBuilderTools } from "../src/agent/tools.js";
import { createFakeData } from "./helpers/fake-data.js";

const OWNER = "user-1";
const REPO = "0a1b2c3d-0000-4000-8000-000000000003";
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("png body")]);
const README = ["# NeuroSight", "The brain ensemble reaches 96.75% accuracy.", "A sample glioma scan is answered at 99.08% confidence.", "The novelty detector has an AUROC of 0.9538."].join("\n");
const OBJECTS = { "README.md": Buffer.from(README), "data/glioma.png": PNG, "src/code.py": Buffer.from("print('hi')\n") };
const language = (path) => (path.endsWith(".png") ? "image" : path.endsWith(".md") ? "markdown" : "python");
const storage = { get: async (key) => { const found = OBJECTS[key.replace("snapshots/snap-1/", "")]; if (!found) throw new Error("no such object"); return found; } };
const data = () =>
  createFakeData({
    repositories: [{ id: REPO, owner_id: OWNER, github_owner: "acme", github_name: "neuro" }],
    snapshots: [{ id: "snap-1", repository_id: REPO, owner_id: OWNER, status: "ready", completed_at: "2026-01-01", file_count: 3 }],
    snapshot_files: Object.keys(OBJECTS).map((path, i) => ({ id: i + 1, snapshot_id: "snap-1", path, language: language(path), support_level: "file", line_count: path === "README.md" ? 4 : 1, size_bytes: OBJECTS[path].length })),
    symbols: [],
    symbol_edges: [],
    jobs: [{ id: "job-1", owner_id: OWNER, status: "running" }],
  });
const make = async (brief = "") => {
  const proposals = [];
  const { tools } = await createTourBuilderTools({ client: data(), storage, snapshotId: "snap-1", onProposal: async (item) => proposals.push(item), mode: "storyboard", brief });
  return { tool: (name) => tools.find((item) => item.name === name), proposals };
};
const plan = (middle, last = { layout: "end", seconds: 3, lines: ["NeuroSight"] }) => ({ title: "NeuroSight", scenes: [{ layout: "title", seconds: 3, lines: ["NeuroSight"] }, middle, last] });
const result = (figure, extra = {}) => ({ layout: "result", seconds: 5, lines: ["Brain MRI"], result: { heading: "Glioma", rows: [{ label: "Confidence", value: Number.parseFloat(figure), text: figure }] }, ...extra });

describe("designed scenes in a plan", () => {
  it("stores a result scene with its card and its heat spot, once the figure has been read", async () => {
    const { tool, proposals } = await make();
    await tool("read_file_range").run({ path: "README.md" });
    await tool("propose_storyboard").run(plan(result("99.08%", { picture: { path: "data/glioma.png", heat: { x: 50, y: 40, r: 20 } } })));
    const stored = proposals[0].proposal.scenes[1];
    expect(stored.result.rows[0]).toEqual({ label: "Confidence", value: 99.08, text: "99.08%" });
    expect(stored.picture).toEqual({ path: "data/glioma.png", heat: { x: 50, y: 40, r: 20 } });
  });

  it("stores steps and stats scenes", async () => {
    const { tool, proposals } = await make();
    await tool("read_file_range").run({ path: "README.md" });
    await tool("propose_storyboard").run(plan({ layout: "steps", seconds: 4, lines: ["How it works"], steps: [{ label: "Gate", detail: "Blur and contrast" }, { label: "Ensemble" }] }));
    await tool("propose_storyboard").run(plan({ layout: "stats", seconds: 4, lines: ["Measured"], stats: [{ value: "96.75%", label: "Accuracy" }] })).catch((error) => expect(error.message).toMatch(/already proposed/));
    expect(proposals[0].proposal.scenes[1].steps).toHaveLength(2);
  });
});

describe("figures must come from what the agent read", () => {
  it("sends back a figure that is in nothing it has read, and names it", async () => {
    const { tool, proposals } = await make();
    await tool("read_file_range").run({ path: "README.md" });
    await expect(tool("propose_storyboard").run(plan(result("97.40%")))).rejects.toThrow(/"97.40" is not in anything you have read/);
    expect(proposals).toHaveLength(0);
  });

  it("refuses every figure when nothing has been read yet", async () => {
    const { tool } = await make();
    await expect(tool("propose_storyboard").run(plan(result("99.08%")))).rejects.toThrow(/"99.08" is not in anything you have read/);
  });

  it("lets the same plan through once the file that has the figure has been read", async () => {
    const { tool, proposals } = await make();
    await expect(tool("propose_storyboard").run(plan(result("99.08%")))).rejects.toThrow(/not in anything you have read/);
    await tool("read_file_range").run({ path: "README.md" });
    await tool("propose_storyboard").run(plan(result("99.08%")));
    expect(proposals).toHaveLength(1);
  });

  it("checks the narration and the lines too", async () => {
    const { tool } = await make();
    await tool("read_file_range").run({ path: "README.md" });
    const input = plan({ layout: "statement", seconds: 4, lines: ["It is right 87.3 percent of the time"] });
    await expect(tool("propose_storyboard").run(input)).rejects.toThrow(/"87.3"/);
  });

  it("does not count the agent's own failed proposal as something it read", async () => {
    const { tool } = await make();
    await expect(tool("propose_storyboard").run(plan(result("55.55%")))).rejects.toThrow(/not in anything you have read/);
    await expect(tool("propose_storyboard").run(plan(result("55.55%")))).rejects.toThrow(/not in anything you have read/);
  });
});

describe("pictures and quoted words in a designed scene", () => {
  it("refuses a result scene whose picture is not an image of this repository", async () => {
    const { tool } = await make();
    await tool("read_file_range").run({ path: "README.md" });
    await expect(tool("propose_storyboard").run(plan(result("99.08%", { picture: { path: "README.md" } })))).rejects.toThrow(/not a picture in this repository/);
    await expect(tool("propose_storyboard").run(plan(result("99.08%", { picture: { path: "data/missing.png" } })))).rejects.toThrow(/not a picture in this repository/);
  });

  it("keeps the closing line the brief put in quotation marks, with its dash", async () => {
    const line = "NeuroSight \u2014 Turning medical images into meaningful insights.";
    const { tool, proposals } = await make(`End with: "${line}"`);
    await tool("read_file_range").run({ path: "README.md" });
    await tool("propose_storyboard").run(plan({ layout: "statement", seconds: 3, lines: ["Why"] }, { layout: "end", seconds: 3, lines: [line] }));
    expect(proposals[0].proposal.scenes[2].lines[0]).toBe(line);
  });

  it("still refuses a dash that the brief did not quote", async () => {
    const { tool } = await make('End with: "NeuroSight and the rest of it."');
    await tool("read_file_range").run({ path: "README.md" });
    await expect(tool("propose_storyboard").run(plan({ layout: "statement", seconds: 3, lines: ["Why"] }, { layout: "end", seconds: 3, lines: ["Fast \u2014 and safe"] }))).rejects.toThrow(/do not use dashes/);
  });
});

describe("diagrams in a plan", () => {
  const diagramScene = (nodes, edges) => ({ layout: "diagram", seconds: 8, lines: ["Architecture"], diagram: { name: "Architecture", nodes, edges } });
  const refs = [{ path: "src/code.py", start_line: 1, end_line: 1, quote: "print('hi')" }];
  it("lets a box for an idea have no code reference", async () => {
    const { tool, proposals } = await make();
    await tool("propose_storyboard").run(plan(diagramScene([{ id: "eff", label: "EfficientNet" }, { id: "res", label: "ResNet" }, { id: "lr", label: "Logistic regression", references: refs }], [{ from: "eff", to: "lr" }, { from: "res", to: "lr" }])));
    expect(proposals[0].proposal.scenes[1].diagram.nodes.map((node) => node.id)).toEqual(["eff", "res", "lr"]);
  });
  it("still checks a reference that is given, and refuses a wrong quote", async () => {
    const { tool } = await make();
    const wrong = [{ path: "src/code.py", start_line: 1, end_line: 1, quote: "this line is not in the file" }];
    await expect(tool("propose_storyboard").run(plan(diagramScene([{ id: "a", label: "A", references: wrong }, { id: "b", label: "B" }], [{ from: "a", to: "b" }])))).rejects.toThrow(/the quote is not in lines/);
    // The refusal also hands the model one line that is certain to pass, because it may ignore the listing.
    await expect(tool("propose_storyboard").run(plan(diagramScene([{ id: "a", label: "A", references: wrong }, { id: "b", label: "B" }], [{ from: "a", to: "b" }])))).rejects.toThrow(/use exactly this quote: "print\('hi'\)"/);
  });
  it("says how to fix an edge that uses a box that was never listed", async () => {
    const { tool } = await make();
    await expect(tool("propose_storyboard").run(plan(diagramScene([{ id: "lr", label: "Logistic regression" }, { id: "x", label: "X" }], [{ from: "eff", to: "lr" }])))).rejects.toThrow(/"eff" is not a node you listed\. Add a node with that id to "nodes"/);
  });
  it("still needs at least two boxes", async () => {
    const { tool } = await make();
    await expect(tool("propose_storyboard").run(plan(diagramScene([{ id: "only", label: "Only" }], [])))).rejects.toThrow(/2 to 12 nodes/);
  });
});
