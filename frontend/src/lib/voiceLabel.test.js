import { describe, expect, it } from "vitest";
import { aiVoiceLabel } from "./voiceLabel.js";
describe("the made-voice label", () => {
  it("is nothing when every voice is the creator's own", () => {
    expect(aiVoiceLabel([{ voice: null }, {}, { voice: undefined }])).toBeNull();
    expect(aiVoiceLabel([])).toBeNull();
    expect(aiVoiceLabel(undefined)).toBeNull();
  });
  it("names each made voice once", () => {
    expect(aiVoiceLabel([{ voice: { source: "ai", name: "Joanna" } }, { voice: { source: "ai", name: "Joanna" } }, { voice: { source: "ai", name: "Matthew" } }])).toBe("The voice in this video is made by AI (Joanna, Matthew).");
  });
  it("still says so when a made voice has no name", () => {
    expect(aiVoiceLabel([{ voice: { source: "ai" } }])).toBe("The voice in this video is made by AI.");
  });
  it("says so when only some scenes have a made voice", () => {
    expect(aiVoiceLabel([{ voice: null }, { voice: { source: "ai", name: "Ruth" } }])).toBe("The voice in this video is made by AI (Ruth).");
  });
});
