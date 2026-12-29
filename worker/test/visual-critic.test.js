import { describe, expect, it } from "vitest";
import { cleanVerdict, critiqueFrames, criticPrompt } from "../src/agent/visual-critic.js";

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
const frames = [{ label: "p15", png }, { label: "p50", png }, { label: "p80", png }];
const reply = (text) => ({ output: { message: { content: [{ text }] } }, usage: { inputTokens: 3000, outputTokens: 150 } });

describe("cleanVerdict", () => {
  const labels = ["p15", "p50"];
  it("keeps well-formed issues about frames that were sent", () => {
    const out = cleanVerdict({ issues: [{ frame: "p50", kind: "overlap", what: "The title covers the caption.", fix: "Move the caption down." }] }, labels);
    expect(out).toEqual({ verdict: "problems", issues: [{ frame: "p50", kind: "overlap", what: "The title covers the caption.", fix: "Move the caption down." }] });
  });
  it("drops an invented frame, an unknown kind and an empty description", () => {
    const out = cleanVerdict({ issues: [{ frame: "p99", kind: "overlap", what: "x" }, { frame: "p15", kind: "magic", what: "x" }, { frame: "p15", kind: "other", what: "  " }, null, "text"] }, labels);
    expect(out).toEqual({ verdict: "ok", issues: [] });
  });
  it("is ok with no issues and caps a long list", () => {
    expect(cleanVerdict({ verdict: "problems" }, labels).verdict).toBe("ok");
    const many = Array.from({ length: 30 }, () => ({ frame: "p15", kind: "other", what: "a fault" }));
    expect(cleanVerdict({ issues: many }, labels).issues).toHaveLength(8);
  });
});

describe("critiqueFrames", () => {
  it("sends every frame as a picture, in order, with its label", async () => {
    let sent;
    await critiqueFrames({ converse: async (request) => ((sent = request), reply('{"verdict":"ok","issues":[]}')), modelId: "us.amazon.nova-2-lite-v1:0", frames });
    const blocks = sent.messages[0].content;
    expect(blocks.filter((block) => block.image)).toHaveLength(3);
    expect(blocks.filter((block) => block.text?.startsWith("Frame ")).map((block) => block.text)).toEqual(["Frame p15:", "Frame p50:", "Frame p80:"]);
    expect(sent.inferenceConfig.temperature).toBe(0);
  });
  it("returns the verdict, tokens and an estimated cost, and changes nothing", async () => {
    const out = await critiqueFrames({ converse: async () => reply('Sure {"issues":[{"frame":"p80","kind":"small_text","what":"The caption is tiny.","fix":"Make it larger."}]}'), modelId: "us.amazon.nova-pro-v1:0", frames });
    expect(out.verdict).toBe("problems");
    expect(out.issues[0].kind).toBe("small_text");
    expect(out.inputTokens).toBe(3000);
    expect(out.cost).toBeGreaterThan(0);
    expect(Object.keys(out)).not.toContain("code");
  });
  it("marks an answer that is not JSON as unreadable rather than as ok", async () => {
    const out = await critiqueFrames({ converse: async () => reply("It looks fine to me."), modelId: "us.amazon.nova-pro-v1:0", frames });
    expect(out.verdict).toBe("unreadable");
  });
  it("treats text inside the prompt as the style only", () => {
    expect(criticPrompt({ style: "STYLE: Swiss", labels: ["a"] })).toContain("STYLE: Swiss");
  });
});
