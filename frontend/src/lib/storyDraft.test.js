import { describe, expect, it } from "vitest";
import { changeAnswer, editLine, emptyStory, linesToSay, loadStory, nextAsk, reply, saveStory, skip } from "./storyDraft.js";

const long = "My sister forgets which plants to water each week.";

describe("the story chat", () => {
  it("asks one question at a time and one follow-up for a thin answer", () => {
    let story = emptyStory();
    expect(nextAsk(story).question.id).toBe("who");
    story = reply(story, nextAsk(story), "A friend");
    expect(nextAsk(story)).toMatchObject({ question: { id: "who" }, followUp: expect.stringContaining("little more") });
    story = reply(story, nextAsk(story), "who forgets her plants every week.");
    expect(story.answers.who).toBe("A friend who forgets her plants every week.");
    expect(nextAsk(story).question.id).toBe("why");
  });
  it("skips only optional questions, and asks again after an answer is cleared", () => {
    let story = emptyStory();
    expect(skip(story, nextAsk(story))).toEqual(story);
    story = reply(story, nextAsk(story), long);
    story = changeAnswer(story, "who", "");
    expect(nextAsk(story).question.id).toBe("who");
  });
  it("drops the code check from a line the person rewrote, and uses everyday words when asked", () => {
    const lines = editLine([{ part: "claim", text: "x", source: { kind: "code", path: "a.py" } }], 0, "The queue is safe.");
    expect(lines[0].source).toEqual({ kind: "creator" });
    expect(linesToSay({ lines, plain: true })[0].text).toBe("The waiting line for jobs is safe.");
  });
  it("survives a reload and bad storage", () => {
    const store = new Map();
    const storage = { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) };
    saveStory({ ...emptyStory(), plain: true }, storage);
    expect(loadStory(storage).plain).toBe(true);
    expect(loadStory({ getItem: () => "{" }).plain).toBe(false);
  });
});