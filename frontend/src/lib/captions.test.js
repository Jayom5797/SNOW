import { describe, expect, it } from "vitest";
import { activeWordIndex, captionWindow, wordsOfSegment } from "./captions.js";

describe("wordsOfSegment", () => {
  const segment = { start_ms: 1000, end_ms: 3000, text: "Upload the file today" };
  it("splits a line into words that fill its time exactly", () => {
    const words = wordsOfSegment(segment);
    expect(words.map((w) => w.text)).toEqual(["Upload", "the", "file", "today"]);
    expect(words[0].start).toBe(1000);
    expect(words[3].end).toBe(3000);
    words.slice(1).forEach((word, i) => expect(word.start).toBe(words[i].end));
  });
  it("gives longer words more time", () => {
    const [upload, the] = wordsOfSegment(segment);
    expect(upload.end - upload.start).toBeGreaterThan(the.end - the.start);
  });
  it("handles odd text and a zero-length line", () => {
    expect(wordsOfSegment({ start_ms: 0, end_ms: 1000, text: "   " })).toEqual([]);
    expect(wordsOfSegment(null)).toEqual([]);
    const flat = wordsOfSegment({ start_ms: 500, end_ms: 500, text: "hi there" });
    expect(flat.every((w) => w.start === 500 && w.end === 500)).toBe(true);
  });
  it("uses the corrected text, whatever it is", () => {
    expect(wordsOfSegment({ ...segment, text: "Send  a   file" }).map((w) => w.text)).toEqual(["Send", "a", "file"]);
  });
});

describe("activeWordIndex", () => {
  const words = wordsOfSegment({ start_ms: 0, end_ms: 4000, text: "aaaa bbbb cccc dddd" });
  it("is -1 before the first word and follows the time", () => {
    expect(activeWordIndex(words, -1)).toBe(-1);
    expect(activeWordIndex(words, 0)).toBe(0);
    expect(activeWordIndex(words, 1500)).toBe(1);
    expect(activeWordIndex(words, 9999)).toBe(3);
  });
});

describe("captionWindow", () => {
  const words = (text) => text.split(" ").map((t) => ({ text: t }));
  const LONG = words("The system includes a Presentation Layer, an API Gateway, a Model Cache, and two modules. Uncertainty comes next, then evidence, then the report");
  it("shows one short phrase of a long line, cut at a comma or a full stop", () => {
    const first = captionWindow(LONG, 0);
    expect(first.offset).toBe(0);
    expect(first.words.map((w) => w.text).join(" ")).toBe("The system includes a Presentation Layer,");
    const second = captionWindow(LONG, 7);
    expect(second.words[0].text).toBe("an");
    expect(second.offset).toBe(first.words.length);
  });
  it("never shows more than the longest allowed phrase", () => {
    const run = words("one two three four five six seven eight nine ten eleven twelve thirteen");
    for (let i = 0; i < run.length; i += 1) expect(captionWindow(run, i, 9).words.length).toBeLessThanOrEqual(9);
  });
  it("covers every word exactly once across the phrases", () => {
    const seen = new Set();
    for (let i = 0; i < LONG.length; i += 1) {
      const { words: shown, offset } = captionWindow(LONG, i);
      expect(offset + shown.length).toBeGreaterThan(i);
      expect(offset).toBeLessThanOrEqual(i);
      shown.forEach((_, k) => seen.add(offset + k));
    }
    expect(seen.size).toBe(LONG.length);
  });
  it("shows the first phrase before the first word and keeps a short line whole", () => {
    expect(captionWindow(LONG, -1).offset).toBe(0);
    expect(captionWindow(words("Short line here"), 1)).toEqual({ words: words("Short line here"), offset: 0 });
    expect(captionWindow([], 0)).toEqual({ words: [], offset: 0 });
  });
});