// The write_scene_code job: a built scene of the creator's own draft -> a designed version, checked, returned for the browser to save.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { UserError } from "../src/limits.js";
import { decodeCode, encodeCode } from "../../shared/code-text.js";
import { secondsOf, writeSceneCodeJob } from "../src/write-scene-code.js";
import { createFakeData } from "./helpers/fake-data.js";

const OWNER = "owner-1";
const OTHER = "owner-2";
const TOUR = "0a1b2c3d-0000-4000-8000-000000000010";
const ASSET = "5b1f0d6e-0000-4000-8000-0000000000aa";
const text = (t, y, extra = {}) => ({ key: `t${y}`, kind: "text", text: t, x: 1000, y, w: 6000, size: "medium", style: "plain", ...extra });
const builtScene = (extra = {}) => ({
  key: "scene-1",
  title: "Result",
  notes: "The module answers with Glioma.",
  recording: null,
  diagram_id: null,
  highlights: [],
  duration_ms: 8000,
  layers: [text("Glioma, 99.08% sure", 500, { size: "large" }), text("Four CNNs and an ensemble", 6000), { key: "p1", kind: "image", asset: ASSET, alt: "scan.jpg from the repository", x: 600, y: 2000, w: 3400 }],
  ...extra,
});
const png = (w, h) => {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b);
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return b;
};
const world = ({ scenes = [builtScene()], recordings } = {}) => {
  const data = createFakeData({
    tour_drafts: [{ id: "d1", tour_id: TOUR, owner_id: OWNER, content: { schema: 2, scenes } }],
    recordings: recordings ?? [{ id: ASSET, owner_id: OWNER, kind: "image", status: "ready" }],
  });
  const reads = [];
  const storage = { get: async (key) => (reads.push(key), png(354, 442)) };
  return { data, storage, reads };
};
const job = (input = {}, owner = OWNER) => ({ id: "job-1", owner_id: owner, input: { tour_id: TOUR, scene_key: "scene-1", ...input } });
const okReply = (code = "export const Scene = () => null;") => ({ output: { message: { content: [{ text: `\`\`\`tsx\n${code}\n\`\`\`` }] } }, usage: { inputTokens: 1000, outputTokens: 400 } });
const goodChecker = async () => ({ ok: true, problems: [], js: "exports.Scene = function () { return null; };", stage: "done" });
const run = (w, j = job(), over = {}) => writeSceneCodeJob({ client: w.data, storage: w.storage, job: j, report: async () => {}, bedrock: async () => okReply(), sceneChecker: goodChecker, kitApi: "KIT", ...over });

let saved;
beforeEach(() => {
  saved = process.env.SCENE_CODE_MODEL_ID;
  process.env.SCENE_CODE_MODEL_ID = "us.moonshotai.kimi-k3.1";
});
afterEach(() => {
  if (saved === undefined) delete process.env.SCENE_CODE_MODEL_ID;
  else process.env.SCENE_CODE_MODEL_ID = saved;
});

describe("secondsOf", () => {
  it("uses the scene's own length, its recording's, or ten, between 3 and 30", () => {
    expect(secondsOf({ duration_ms: 8000 })).toBe(8);
    expect(secondsOf({ recording: { duration_ms: 12400 } })).toBe(12);
    expect(secondsOf({})).toBe(10);
    expect(secondsOf({ duration_ms: 1000 })).toBe(3);
    expect(secondsOf({ duration_ms: 200000 })).toBe(30);
  });
});

