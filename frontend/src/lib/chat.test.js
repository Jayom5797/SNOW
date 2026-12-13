import { describe, expect, it } from "vitest";
import { validateTour } from "../../../shared/tour-schema.js";
import { MAX_MESSAGES, QUESTION_MAX, addAsScene, cleanQuestion, clearMessages, loadMessages, saveMessages, putOnScene } from "./chat.js";

const memory = () => {
  const map = new Map();
  return { getItem: (key) => map.get(key) ?? null, setItem: (key, value) => map.set(key, value), removeItem: (key) => map.delete(key), map };
};
const DIAGRAM = "5b1f0d6e-0000-4000-8000-0000000000aa";
const tour = (notes = "") => ({ schema: 2, scenes: [{ key: "scene-1", title: "Upload", notes, recording: null, diagram_id: null, highlights: [], confirmed_revision: 3 }, { key: "scene-2", title: "Other", notes: "", recording: null, diagram_id: null, highlights: [] }] });

describe("what the chat remembers", () => {
  it("keeps the conversation of one tour on this device, newest last, limited", () => {
    const storage = memory();
    const messages = Array.from({ length: MAX_MESSAGES + 5 }, (_, i) => ({ id: `m${i}`, role: i % 2 ? "bot" : "user", text: `t${i}` }));
    saveMessages(storage, "tour-a", messages);
    const back = loadMessages(storage, "tour-a");
    expect(back).toHaveLength(MAX_MESSAGES);
    expect(back.at(-1).id).toBe(`m${MAX_MESSAGES + 4}`);
    expect(loadMessages(storage, "tour-b")).toEqual([]);
  });
  it("forgets on request, and survives damaged storage", () => {
    const storage = memory();
    saveMessages(storage, "t", [{ id: "a", role: "user", text: "hi" }]);
    clearMessages(storage, "t");
    expect(loadMessages(storage, "t")).toEqual([]);
    storage.setItem("codetrail.chat.t", "{not json");
    expect(loadMessages(storage, "t")).toEqual([]);
    storage.setItem("codetrail.chat.t", JSON.stringify([{ id: "a", role: "admin" }, null, { id: "b", role: "bot" }]));
    expect(loadMessages(storage, "t").map((item) => item.id)).toEqual(["b"]);
  });
});

describe("cleanQuestion", () => {
  it("tidies spaces and refuses empty or over-long questions", () => {
    expect(cleanQuestion("  How   does\n an upload work? ")).toBe("How does an upload work?");
    expect(cleanQuestion("   ")).toBeNull();
    expect(cleanQuestion(undefined)).toBeNull();
    expect(cleanQuestion("a".repeat(QUESTION_MAX + 1))).toBeNull();
    expect(cleanQuestion("a".repeat(QUESTION_MAX))).not.toBeNull();
  });
});

describe("putting the answer on a scene", () => {
  it("gives the scene the diagram, asks for it to be confirmed again, and takes the script when there are no notes", () => {
    const out = putOnScene(tour(), "scene-1", { diagramId: DIAGRAM, script: "The upload hands rows to the cleaner." });
    const scene = out.content.scenes[0];
    expect(scene).toMatchObject({ diagram_id: DIAGRAM, confirmed_revision: null, notes: "The upload hands rows to the cleaner." });
    expect(out.notesKept).toBe(false);
    expect(out.content.scenes[1]).toEqual(tour().scenes[1]);
    expect(validateTour(out.content).ok).toBe(true);
  });
  it("keeps notes the creator wrote unless asked to replace them", () => {
    const kept = putOnScene(tour("My own words."), "scene-1", { diagramId: DIAGRAM, script: "Helper words." });
    expect(kept.content.scenes[0].notes).toBe("My own words.");
    expect(kept.notesKept).toBe(true);
    const replaced = putOnScene(tour("My own words."), "scene-1", { diagramId: DIAGRAM, script: "Helper words." }, { replaceNotes: true });
    expect(replaced.content.scenes[0].notes).toBe("Helper words.");
  });
  it("works with no script, and says when the scene is gone", () => {
    expect(putOnScene(tour("Mine."), "scene-1", { diagramId: DIAGRAM }).content.scenes[0].notes).toBe("Mine.");
    expect(putOnScene(tour(), "scene-9", { diagramId: DIAGRAM }).ok).toBe(false);
  });
});

describe("adding the answer as a new scene", () => {
  it("appends a scene with the diagram and the script, under a free key", () => {
    const out = addAsScene(tour(), { diagramId: DIAGRAM, title: "How uploads are cleaned", script: "Say this." });
    expect(out.ok).toBe(true);
    expect(out.key).toBe("scene-3");
    expect(out.content.scenes.at(-1)).toMatchObject({ title: "How uploads are cleaned", notes: "Say this.", diagram_id: DIAGRAM, recording: null });
    expect(validateTour(out.content).ok).toBe(true);
  });
  it("stops at the scene limit", () => {
    const full = { schema: 2, scenes: Array.from({ length: 30 }, (_, i) => ({ key: `scene-${i + 1}`, title: "S", notes: "", recording: null, diagram_id: null, highlights: [] })) };
    expect(addAsScene(full, { diagramId: DIAGRAM, title: "x" }).ok).toBe(false);
  });
});