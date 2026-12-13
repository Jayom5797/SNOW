import { describe, expect, it } from "vitest";
import { MAX_SCRIPT_CHARS, VOICE_IDS, isVoice } from "../src/lib/voices.js";
import { AI_VOICES, MAX_SCRIPT_CHARS as SHARED_MAX } from "../../shared/voices.js";
describe("the voice list", () => {
  it("is the same in the API and in the shared folder", () => {
    expect(VOICE_IDS).toEqual(AI_VOICES.map((voice) => voice.id));
    expect(MAX_SCRIPT_CHARS).toBe(SHARED_MAX);
  });
  it("accepts only exact ids", () => {
    expect(isVoice("Joanna")).toBe(true);
    expect(isVoice("joanna")).toBe(false);
    expect(isVoice(undefined)).toBe(false);
    expect(isVoice("Joanna; DROP TABLE")).toBe(false);
  });
});