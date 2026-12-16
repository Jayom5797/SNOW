import { describe, expect, it } from "vitest";
import { createTourBuilderTools } from "../src/agent/tools.js";
import { createFakeData } from "./helpers/fake-data.js";
import { validateTour } from "../../shared/tour-schema.js";
import { storyboardToScenes } from "../../shared/storyboard.js";

const CODE = Array.from({ length: 40 }, (_, i) => `line_${i + 1} = ${i + 1}`).join("\n");
const OBJECTS = { "app/importer.py": Buffer.from(CODE), "README.md": Buffer.from("# Demo\n") };
const OWNER = "user-1";
const REPO = "0a1b2c3d-0000-4000-8000-000000000002";
const row = (path, i) => ({ id: i + 1, snapshot_id: "snap-1", path, language: path.endsWith(".py") ? "python" : "markdown", support_level: "file", line_count: 40, size_bytes: OBJECTS[path].length });
const storage = { get: async (key) => { const found = OBJECTS[key.replace("snapshots/snap-1/", "")]; if (!found) throw new Error("no such object"); return found; } };
const data = () =>
  createFakeData({
    repositories: [{ id: REPO, owner_id: OWNER, github_owner: "acme", github_name: "demo" }],
    snapshots: [{ id: "snap-1", repository_id: REPO, owner_id: OWNER, status: "ready", completed_at: "2026-01-01", file_count: 2 }],
    snapshot_files: Object.keys(OBJECTS).map(row),
    symbols: [],
    symbol_edges: [],
    jobs: [{ id: "job-1", owner_id: OWNER, status: "running" }],
  });
const make = async () => {
  const proposals = [];
  const { tools } = await createTourBuilderTools({ client: data(), storage, snapshotId: "snap-1", onProposal: async (item) => proposals.push(item), mode: "storyboard" });
  return { run: (input) => tools.find((item) => item.name === "propose_storyboard").run(input), proposals };
};
const plan = (code) => ({
  title: "The import",
  scenes: [
    { layout: "title", seconds: 3, lines: ["Demo"] },
    { layout: "code", seconds: 8, lines: ["The import function"], code },
    { layout: "end", seconds: 3, lines: ["Demo"] },
  ],
});

describe("a plan with a code scene", () => {
  it("keeps the real lines, a short window around the focus, inside the scene", async () => {
    const { run, proposals } = await make();
    await run(plan([{ path: "app/importer.py", from: 10, to: 12, label: "The read" }, { path: "app/importer.py", from: 20, to: 21 }]));
    const scene = proposals[0].proposal.scenes[1];
    expect(scene.code_steps).toHaveLength(2);
    expect(scene.code_steps[0]).toMatchObject({ path: "app/importer.py", language: "python", label: "The read", start_line: 7, focus_from: 10, focus_to: 12 });
    expect(scene.code_steps[0].text.split("\n")[0]).toBe("line_7 = 7");
    expect(scene.code_steps[0].text.split("\n")).toHaveLength(9);
    expect(scene.code_steps[1].label).toBe("The import function");
  });
  it("makes a tour scene that the tour format accepts", async () => {
    const { run, proposals } = await make();
    await run(plan([{ path: "app/importer.py", from: 1, to: 3 }]));
    const scenes = storyboardToScenes({ ...proposals[0].proposal }, [null, null, null]);
    expect(scenes[1].code).toHaveLength(1);
    expect(scenes[1].layers).toEqual([]);
    expect(validateTour({ schema: 2, scenes }, { diagrams: {} }).errors).toEqual([]);
  });
  it("is sent back for a file that does not exist, lines past the end, an image-like path and too many lines", async () => {
    const { run, proposals } = await make();
    await expect(run(plan([{ path: "app/missing.py", from: 1, to: 3 }]))).rejects.toThrow(/there is no code file "app\/missing.py"/);
    await expect(run(plan([{ path: "app/importer.py", from: 38, to: 45 }]))).rejects.toThrow(/has only 40 lines/);
    await expect(run(plan([{ path: "../secret.py", from: 1, to: 3 }]))).rejects.toThrow(/path must be a file path/);
    await expect(run(plan([{ path: "app/importer.py", from: 1, to: 30 }]))).rejects.toThrow(/at most 24 lines/);
    expect(proposals).toHaveLength(0);
  });
});
