// The chat helper: a question about the code is answered with one diagram and a script to say over it. The script follows the same
// writing rules as a storyboard's narration, and a chat run uses the chat instructions.
import { describe, expect, it } from "vitest";
import { runAgent } from "../src/agent/run-agent.js";
import { createTourBuilderTools } from "../src/agent/tools.js";
import { createFakeData } from "./helpers/fake-data.js";

const MAIN = ["def upload(path):", "    data = open(path).read()", "    return clean(data)", "", "class Cleaner:", "    def run(self, rows):", "        return rows", ""].join("\n");
const OWNER = "user-1";
const REPO = "0a1b2c3d-0000-4000-8000-000000000003";
const storage = { get: async (key) => { if (key === "snapshots/snap-1/app/main.py") return Buffer.from(MAIN); throw new Error("no such object"); } };
const data = () =>
  createFakeData({
    repositories: [{ id: REPO, owner_id: OWNER, github_owner: "acme", github_name: "demo" }],
    snapshots: [{ id: "snap-1", repository_id: REPO, owner_id: OWNER, status: "ready", completed_at: "2026-01-01", file_count: 1 }],
    snapshot_files: [{ id: 1, snapshot_id: "snap-1", path: "app/main.py", language: "python", support_level: "deep", line_count: 8, size_bytes: MAIN.length }],
    symbols: [],
    symbol_edges: [],
    jobs: [{ id: "job-1", owner_id: OWNER, status: "running" }],
  });
const proposal = (script) => ({
  name: "Upload to cleaner",
  ...(script === undefined ? {} : { script }),
  nodes: [
    { id: "upload", label: "Upload", references: [{ path: "app/main.py", start_line: 1, end_line: 3, quote: "def upload(path):" }] },
    { id: "cleaner", label: "Cleaner", references: [{ path: "app/main.py", start_line: 5, end_line: 7, quote: "class Cleaner:" }] },
  ],
  edges: [{ from: "upload", to: "cleaner", label: "rows" }],
});
const make = async () => {
  const proposals = [];
  const { tools } = await createTourBuilderTools({ client: data(), storage, snapshotId: "snap-1", onProposal: async (item) => proposals.push(item), mode: "diagram" });
  return { propose: tools.find((tool) => tool.name === "propose_diagram"), proposals };
};

describe("a script on a diagram proposal", () => {
  it("is kept with the proposal, cleaned", async () => {
    const { propose, proposals } = await make();
    await propose.run(proposal("The upload hands the rows to the cleaner.   Then the report is written."));
    expect(proposals[0].proposal.script).toBe("The upload hands the rows to the cleaner. Then the report is written.");
  });
  it("is optional", async () => {
    const { propose, proposals } = await make();
    await propose.run(proposal(undefined));
    expect(proposals[0].proposal).not.toHaveProperty("script");
  });
  it("is sent back with a reason when it uses a dash, reads a file path, or is too long", async () => {
    const { propose, proposals } = await make();
    await expect(propose.run(proposal("The upload \u2014 then the cleaner."))).rejects.toThrow(/dashes/);
    await expect(propose.run(proposal("It lives in app/main.py and runs first."))).rejects.toThrow(/file path/);
    await expect(propose.run(proposal("word ".repeat(200)))).rejects.toThrow(/at most 600/);
    expect(proposals).toHaveLength(0);
  });
  it("is described to the model", async () => {
    const { propose } = await make();
    expect(propose.schema.properties.script.type).toBe("string");
    expect(propose.description).toMatch(/script/);
  });
});

describe("a chat run", () => {
  const ask = (...calls) => ({ output: { message: { role: "assistant", content: calls.map(([name, input], i) => ({ toolUse: { toolUseId: `t${i}`, name, input } })) } }, stopReason: "tool_use", usage: { inputTokens: 100, outputTokens: 10 } });
  const say = (text) => ({ output: { message: { role: "assistant", content: [{ text }] } }, stopReason: "end_turn", usage: { inputTokens: 100, outputTokens: 10 } });
  it("uses the chat instructions, accepts a short question, and saves the diagram with its script", async () => {
    const world = data();
    const queue = [ask(["read_file_range", { path: "app/main.py" }]), ask(["propose_diagram", proposal("The upload hands the rows to the cleaner.")]), say("Here it is.")];
    const requests = [];
    const bedrock = async (request) => {
      requests.push(request);
      return queue.shift();
    };
    const job = { id: "job-1", owner_id: OWNER, type: "run_agent", input: { agent: "tour_builder", mode: "chat", repository_id: REPO, goal: "How does an upload get cleaned?" } };
    await runAgent({ client: world, storage, job, report: async () => {}, bedrock });
    expect(requests[0].system[0].text).toMatch(/chat helper/);
    const saved = (await world.from("agent_suggestions").select("*")).data;
    expect(saved).toHaveLength(1);
    expect(saved[0].proposal.script).toBe("The upload hands the rows to the cleaner.");
  });
  it("still refuses an empty question", async () => {
    const job = { id: "job-1", owner_id: OWNER, type: "run_agent", input: { agent: "tour_builder", mode: "chat", repository_id: REPO, goal: "   " } };
    await expect(runAgent({ client: data(), storage, job, report: async () => {}, bedrock: async () => ({}) })).rejects.toThrow(/Describe what/);
  });
});