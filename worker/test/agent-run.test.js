import { describe, expect, it } from "vitest";
import { runAgent } from "../src/agent/run-agent.js";
import { JobCancelled } from "../src/import-repo.js";
import { UserError } from "../src/limits.js";
import { LIMITS, validateDiagramProposal } from "../src/agent/tools.js";
import { createFakeData } from "./helpers/fake-data.js";

const MAIN = ["import os", "", "def upload(path):", "    data = open(path).read()", "    return clean(data)", "", "class Cleaner:", "    def run(self, rows):", "        return rows", ""].join("\n");
const UTIL = ["def clean(data):", "    return data.strip()", ""].join("\n");
const FILES = { "app/main.py": MAIN, "app/util.py": UTIL };
const lookup = { hasFile: (path) => path in FILES, linesOf: (path) => FILES[path].split("\n") };
const ref = (extra = {}) => ({ path: "app/main.py", start_line: 3, end_line: 5, quote: "def upload(path):", ...extra });
const node = (id, label, references = [ref()]) => ({ id, label, references });
const good = () => ({ name: "Upload flow", nodes: [node("api", "Upload API"), node("cleaner", "Cleaner", [ref({ start_line: 7, end_line: 9, quote: "class Cleaner:" })])], edges: [{ from: "api", to: "cleaner", label: "hands over" }] });
const problemsOf = (input) => validateDiagramProposal(input, lookup).problems?.join(" | ") ?? "";

