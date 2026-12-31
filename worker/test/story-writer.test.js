import { describe, expect, it } from "vitest";
import { codeExcerpts, storyBrief, writeStory } from "../src/agent/story-writer.js";
import { runAgent } from "../src/agent/run-agent.js";
import { createFakeData } from "./helpers/fake-data.js";

const answers = { who: "My sister forgets which plants to water.", why: "I wanted a reminder that knows each plant.", hard: "The reminders fired twice after every deploy.", proud: "My sister has not lost a plant since then." };
const reply = (value) => ({ output: { message: { content: [{ text: typeof value === "string" ? value : JSON.stringify(value) }] } }, usage: { inputTokens: 900, outputTokens: 300 } });
const line = (part, text, id) => ({ part, text, source: { kind: "answer", id } });
const good = { lines: [line("opening", answers.who, "who"), line("why", answers.why, "why"), line("bug", answers.hard, "hard")] };
const MODEL = "us.moonshotai.kimi-k3.1";

describe("storyBrief", () => {
  it("gives the listener's guide and every answer with its id", () => {
    const text = storyBrief({ answers, audience: "family", excerpts: "" });
    expect(text).toContain("For my family");
    expect(text).toContain('id "hard"');
    expect(text).toContain("Write no lines with a code source");
  });
});

describe("codeExcerpts", () => {
  it("picks the files that mention what the creator talked about, and leaves out tests", async () => {
    const files = [{ path: "app/remind.py" }, { path: "app/other.py" }, { path: "tests/remind.test.py" }, { path: "logo.png" }];
    const text = { "app/remind.py": "def reminders():\n    pass", "app/other.py": "x = 1", "tests/remind.test.py": "reminders" };
    const out = await codeExcerpts({ files, answers, read: async (path) => text[path] });
    expect(out.excerpts.indexOf("app/remind.py")).toBeLessThan(out.excerpts.indexOf("app/other.py"));
    expect(out.excerpts).not.toContain("tests/");
    expect(out.linesOf("app/remind.py")).toHaveLength(2);
    expect(out.linesOf("tests/remind.test.py")).toBeNull();
  });
});

describe("writeStory", () => {
  it("returns the script when it stays with the answers", async () => {
    const out = await writeStory({ converse: async () => reply(good), modelId: MODEL, answers, audience: "family" });
    expect(out).toMatchObject({ ok: true, attempts: 1 });
  });
  it("sends an invented feeling back and takes the repaired script", async () => {
    const bad = { lines: [...good.lines, line("why", "I was so frustrated that I almost gave up on the plant reminder.", "why")] };
    const replies = [reply(bad), reply(good)];
    const seen = [];
    const out = await writeStory({ converse: async (request) => (seen.push(request.messages.length), replies.shift()), modelId: MODEL, answers, audience: "family" });
    expect(out).toMatchObject({ ok: true, attempts: 2 });
    expect(seen).toEqual([1, 3]);
  });
  it("does not call the model until the questions are answered", async () => {
    let calls = 0;
    const out = await writeStory({ converse: async () => (calls += 1), modelId: MODEL, answers: { who: "x" }, audience: "family" });
    expect(out.ok).toBe(false);
    expect(calls).toBe(0);
  });
});

describe("a story run", () => {
  const OWNER = "user-1";
  const REPO = "0a1b2c3d-0000-4000-8000-000000000009";
  it("keeps the script as one pending suggestion", async () => {
    const saved = process.env.SCENE_CODE_MODEL_ID;
    process.env.SCENE_CODE_MODEL_ID = MODEL;
    const data = createFakeData({
      repositories: [{ id: REPO, owner_id: OWNER, github_owner: "snow", github_name: "prompt-videos" }],
      snapshots: [{ id: "snap", repository_id: REPO, owner_id: OWNER, status: "ready", completed_at: "2026-01-01", file_count: 0 }],
      jobs: [{ id: "job-1", owner_id: OWNER, status: "running" }],
    });
    const job = { id: "job-1", owner_id: OWNER, type: "run_agent", input: { agent: "tour_builder", repository_id: REPO, mode: "story", goal: "My story", story: { answers, audience: "recruiter" } } };
    const result = await runAgent({ client: data, storage: { get: async () => Buffer.alloc(0) }, job, report: async () => {}, bedrock: async () => reply(good) });
    expect(result).toMatchObject({ suggestions: 1, stop_reason: "finished" });
    expect(data.tables.agent_suggestions[0].proposal).toMatchObject({ kind: "story-script" });
    if (saved === undefined) delete process.env.SCENE_CODE_MODEL_ID;
    else process.env.SCENE_CODE_MODEL_ID = saved;
  });
});