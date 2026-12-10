import { describe, expect, it } from "vitest";
import { activeWordIndex, wordsOfSegment } from "./captions.js";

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
