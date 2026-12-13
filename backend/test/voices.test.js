import { describe, expect, it } from "vitest";
import { VOICE_IDS, isVoice } from "../src/lib/voices.js";
import { AI_VOICES } from "../../shared/voices.js";
describe("the voice list", () => {
  it("is the same in the API and in the shared folder", () => {
    expect(VOICE_IDS).toEqual(AI_VOICES.map((voice) => voice.id));
  });
  it("accepts only exact ids", () => {
    expect(isVoice("Joanna")).toBe(true);
    expect(isVoice("joanna")).toBe(false);
    expect(isVoice(undefined)).toBe(false);
    expect(isVoice("Joanna; DROP TABLE")).toBe(false);
  });
});