describe("validateDiagramProposal", () => {
  it("accepts a good proposal and returns it cleaned", () => {
    const result = validateDiagramProposal(good(), lookup);
    expect(result.ok).toBe(true);
    expect(result.proposal.nodes[0]).toEqual({ id: "api", label: "Upload API", references: [{ path: "app/main.py", start_line: 3, end_line: 5 }] });
    expect(result.proposal.edges).toEqual([{ from: "api", to: "cleaner", label: "hands over" }]);
  });

  it("drops the quote and anything unknown from the cleaned references", () => {
    const input = good();
    input.nodes[0].references[0].evil = "<script>";
    expect(JSON.stringify(validateDiagramProposal(input, lookup).proposal)).not.toMatch(/quote|evil|script/);
  });

  it("accepts a quote that differs from the file only in spacing", () => {
    const input = good();
    input.nodes[0].references[0].quote = "def   upload(path):";
    expect(validateDiagramProposal(input, lookup).ok).toBe(true);
  });

  it("rejects a file that isn't in the repository, and says to use list_files", () => {
    const input = good();
    input.nodes[0].references[0].path = "app/nope.py";
    expect(problemsOf(input)).toMatch(/"app\/nope\.py" is not in this repository.*list_files/);
  });

  it("rejects line ranges that are not valid for the file", () => {
    for (const [start_line, end_line] of [[0, 3], [5, 3], [1, 999], [1.5, 3]]) {
      const input = good();
      Object.assign(input.nodes[0].references[0], { start_line, end_line });
      expect(problemsOf(input), `${start_line}-${end_line}`).toMatch(/lines .* are not valid for app\/main\.py/);
    }
  });

  it("rejects a quote that is not in those lines, which is how an invented line is caught", () => {
    const input = good();
    input.nodes[0].references[0].quote = "def upload_everything(path):";
    expect(problemsOf(input)).toMatch(/the quote is not in lines 3 to 5 of app\/main\.py.*ONE short line.*These lines really say:\n\s+def upload\(path\):/);
  });
  it("accepts a quote copied with the line numbers that read_file_range prints", () => {
    const input = good();
    input.nodes[0].references[0].quote = "3: def upload(path):\n4:     data = open(path).read()";
    expect(problemsOf(input)).toBe("");
  });

  it("rejects a missing or tiny quote, and a range of more than 80 lines", () => {
    const missing = good();
    delete missing.nodes[0].references[0].quote;
    expect(problemsOf(missing)).toMatch(/quote of at least 4 characters/);
    const long = good();
    FILES["app/long.py"] = Array.from({ length: 200 }, (_, i) => `line ${i}`).join("\n");
    expect(problemsOf({ ...long, nodes: [node("a", "A", [{ path: "app/long.py", start_line: 1, end_line: 100, quote: "line 5" }]), node("b", "B")] })).toMatch(/at most 80 lines/);
    delete FILES["app/long.py"];
  });

  it("requires each node to have references, and limits how many nodes there are", () => {
    const none = good();
    none.nodes[0].references = [];
    expect(problemsOf(none)).toMatch(/give 1 to 3 references/);
    expect(problemsOf({ ...good(), nodes: [good().nodes[0]] })).toMatch(/Give 2 to 12 nodes/);
    const many = { ...good(), nodes: Array.from({ length: LIMITS.maxNodes + 1 }, (_, i) => node(`n${i}`, `Node ${i}`)) };
    expect(problemsOf(many)).toMatch(/Give 2 to 12 nodes/);
  });

  it("rejects bad ids, repeated ids and long labels", () => {
    expect(problemsOf({ ...good(), nodes: [node("Bad Id", "A"), node("b", "B")] })).toMatch(/id must be lowercase/);
    expect(problemsOf({ ...good(), nodes: [node("a", "A"), node("a", "B")], edges: [] })).toMatch(/id a is used twice/);
    expect(problemsOf({ ...good(), nodes: [node("a", "x".repeat(81)), node("b", "B")], edges: [] })).toMatch(/label must be 1 to 80/);
  });

  it("rejects edges to nodes that don't exist, to themselves, or repeated", () => {
    expect(problemsOf({ ...good(), edges: [{ from: "api", to: "ghost" }] })).toMatch(/"ghost" is not a node you listed/);
    expect(problemsOf({ ...good(), edges: [{ from: "api", to: "api" }] })).toMatch(/can't connect to itself/);
    expect(problemsOf({ ...good(), edges: [{ from: "api", to: "cleaner" }, { from: "api", to: "cleaner" }] })).toMatch(/listed twice/);
  });

  it("answers with problems, not an exception, for rubbish", () => {
    for (const rubbish of [null, undefined, 5, "text", [], {}]) expect(validateDiagramProposal(rubbish, lookup).ok).toBe(false);
  });
});

// ---- the whole job, with a scripted model --------------------------------------------------
const OWNER = "user-1";
const REPO = "0a1b2c3d-0000-4000-8000-000000000001";
const say = (text, usage = { inputTokens: 500, outputTokens: 50 }, stopReason = "end_turn") => ({ output: { message: { role: "assistant", content: [{ text }] } }, stopReason, usage });
const ask = (...calls) => ({ output: { message: { role: "assistant", content: calls.map(([name, input], i) => ({ toolUse: { toolUseId: `t${i}`, name, input } })) } }, stopReason: "tool_use", usage: { inputTokens: 500, outputTokens: 50 } });

function world({ jobStatus = "running", input } = {}) {
  const data = createFakeData({
    repositories: [{ id: REPO, owner_id: OWNER, github_owner: "acme", github_name: "demo" }],
    snapshots: [{ id: "snap-1", repository_id: REPO, owner_id: OWNER, status: "ready", completed_at: "2026-01-01", file_count: 2 }],
    snapshot_files: [
      { id: 1, snapshot_id: "snap-1", path: "app/main.py", language: "python", support_level: "deep", line_count: 10 },
      { id: 2, snapshot_id: "snap-1", path: "app/util.py", language: "python", support_level: "deep", line_count: 3 },
    ],
    symbols: [{ id: 1, snapshot_id: "snap-1", file_id: 1, name: "upload", qualified_name: "app.main.upload", kind: "function", start_line: 3, end_line: 5 }],
    symbol_edges: [],
    jobs: [{ id: "job-1", owner_id: OWNER, status: jobStatus }],
  });
  const storage = { get: async (key) => Buffer.from(FILES[key.replace("snapshots/snap-1/", "")] ?? (() => { throw new Error("no such object"); })()) };
  const job = { id: "job-1", owner_id: OWNER, type: "run_agent", input: input ?? { agent: "tour_builder", repository_id: REPO, goal: "Explain how an upload works." } };
  const reports = [];
  const report = async (progress, message) => reports.push([progress, message]);
  return { data, storage, job, report, reports };
}
const scripted = (responses) => {
  const queue = [...responses];
  const requests = [];
  return { requests, converse: async (request) => { requests.push(request); const next = queue.shift(); if (!next) throw new Error("script ran out"); if (next instanceof Error) throw next; return next; } };
};

describe("runAgent", () => {
  it("explores, proposes a diagram, records every step, and leaves one pending suggestion", async () => {
    const w = world();
    const bedrock = scripted([ask(["list_files", {}]), ask(["read_file_range", { path: "app/main.py", start_line: 1, end_line: 9 }]), ask(["propose_diagram", good()]), say("I proposed one diagram of the upload flow.")]);
    const result = await runAgent({ client: w.data, storage: w.storage, job: w.job, report: w.report, bedrock: bedrock.converse });
    expect(result).toMatchObject({ suggestions: 1, stop_reason: "finished", steps: 4 });
    const [run] = w.data.tables.agent_runs;
    expect(run).toMatchObject({ owner_id: OWNER, job_id: "job-1", agent: "tour_builder", status: "succeeded", stop_reason: "finished", step_count: 4, input_tokens: 2000, output_tokens: 200 });
    expect(run.cost_estimate).toBeGreaterThan(0);
    expect(run.summary).toBe("I proposed one diagram of the upload flow.");
    expect(w.data.tables.agent_steps.filter((step) => step.kind === "tool").map((step) => step.tool)).toEqual(["list_files", "read_file_range", "propose_diagram"]);
    expect(w.data.tables.agent_steps.every((step) => step.owner_id === OWNER && step.run_id === run.id)).toBe(true);
    const [suggestion] = w.data.tables.agent_suggestions;
    expect(suggestion).toMatchObject({ owner_id: OWNER, run_id: run.id, target: "diagram", title: "Upload flow" });
    expect(suggestion.proposal.nodes).toHaveLength(2);
    expect(w.reports.length).toBeGreaterThan(0);
  });

  it("sends the goal and the repository's name, and reads files only from this snapshot", async () => {
    const w = world();
    const bedrock = scripted([ask(["read_file_range", { path: "../../etc/passwd" }]), say("ok")]);
    await runAgent({ client: w.data, storage: w.storage, job: w.job, report: w.report, bedrock: bedrock.converse });
    expect(bedrock.requests[0].system[0].text).toContain('"acme/demo"');
    expect(bedrock.requests[0].messages[0].content[0].text).toBe("Explain how an upload works.");
    const step = w.data.tables.agent_steps.find((item) => item.tool === "read_file_range");
    expect(step.is_error).toBe(true);
    expect(step.output).toContain('There is no file "../../etc/passwd"');
  });

  it("returns a bad proposal to the agent as errors, and does not store it", async () => {
    const w = world();
    const wrong = good();
    wrong.nodes[0].references[0].quote = "an invented line";
    const bedrock = scripted([ask(["propose_diagram", wrong]), ask(["propose_diagram", good()]), say("fixed")]);
    const result = await runAgent({ client: w.data, storage: w.storage, job: w.job, report: w.report, bedrock: bedrock.converse });
    expect(result.suggestions).toBe(1);
    const steps = w.data.tables.agent_steps.filter((step) => step.tool === "propose_diagram");
    expect(steps[0].is_error).toBe(true);
    expect(steps[0].output).toContain("the quote is not in lines 3 to 5");
    expect(steps[1].is_error).toBe(false);
  });

  it("allows at most three proposals", async () => {
    const w = world();
    const bedrock = scripted([ask(["propose_diagram", good()]), ask(["propose_diagram", good()]), ask(["propose_diagram", good()]), ask(["propose_diagram", good()]), say("done")]);
    const result = await runAgent({ client: w.data, storage: w.storage, job: w.job, report: w.report, bedrock: bedrock.converse });
    expect(result.suggestions).toBe(3);
    expect(w.data.tables.agent_steps.filter((step) => step.tool === "propose_diagram").at(-1).output).toContain("already proposed 3 diagrams");
  });

  it("finds symbols, and never builds a filter from the raw text", async () => {
    const w = world();
    const bedrock = scripted([ask(["search_symbols", { query: "upl" }]), ask(["search_symbols", { query: "%,name.eq.x" }]), say("ok")]);
    await runAgent({ client: w.data, storage: w.storage, job: w.job, report: w.report, bedrock: bedrock.converse });
    const [found, odd] = w.data.tables.agent_steps.filter((step) => step.tool === "search_symbols");
    expect(found.output).toContain("app.main.upload (function) app/main.py lines 3 to 5");
    expect(odd.output).not.toContain("name.eq");
  });

  it("records a stop at the step limit as stopped, with the reason, and keeps what it found", async () => {
    const w = world();
    const bedrock = scripted(Array.from({ length: 8 }, () => ask(["list_files", {}])));
    const result = await runAgent({ client: w.data, storage: w.storage, job: w.job, report: w.report, bedrock: bedrock.converse, limits: { maxSteps: 3 } });
    expect(result.stop_reason).toBe("step_limit");
    expect(w.data.tables.agent_runs[0]).toMatchObject({ status: "stopped", stop_reason: "step_limit", step_count: 3 });
    expect(w.data.tables.agent_runs[0].error).toMatch(/used all of its steps/);
  });

  it("stops when the creator cancels, and records it", async () => {
    const w = world();
    const bedrock = scripted([ask(["list_files", {}]), say("never")]);
    const converse = async (request) => {
      const answer = await bedrock.converse(request);
      w.data.tables.jobs[0].status = "cancelled";
      return answer;
    };
    await expect(runAgent({ client: w.data, storage: w.storage, job: w.job, report: w.report, bedrock: converse })).rejects.toBeInstanceOf(JobCancelled);
    expect(w.data.tables.agent_runs[0]).toMatchObject({ status: "cancelled", stop_reason: "cancelled" });
  });

  it("turns a model failure into a plain message and a failed run", async () => {
    const w = world();
    const bedrock = scripted([new Error("AccessDeniedException: no model access")]);
    await expect(runAgent({ client: w.data, storage: w.storage, job: w.job, report: w.report, bedrock: bedrock.converse })).rejects.toThrow("The AI service didn't answer");
    expect(w.data.tables.agent_runs[0]).toMatchObject({ status: "failed", stop_reason: "error" });
    expect(w.data.tables.agent_runs[0].error).toContain("no model access");
  });

  it("says so when the agent finishes without proposing anything", async () => {
    const w = world();
    const result = await runAgent({ client: w.data, storage: w.storage, job: w.job, report: w.report, bedrock: scripted([say("I have nothing to add.")]).converse });
    expect(result.suggestions).toBe(0);
    expect(result.note).toBe("The agent finished without proposing anything.");
  });

  it.each([
    [{ agent: "tour_builder", repository_id: REPO, goal: "   " }, /Describe what the tour should explain/],
    [{ agent: "tour_builder", repository_id: REPO, goal: "x".repeat(501) }, /1 to 500 characters/],
    [{ agent: "tour_builder", repository_id: "nope", goal: "Explain." }, /Choose one of your imported repositories/],
    [{ agent: "hacker", repository_id: REPO, goal: "Explain." }, /isn't available yet/],
    [{ agent: "tour_builder", repository_id: "0a1b2c3d-0000-4000-8000-0000000000ff", goal: "Explain." }, /repository wasn't found/],
  ])("refuses the input %j before calling the model", async (input, message) => {
    const w = world({ input });
    const bedrock = scripted([say("never")]);
    await expect(runAgent({ client: w.data, storage: w.storage, job: w.job, report: w.report, bedrock: bedrock.converse })).rejects.toThrow(message);
    expect(bedrock.requests).toHaveLength(0);
    expect(w.data.tables.agent_runs ?? []).toHaveLength(0);
  });

  it("will not look at another user's repository", async () => {
    const w = world();
    w.data.tables.repositories[0].owner_id = "someone-else";
    const bedrock = scripted([say("never")]);
    await expect(runAgent({ client: w.data, storage: w.storage, job: w.job, report: w.report, bedrock: bedrock.converse })).rejects.toThrow("repository wasn't found");
    expect(bedrock.requests).toHaveLength(0);
  });

  it("explains that the agent runs in the cloud when there is no model on this machine", async () => {
    const w = world();
    await expect(runAgent({ client: w.data, storage: w.storage, job: w.job, report: w.report, bedrock: null })).rejects.toBeInstanceOf(UserError);
  });

  it("needs a finished import", async () => {
    const w = world();
    w.data.tables.snapshots[0].status = "importing";
    await expect(runAgent({ client: w.data, storage: w.storage, job: w.job, report: w.report, bedrock: scripted([]).converse })).rejects.toThrow("no finished import");
  });
});

describe("runAgent in storyboard mode", () => {
  const storyInput = (goal = "A 40 second video for the demo.") => ({ agent: "tour_builder", mode: "storyboard", repository_id: REPO, goal });
  const board = (overrides = {}) => ({
    title: "How an upload becomes a result",
    scenes: [
      { layout: "title", seconds: 3, lines: ["Demo", "Upload a file, get a result"] },
      { layout: "statement", seconds: 5, lines: ["Cleaning happens in the background", "The API answers at once"] },
      { layout: "diagram", seconds: 8, lines: ["The upload hands rows to the cleaner"], diagram: good() },
      { layout: "end", seconds: 4, lines: ["Demo", "Upload a file, get a result"] },
    ],
    ...overrides,
  });
  it("proposes one storyboard as a scene suggestion, with the diagram checked against the code", async () => {
    const w = world({ input: storyInput() });
    const bedrock = scripted([ask(["read_file_range", { path: "app/main.py", start_line: 1, end_line: 9 }]), ask(["propose_storyboard", board()]), say("I proposed a four scene storyboard.")]);
    const result = await runAgent({ client: w.data, storage: w.storage, job: w.job, report: w.report, bedrock: bedrock.converse });
    expect(result).toMatchObject({ suggestions: 1, stop_reason: "finished" });
    const [suggestion] = w.data.tables.agent_suggestions;
    expect(suggestion).toMatchObject({ owner_id: OWNER, target: "scene", title: "How an upload becomes a result" });
    expect(suggestion.proposal.kind).toBe("storyboard");
    expect(suggestion.proposal.scenes).toHaveLength(4);
    expect(suggestion.proposal.scenes[2].diagram.nodes[0]).toEqual({ id: "api", label: "Upload API", references: [{ path: "app/main.py", start_line: 3, end_line: 5 }] });
    expect(JSON.stringify(suggestion.proposal)).not.toMatch(/quote/);
  });
  it("gives the model the storyboard tool and the storyboard prompt, not the diagram tool", async () => {
    const w = world({ input: storyInput() });
    const bedrock = scripted([say("nothing to do")]);
    await runAgent({ client: w.data, storage: w.storage, job: w.job, report: w.report, bedrock: bedrock.converse });
    const names = bedrock.requests[0].toolConfig.tools.map((tool) => tool.toolSpec.name);
    expect(names).toContain("propose_storyboard");
    expect(names).not.toContain("propose_diagram");
    expect(bedrock.requests[0].system[0].text).toMatch(/storyboard writer/);
    expect(bedrock.requests[0].system[0].text).toMatch(/Do not invent numbers/);
  });
  it("returns a storyboard with a made-up quote in its diagram to the model, and stores nothing", async () => {
    const w = world({ input: storyInput() });
    const wrong = board();
    wrong.scenes[2].diagram.nodes[0].references[0].quote = "an invented line";
    const bedrock = scripted([ask(["propose_storyboard", wrong]), ask(["propose_storyboard", board()]), say("fixed")]);
    const result = await runAgent({ client: w.data, storage: w.storage, job: w.job, report: w.report, bedrock: bedrock.converse });
    expect(result.suggestions).toBe(1);
    const steps = w.data.tables.agent_steps.filter((step) => step.tool === "propose_storyboard");
    expect(steps[0].is_error).toBe(true);
    expect(steps[0].output).toMatch(/scene 3 diagram: node 1 \(api\), reference 1: the quote is not in lines 3 to 5/);
    expect(steps[1].is_error).toBe(false);
  });
  it("returns shape problems too: a dash, too many seconds, a title scene in the middle", async () => {
    const w = world({ input: storyInput() });
    const bad = board();
    bad.scenes[1].lines = ["Slow \u2014 and costly"];
    bad.scenes[1].seconds = 60;
    const bedrock = scripted([ask(["propose_storyboard", bad]), say("gave up")]);
    const result = await runAgent({ client: w.data, storage: w.storage, job: w.job, report: w.report, bedrock: bedrock.converse });
    expect(result.suggestions).toBe(0);
    const step = w.data.tables.agent_steps.find((item) => item.tool === "propose_storyboard");
    expect(step.is_error).toBe(true);
    expect(step.output).toMatch(/do not use dashes/);
    expect(step.output).toMatch(/seconds must be from 2 to 20/);
  });
  it("allows only one storyboard per run", async () => {
    const w = world({ input: storyInput() });
    const bedrock = scripted([ask(["propose_storyboard", board()]), ask(["propose_storyboard", board()]), say("done")]);
    const result = await runAgent({ client: w.data, storage: w.storage, job: w.job, report: w.report, bedrock: bedrock.converse });
    expect(result.suggestions).toBe(1);
    expect(w.data.tables.agent_steps.filter((step) => step.tool === "propose_storyboard").at(-1).output).toContain("already proposed a storyboard");
  });
  it("accepts a brief of up to 800 characters, and refuses a longer one", async () => {
    const long = world({ input: storyInput("x".repeat(801)) });
    await expect(runAgent({ client: long.data, storage: long.storage, job: long.job, report: long.report, bedrock: scripted([]).converse })).rejects.toBeInstanceOf(UserError);
    const fine = world({ input: storyInput("x".repeat(800)) });
    const result = await runAgent({ client: fine.data, storage: fine.storage, job: fine.job, report: fine.report, bedrock: scripted([say("ok")]).converse });
    expect(result.stop_reason).toBe("finished");
  });
  it("keeps the 500 character limit for the diagram mode", async () => {
    const w = world({ input: { agent: "tour_builder", repository_id: REPO, goal: "x".repeat(501) } });
    await expect(runAgent({ client: w.data, storage: w.storage, job: w.job, report: w.report, bedrock: scripted([]).converse })).rejects.toBeInstanceOf(UserError);
  });
});