describe("writeSceneCodeJob", () => {
  it("returns a designed scene made from the scene's own words, with its picture and the model", async () => {
    const w = world();
    const out = await run(w);
    expect(out.attempts).toBe(1);
    expect(decodeCode(out.composition.source)).toBe("export const Scene = () => null;");
    expect(decodeCode(out.composition.js)).toContain("exports.Scene");
    expect(out.composition.model).toBe("us.moonshotai.kimi-k3.1");
    // Stored as base64: the data API's firewall refuses "../" and HTML-like tags in a request body, and every real scene has both.
    expect(out.composition.source).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
    expect(out.composition.js).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
    expect(out.composition.facts).toMatchObject({ title: "Result", headline: "Glioma, 99.08% sure", lines: ["Four CNNs and an ensemble"], picture: { key: "picture" } });
    expect(out.composition.pictures).toEqual({ picture: { asset: ASSET, aspect: 0.8009 } });
    expect(w.reads).toEqual([`recordings/${OWNER}/${ASSET}`]);
  });
  it("returns a scene whose code has a path climb and JSX in a form the firewall accepts", async () => {
    const code = `import { Screen } from "../../../src/kit";\nexport const Scene = () => <Screen>hi</Screen>;`;
    const out = await run(world(), job(), { bedrock: async () => okReply(code), sceneChecker: async () => ({ ok: true, problems: [], js: `const k = require("../../../src/kit"); exports.Scene = () => <div/>;`, stage: "done" }) });
    expect(`${out.composition.source}${out.composition.js}`).not.toMatch(/\.\.\/|<[a-zA-Z]/);
    expect(decodeCode(out.composition.source)).toBe(code);
  });
  it("shows the model only the scene's facts and the picture's size, never the asset id", async () => {
    const w = world();
    let sent = null;
    await run(w, job(), { bedrock: async (request) => ((sent = request), okReply()) });
    const brief = sent.messages[0].content[0].text;
    expect(brief).toMatch(/Glioma, 99\.08% sure/);
    expect(brief).toMatch(/picture \(aspect 0\.8009\)/);
    expect(brief).not.toContain(ASSET);
    expect(sent.modelId).toBe("us.moonshotai.kimi-k3.1");
    expect(sent.inferenceConfig.temperature).toBeUndefined();
  });
  it("hands the checker the scene's facts and length, and sends its problems back to the model", async () => {
    const w = world();
    const seen = [];
    const checker = async (input) => {
      seen.push(input);
      return seen.length === 1 ? { ok: false, problems: ['The text "Glioma" is 40 px below the bottom.'], js: null, stage: "render" } : { ok: true, problems: [], js: "js", stage: "done" };
    };
    const out = await run(w, job(), { sceneChecker: checker });
    expect(out.attempts).toBe(2);
    expect(seen[0]).toMatchObject({ frames: 240, images: { picture: { aspect: 0.8009 } }, facts: { headline: "Glioma, 99.08% sure" } });
  });
  it("leaves out a picture that is not the creator's own", async () => {
    const w = world({ recordings: [{ id: ASSET, owner_id: OTHER, kind: "image", status: "ready" }] });
    const out = await run(w);
    expect(out.composition.pictures).toBeUndefined();
    expect(out.composition.facts.picture).toBeUndefined();
    expect(w.reads).toEqual([]);
  });
  it("leaves out a picture that is not a ready image", async () => {
    const audio = world({ recordings: [{ id: ASSET, owner_id: OWNER, kind: "audio", status: "ready" }] });
    expect((await run(audio)).composition.pictures).toBeUndefined();
    const pending = world({ recordings: [{ id: ASSET, owner_id: OWNER, kind: "image", status: "pending" }] });
    expect((await run(pending)).composition.pictures).toBeUndefined();
  });
  it("only reads the creator's own draft", async () => {
    await expect(run(world(), job({}, OTHER))).rejects.toThrow(/tour wasn't found/);
  });
  it("refuses a bad request in plain words", async () => {
    await expect(run(world(), job({ tour_id: "nope" }))).rejects.toBeInstanceOf(UserError);
    await expect(run(world(), job({ scene_key: "../x" }))).rejects.toBeInstanceOf(UserError);
    await expect(run(world(), job({ scene_key: "missing" }))).rejects.toThrow(/isn't in the tour/);
  });
  it("refuses a scene with nothing to show", async () => {
    const w = world({ scenes: [builtScene({ layers: [] })] });
    await expect(run(w)).rejects.toThrow(/no text to design/);
  });
  it("refuses when the tour already has the most designed scenes", async () => {
    const designed = (key) => builtScene({ key, composition: { source: "s", js: "j", facts: {} } });
    const scenes = [builtScene(), ...Array.from({ length: 10 }, (_, i) => designed(`d${i}`))];
    await expect(run(world({ scenes }))).rejects.toThrow(/at most 10 designed scenes/);
  });
  it("fails with a retryable message when the checker never accepts, and says the scene is unchanged", async () => {
    const checker = async () => ({ ok: false, problems: ["Most of the stage is empty."], js: null, stage: "render" });
    await expect(run(world(), job(), { sceneChecker: checker })).rejects.toMatchObject({ retryable: true, message: expect.stringMatching(/4 tries.*Most of the stage is empty.*unchanged/) });
  });
  it("raises a checker that is down instead of calling it a bad scene", async () => {
    const checker = async () => {
      throw new Error("The scene checker failed (Unhandled)");
    };
    await expect(run(world(), job(), { sceneChecker: checker })).rejects.not.toBeInstanceOf(UserError);
  });
  it("is not configured without a model, a model call or a checker", async () => {
    delete process.env.SCENE_CODE_MODEL_ID;
    await expect(run(world())).rejects.toThrow(/not configured/);
    process.env.SCENE_CODE_MODEL_ID = "us.moonshotai.kimi-k3.1";
    await expect(run(world(), job(), { bedrock: null })).rejects.toThrow(/not configured/);
    await expect(run(world(), job(), { sceneChecker: null })).rejects.toThrow(/not configured/);
  });
  it("refuses any model the account's credits do not cover, before calling it", async () => {
    let called = false;
    for (const model of ["us.anthropic.claude-haiku-4-5-20251001-v1:0", "anthropic.claude-sonnet-4-6", "cohere.command-r", "openai.gpt-6-sol", "unknown.model"]) {
      process.env.SCENE_CODE_MODEL_ID = model;
      await expect(run(world(), job(), { bedrock: async () => ((called = true), okReply()) })).rejects.toThrow(/refuses model/);
    }
    expect(called).toBe(false);
  });
  it("sends a temperature to a model that takes one", async () => {
    process.env.SCENE_CODE_MODEL_ID = "us.zai.glm-5";
    let sent = null;
    await run(world(), job(), { bedrock: async (request) => ((sent = request), okReply()) });
    expect(sent.inferenceConfig.temperature).toBe(0.2);
  });
  it("does not write anything: the browser puts the result on the scene", async () => {
    const w = world();
    const before = JSON.stringify((await w.data.from("tour_drafts").select("*")).data);
    await run(w);
    expect(JSON.stringify((await w.data.from("tour_drafts").select("*")).data)).toBe(before);
  });
});
describe("writeSceneCodeJob with a change request", () => {
  const designed = (extra = {}) => builtScene({ composition: { source: encodeCode("export const Scene = () => <old/>;"), js: encodeCode("exports.Scene = 1;"), facts: { title: "Result", headline: "Glioma, 99.08% sure", picture: { key: "picture", alt: "scan" } }, pictures: { picture: { asset: ASSET, aspect: 0.8009 } }, model: "us.moonshotai.kimi-k3.1", ...extra } });
  it("starts from the designed version and its stored facts, and sends the request to the model", async () => {
    const w = world({ scenes: [designed()] });
    let sent = null;
    const out = await run(w, job({ change: "  make the bars   thicker " }), { bedrock: async (request) => ((sent = request), okReply("export const Scene = () => <new/>;")) });
    const brief = sent.messages[0].content[0].text;
    expect(brief).toMatch(/make the bars thicker/);
    expect(brief).toContain("export const Scene = () => <old/>;");
    expect(decodeCode(out.composition.source)).toBe("export const Scene = () => <new/>;");
  });
  it("keeps the facts it was made from: a change can reword the layout, not add a figure", async () => {
    const w = world({ scenes: [designed()] });
    let checked = null;
    const out = await run(w, job({ change: "make it bigger" }), { sceneChecker: async (input) => ((checked = input), { ok: true, problems: [], js: "js", stage: "done" }) });
    expect(checked.facts.headline).toBe("Glioma, 99.08% sure");
    expect(out.composition.facts).toEqual({ title: "Result", headline: "Glioma, 99.08% sure", picture: { key: "picture", alt: "scan" } });
    expect(JSON.stringify(out.composition.facts)).not.toMatch(/Four CNNs/);
  });
  it("uses the picture the designed version already has", async () => {
    const out = await run(world({ scenes: [designed()] }), job({ change: "move the picture" }));
    expect(out.composition.pictures).toEqual({ picture: { asset: ASSET, aspect: 0.8009 } });
  });
  it("refuses a change to a scene that has no designed version", async () => {
    await expect(run(world(), job({ change: "make it bigger" }))).rejects.toThrow(/no designed version to change/);
  });
  it("refuses a designed version whose code cannot be read", async () => {
    await expect(run(world({ scenes: [designed({ source: "not base64 !!" })] }), job({ change: "make it bigger" }))).rejects.toThrow(/can.t be read/);
  });
  it("refuses an empty, a wrong-typed and a too long request, in plain words", async () => {
    await expect(run(world({ scenes: [designed()] }), job({ change: "   " }))).rejects.toThrow(/Write what should change/);
    await expect(run(world({ scenes: [designed()] }), job({ change: 7 }))).rejects.toThrow(/written as text/);
    await expect(run(world({ scenes: [designed()] }), job({ change: "z".repeat(301) }))).rejects.toThrow(/Keep the change to 300/);
  });
  it("says the change failed, not the design, and that the scene is unchanged", async () => {
    const checker = async () => ({ ok: false, problems: ["Most of the stage is empty."], js: null, stage: "render" });
    await expect(run(world({ scenes: [designed()] }), job({ change: "make it bigger" }), { sceneChecker: checker })).rejects.toThrow(/The change didn.t pass.*unchanged/);
  });
  it("still designs a scene that has a designed version when no change is asked for, from its layers", async () => {
    const out = await run(world({ scenes: [designed()] }), job());
    expect(out.composition.facts.lines).toEqual(["Four CNNs and an ensemble"]);
  });
  it("a change to a scene whose tour is already full still works, since the scene is one of the designed ones", async () => {
    const others = Array.from({ length: 7 }, (_, i) => builtScene({ key: `d${i}`, composition: { source: "s", js: "j", facts: {} } }));
    const out = await run(world({ scenes: [designed(), ...others] }), job({ change: "make it bigger" }));
    expect(out.composition).toBeTruthy();
  });
});

describe("the look and the narration timing reach the writer", () => {
  const WORDS = [{ w: "The", s: 0, e: 200 }, { w: "result", s: 220, e: 700 }, { w: "is", s: 720, e: 800 }, { w: "glioma.", s: 820, e: 1500 }, { w: "Confidence", s: 3000, e: 3600 }, { w: "is", s: 3620, e: 3700 }, { w: "high.", s: 3720, e: 4200 }];
  const REC = "6c2f0d6e-0000-4000-8000-0000000000bb";
  const asked = async (draftExtra, scene, transcripts) => {
    const w = world({ scenes: [builtScene(scene)] });
    Object.assign(w.data.tables.tour_drafts[0].content, draftExtra);
    if (transcripts) w.data.tables.transcripts = transcripts;
    let sent = null;
    await run(w, job(), { bedrock: async (request) => ((sent = request), okReply()) });
    return sent.messages[0].content[0].text;
  };
  it("tells the writer the video's style", async () => {
    const brief = await asked({ style: { id: "swiss", chosen_by: "creator" } });
    expect(brief).toContain('"Swiss International"');
    expect(brief).toContain("do not set your own colours");
  });
  it("gives the narration's phrases and times, counted from what plays", async () => {
    const brief = await asked({}, { duration_ms: undefined, recording: { id: REC, duration_ms: 6000 }, trim: { start_ms: 0, end_ms: 6000 } }, [{ id: "t1", recording_id: REC, owner_id: OWNER, words: WORDS }]);
    expect(brief).toContain('0.0 s: "The result is glioma."');
    expect(brief).toContain('3.0 s: "Confidence is high."');
    expect(brief).toMatch(/only for TIMING/);
  });
  it("does not use another owner's transcript and works with none", async () => {
    const other = await asked({}, { duration_ms: undefined, recording: { id: REC, duration_ms: 6000 } }, [{ id: "t1", recording_id: REC, owner_id: OTHER, words: WORDS }]);
    expect(other).not.toContain("Narration timing");
    expect(await asked({})).not.toContain("Narration timing");
  });
  it("times a scene by what the viewer hears", () => {
    expect(secondsOf({ recording: { duration_ms: 12000 }, trim: { start_ms: 2000, end_ms: 12000 }, cuts: [{ start_ms: 4000, end_ms: 6000 }] })).toBe(8);
  });
});
describe("a scene made from a written idea (a plan, no repository)", () => {
  const PLANNED = (extra = {}) => ({ key: "scene-1", title: "From tap to doorstep", notes: "An order travels in five steps.", recording: null, diagram_id: null, highlights: [], duration_ms: 9000, layers: [], plan: { idea: "Five stops along one route with an order token travelling between them.", skills: ["snow-assembly-line-diagram"], facts: { title: "From tap to doorstep", stops: ["Customer", "App", "Restaurant"] } }, ...extra });
  const asked = async (scene) => {
    const w = world({ scenes: [scene], recordings: [] });
    let sent = null;
    const out = await run(w, job(), { bedrock: async (request) => ((sent = request), okReply()) });
    return { out, sent, brief: sent.messages[0].content[0].text, system: sent.system[0].text };
  };
  it("designs it with the cinema writer, the plan's facts and its idea, with no picture", async () => {
    const { out, brief, system } = await asked(PLANNED());
    expect(out.composition.facts).toEqual({ title: "From tap to doorstep", stops: ["Customer", "App", "Restaurant"] });
    expect(out.composition.pictures).toBeUndefined();
    expect(brief).toContain("The idea for this scene: Five stops along one route");
    expect(brief).toContain("There is no picture for this scene.");
    expect(system).toContain("CINEMA kit");
  });
  it("does not need layers or text, and a page scene still uses the page writer", async () => {
    const { system } = await asked(builtScene());
    expect(system).not.toContain("CINEMA kit");
  });
  it("keeps the cinema writer when the creator asks for a change", async () => {
    const first = await asked(PLANNED());
    const designedScene = PLANNED({ composition: first.out.composition });
    const w = world({ scenes: [designedScene], recordings: [] });
    let sent = null;
    await run(w, job({ change: "Make the token larger" }), { bedrock: async (request) => ((sent = request), okReply()) });
    expect(sent.system[0].text).toContain("CINEMA kit");
    expect(sent.messages[0].content[0].text).toContain("Make the token larger");
  });
});