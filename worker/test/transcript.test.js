import { describe, expect, it } from "vitest";
import { buildTranscript } from "../src/transcript.js";

const word = (Content, StartTime, EndTime) => ({ Content, StartTime, EndTime });
const mark = (Content) => ({ Content });

describe("buildTranscript", () => {
  it("keeps every word with its time in milliseconds, and attaches punctuation to the word before it", () => {
    const { words, text } = buildTranscript([word("Hello", 0.5, 0.9), mark(","), word("world", 1, 1.4), mark(".")]);
    expect(words).toEqual([
      { w: "Hello,", s: 500, e: 900 },
      { w: "world.", s: 1000, e: 1400 },
    ]);
    expect(text).toBe("Hello, world.");
  });

  it("closes a segment at the end of a sentence", () => {
    const { segments } = buildTranscript([word("One", 0, 0.3), mark("."), word("Two", 0.4, 0.7), word("three", 0.8, 1), mark("?"), word("Four", 1.1, 1.4)]);
    expect(segments).toEqual([
      { start_ms: 0, end_ms: 300, text: "One." },
      { start_ms: 400, end_ms: 1000, text: "Two three?" },
      { start_ms: 1100, end_ms: 1400, text: "Four" },
    ]);
  });

  it("starts a new segment after a long pause, and after about 28 words", () => {
    const pause = buildTranscript([word("Before", 0, 0.5), word("after", 5, 5.4)]);
    expect(pause.segments.map((segment) => segment.text)).toEqual(["Before", "after"]);
    const long = buildTranscript(Array.from({ length: 60 }, (_, i) => word(`w${i}`, i * 0.3, i * 0.3 + 0.2)));
    expect(long.segments.length).toBe(3);
    expect(long.segments[0].text.split(" ").length).toBe(28);
  });

  it("ignores empty content and leading punctuation, and never lets an end come before its start", () => {
    const { words } = buildTranscript([mark("."), word("  ", 0, 1), word("Hi", 2, 1.5)]);
    expect(words).toEqual([{ w: "Hi", s: 2000, e: 2000 }]);
  });

  it("answers empty for no items", () => {
    for (const input of [[], null, undefined]) expect(buildTranscript(input)).toEqual({ words: [], segments: [], text: "" });
  });
});
