// A made voice: the script of one scene becomes an MP3, a recording row and a transcript that lines up with it.
import { describe, expect, it } from "vitest";
import { mp3DurationMs, silentMp3 } from "../src/mp3.js";
import { createSpeaker, parseMarks } from "../src/speech.js";
import { synthesizeScene, transcriptFromMarks } from "../src/synthesize-scene.js";
import { UserError } from "../src/limits.js";
import { isVoice, MAX_SCRIPT_CHARS } from "../../shared/voices.js";
import { createFakeData } from "./helpers/fake-data.js";

const OWNER = "owner-1";
const TOUR = "0a1b2c3d-0000-4000-8000-000000000010";
const SCRIPT = "The upload returns at once. The cleaning runs in the background, and the report appears when it is ready.";
const world = (notes = SCRIPT) => {
  const data = createFakeData({ tour_drafts: [{ id: "d1", tour_id: TOUR, owner_id: OWNER, content: { schema: 2, scenes: [{ key: "scene-1", title: "Upload", notes }, { key: "scene-2", title: "Other", notes: "" }] } }], recordings: [], transcripts: [] });
  const stored = [];
  const storage = { put: async (key, body, type) => stored.push({ key, size: body.length, type }) };
  return { data, stored, storage, report: async () => {}, speaker: createSpeaker({ enabled: false }) };
};
const job = (input = {}) => ({ id: "job-1", owner_id: OWNER, input: { tour_id: TOUR, scene_key: "scene-1", voice: "Joanna", ...input } });
const go = (w, j) => synthesizeScene({ client: w.data, storage: w.storage, job: j, report: w.report, speaker: w.speaker });

describe("mp3DurationMs", () => {
  it("reads the length of the silent stand-in from its frames", () => {
    expect(mp3DurationMs(silentMp3(5000))).toBe(Math.ceil(5000 / 24) * 24);
    expect(mp3DurationMs(silentMp3(100))).toBe(120);
  });
  it("skips a leading ID3 tag, and says nothing for bytes that are not audio", () => {
    const tag = Buffer.concat([Buffer.from("ID3"), Buffer.from([4, 0, 0, 0, 0, 0, 5]), Buffer.alloc(5)]);
    expect(mp3DurationMs(Buffer.concat([tag, silentMp3(240)]))).toBe(240);
    expect(mp3DurationMs(Buffer.from("this is not audio at all"))).toBeNull();
  });
});

describe("parseMarks and transcriptFromMarks", () => {
  it("reads one JSON object per line and ignores anything else", () => {
    const text = ['{"time":0,"type":"sentence","start":0,"end":10,"value":"Hello there."}', '{"time":0,"type":"word","start":0,"end":5,"value":"Hello"}', "garbage", '{"time":400,"type":"viseme","value":"p"}', ""].join("\n");
    expect(parseMarks(text).map((mark) => mark.type)).toEqual(["sentence", "word"]);
  });
  it("gives every word an end before the next one starts, and sentences their own span", () => {
    const marks = [
      { time: 0, type: "sentence", value: "Hello there." },
      { time: 0, type: "word", value: "Hello" },
      { time: 500, type: "word", value: "there" },
      { time: 1200, type: "sentence", value: "Bye." },
      { time: 1200, type: "word", value: "Bye" },
    ];
    const out = transcriptFromMarks(marks, 1800);
    expect(out.words).toEqual([{ w: "Hello", s: 0, e: 460 }, { w: "there", s: 500, e: 1160 }, { w: "Bye", s: 1200, e: 1760 }]);
    expect(out.segments).toEqual([{ start_ms: 0, end_ms: 1200, text: "Hello there." }, { start_ms: 1200, end_ms: 1800, text: "Bye." }]);
  });
});

describe("synthesizeScene", () => {
  it("stores the audio, a ready recording and a transcript, all for the job's owner", async () => {
    const w = world();
    const result = await go(w, job());
    expect(result).toMatchObject({ voice: "Joanna" });
    expect(w.stored).toHaveLength(1);
    expect(w.stored[0].key).toBe(`recordings/${OWNER}/${result.recording_id}`);
    expect(w.stored[0].type).toBe("audio/mpeg");
    const recording = (await w.data.from("recordings").select("*").eq("id", result.recording_id).single()).data;
    expect(recording).toMatchObject({ owner_id: OWNER, tour_id: TOUR, scene_key: "scene-1", kind: "audio", mime: "audio/mpeg", status: "ready", size_bytes: w.stored[0].size });
    expect(recording.duration_ms).toBeGreaterThan(2000);
    const transcript = (await w.data.from("transcripts").select("*").eq("recording_id", result.recording_id).single()).data;
    expect(transcript).toMatchObject({ owner_id: OWNER, engine: "local-test" });
    expect(transcript.words.length).toBe(SCRIPT.split(" ").length);
    expect(transcript.segments.length).toBe(2);
  });
  it("reads the script the page sent with the job, and the scene's notes when none was sent", async () => {
    const sent = world("An older saved script.");
    const result = await go(sent, job({ script: "Just typed, not saved yet." }));
    const transcript = (await sent.data.from("transcripts").select("*").eq("recording_id", result.recording_id).single()).data;
    expect(transcript.words.map((word) => word.w).join(" ")).toBe("Just typed, not saved yet.".replace(/[.,]/g, ""));
    const saved = world();
    const again = await go(saved, job());
    expect((await saved.data.from("transcripts").select("*").eq("recording_id", again.recording_id).single()).data.words.length).toBe(SCRIPT.split(" ").length);
  });
  it("still needs a real scene of the owner's tour, whatever script is sent", async () => {
    await expect(go(world(), job({ scene_key: "scene-9", script: "Hello there." }))).rejects.toThrow(/isn't in the tour/);
    await expect(go(world(), { ...job({ script: "Hello there." }), owner_id: "someone-else" })).rejects.toThrow(/wasn't found/);
  });
  it("refuses a voice that is not in the list, a bad scene, another owner's tour and an empty or too long script", async () => {
    await expect(go(world(), job({ voice: "Evil" }))).rejects.toThrow(UserError);
    await expect(go(world(), job({ scene_key: "../x" }))).rejects.toThrow(UserError);
    await expect(go(world(), job({ scene_key: "nope" }))).rejects.toThrow(/isn't in the tour/);
    await expect(go(world(), { ...job(), owner_id: "someone-else" })).rejects.toThrow(/wasn't found/);
    await expect(go(world(), job({ scene_key: "scene-2" }))).rejects.toThrow(/no script/);
    await expect(go(world(), job({ script: "   " }))).rejects.toThrow(/no script/);
    await expect(go(world("word ".repeat(700)), job())).rejects.toThrow(new RegExp(`at most ${MAX_SCRIPT_CHARS}`));
  });
  it("stores nothing when it refuses", async () => {
    const w = world();
    await expect(go(w, job({ voice: "Evil" }))).rejects.toThrow();
    expect(w.stored).toHaveLength(0);
  });
  it("only offers voices from the list", () => {
    expect(isVoice("Joanna")).toBe(true);
    expect(isVoice("joanna")).toBe(false);
    expect(isVoice("")).toBe(false);
  });
});
