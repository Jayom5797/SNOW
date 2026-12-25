import { describe, expect, it } from "vitest";
import { MAX_ATTEMPTS, SCENE_CODE_SYSTEM, sceneCodeBrief, writeSceneCode } from "../src/agent/scene-code.js";

const reply = (text, usage = { inputTokens: 100, outputTokens: 50 }) => ({ output: { message: { content: [{ text }] } }, usage });
const block = (code) => `Here you go\n\`\`\`tsx\n${code}\n\`\`\``;
const base = { modelId: "us.moonshotai.kimi-k3.1", kitApi: "KIT API TEXT", purpose: "show the result", facts: { name: "Glioma", value: 99.08 }, images: { "data/a.jpg": { aspect: 0.8 } }, seconds: 10 };

/** A converse that answers from a list, and records what it was sent. */
function scripted(answers) {
  const calls = [];
  const converse = async (request) => {
    calls.push(JSON.parse(JSON.stringify(request)));
    const next = answers[Math.min(calls.length - 1, answers.length - 1)];
    return typeof next === "function" ? next(request) : next;
  };
  return { converse, calls };
}

describe("sceneCodeBrief", () => {
  it("carries the purpose, the facts, the pictures and the length", () => {
    const brief = sceneCodeBrief({ purpose: "show the result", facts: { value: 99.08 }, images: { "data/a.jpg": { aspect: 0.8009 } }, seconds: 8, index: 3, count: 8 });
    expect(brief).toMatch(/Scene 3 of 8, 8 seconds/);
    expect(brief).toMatch(/show the result/);
    expect(brief).toMatch(/99\.08/);
    expect(brief).toMatch(/data\/a\.jpg \(aspect 0\.8009\)/);
  });
  it("says so when there is no picture", () => {
    expect(sceneCodeBrief({ purpose: "p", facts: {} })).toMatch(/no picture/);
  });
});

describe("SCENE_CODE_SYSTEM", () => {
  it("includes the kit API and the rules the checker enforces", () => {
    const system = SCENE_CODE_SYSTEM("KIT API TEXT");
    expect(system).toMatch(/KIT API TEXT/);
    expect(system).toMatch(/Split and Stack/);
    expect(system).toMatch(/TRUE figure/);
    expect(system).toMatch(/No network/);
  });
});

describe("writeSceneCode", () => {
  it("returns the first file that the checker accepts", async () => {
    const { converse, calls } = scripted([reply(block("const a = 1;"))]);
    const check = async () => ({ ok: true, problems: [], js: "exports.Scene = 1;", stage: "done" });
    const result = await writeSceneCode({ ...base, converse, check });
    expect(result).toMatchObject({ ok: true, attempts: 1, js: "exports.Scene = 1;", inputTokens: 100, outputTokens: 50 });
    expect(calls).toHaveLength(1);
    expect(calls[0].modelId).toBe("us.moonshotai.kimi-k3.1");
  });
  it("sends the checker's problems back and tries again", async () => {
    const { converse, calls } = scripted([reply(block("first")), reply(block("second"))]);
    const seen = [];
    const check = async ({ code }) => {
      seen.push(code);
      return code === "first" ? { ok: false, problems: ['The text "Glioma" is 40 px below the bottom.'], js: null, stage: "render" } : { ok: true, problems: [], js: "js", stage: "done" };
    };
    const result = await writeSceneCode({ ...base, converse, check });
    expect(result.ok).toBe(true);
    expect(result.attempts).toBe(2);
    expect(seen).toEqual(["first", "second"]);
    const second = calls[1].messages;
    expect(second.at(-1).content[0].text).toMatch(/did not pass[\s\S]*40 px below the bottom[\s\S]*complete corrected file/);
    expect(second.at(-2).role).toBe("assistant");
    expect(result.history[0].problems[0]).toMatch(/40 px/);
  });
  it("asks again when the answer has no code block, without calling the checker", async () => {
    const { converse } = scripted([reply("I cannot do that."), reply(block("code"))]);
    let checked = 0;
    const check = async () => ((checked += 1), { ok: true, problems: [], js: "js", stage: "done" });
    const result = await writeSceneCode({ ...base, converse, check });
    expect(result.ok).toBe(true);
    expect(checked).toBe(1);
    expect(result.history[0].problems[0]).toMatch(/No ```tsx code block/);
  });
  it("stops after the allowed attempts and returns the last problems and file", async () => {
    const { converse, calls } = scripted([reply(block("same"))]);
    const check = async () => ({ ok: false, problems: ["Most of the stage is empty."], js: null, stage: "render" });
    const result = await writeSceneCode({ ...base, converse, check });
    expect(result).toMatchObject({ ok: false, attempts: MAX_ATTEMPTS, code: "same", js: null });
    expect(result.problems).toEqual(["Most of the stage is empty."]);
    expect(calls).toHaveLength(MAX_ATTEMPTS);
  });
  it("stops when the model has used its output allowance", async () => {
    const { converse, calls } = scripted([reply(block("big"), { inputTokens: 10, outputTokens: 45000 })]);
    const check = async () => ({ ok: false, problems: ["too empty"], js: null, stage: "render" });
    const result = await writeSceneCode({ ...base, converse, check });
    expect(result.ok).toBe(false);
    expect(calls).toHaveLength(1);
    expect(result.problems.join()).toMatch(/allowance/);
  });
  it("hands the checker the facts, the pictures, the frames and the kept lines", async () => {
    const { converse } = scripted([reply(block("code"))]);
    let received;
    const check = async (input) => ((received = input), { ok: true, problems: [], js: "js", stage: "done" });
    await writeSceneCode({ ...base, converse, check, seconds: 8, keep: ["a \u2014 b"] });
    expect(received).toMatchObject({ code: "code", frames: 240, keep: ["a \u2014 b"], facts: { name: "Glioma", value: 99.08 }, images: { "data/a.jpg": { aspect: 0.8 } } });
  });
  it("does not let a failing checker end the loop silently: its error is raised", async () => {
    const { converse } = scripted([reply(block("code"))]);
    const check = async () => {
      throw new Error("checker unavailable");
    };
    await expect(writeSceneCode({ ...base, converse, check })).rejects.toThrow(/checker unavailable/);
  });
  it("passes sampling settings through, and none for a model that rejects them", async () => {
    const { converse, calls } = scripted([reply(block("code"))]);
    const check = async () => ({ ok: true, problems: [], js: "js", stage: "done" });
    await writeSceneCode({ ...base, converse, check, sampling: { temperature: 0.2 } });
    expect(calls[0].inferenceConfig).toEqual({ maxTokens: 10000, temperature: 0.2 });
    const second = scripted([reply(block("code"))]);
    await writeSceneCode({ ...base, converse: second.converse, check });
    expect(second.calls[0].inferenceConfig).toEqual({ maxTokens: 10000 });
  });
});
describe("a change to a scene that already exists", () => {
  const change = { purpose: "p", facts: { headline: "Glioma" }, current: "export const Scene = () => null;", change: "put the picture on the right" };
  it("shows the model the current file and the request, and tells it to change only that", () => {
    const brief = sceneCodeBrief(change);
    expect(brief).toMatch(/already exists/);
    expect(brief).toContain("export const Scene = () => null;");
    expect(brief).toMatch(/put the picture on the right/);
    expect(brief).toMatch(/keep everything else as it is/);
    expect(brief).toMatch(/cannot add a new figure or name/);
  });
  it("is an ordinary design when there is no request, or no current file", () => {
    expect(sceneCodeBrief({ ...change, change: null })).not.toMatch(/already exists/);
    expect(sceneCodeBrief({ ...change, current: null })).not.toMatch(/already exists/);
  });
  it("sends the request to the model on the first call", async () => {
    const { converse, calls } = scripted([reply(block("code"))]);
    const check = async () => ({ ok: true, problems: [], js: "js", stage: "done" });
    await writeSceneCode({ ...base, converse, check, current: change.current, change: change.change });
    expect(calls[0].messages[0].content[0].text).toMatch(/put the picture on the right/);
  });
});
