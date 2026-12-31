import { describe, expect, it } from "vitest";
import { musicWav, TRACKS } from "../src/story-music.mjs";

describe("musicWav", () => {
  it("makes a readable WAV for each look, with sound that stays in range and starts quietly", () => {
    for (const [vibe, track] of Object.entries(TRACKS)) {
      const wav = musicWav(vibe);
      expect(wav.toString("ascii", 0, 4)).toBe("RIFF");
      expect(wav.readUInt32LE(40)).toBe(wav.length - 44);
      expect((wav.length - 44) / 2 / 22050).toBeCloseTo(track.bar * track.chords.length, 1);
      expect(Math.abs(wav.readInt16LE(44))).toBeLessThan(200);
      let peak = 0;
      for (let at = 44; at < wav.length; at += 2002) peak = Math.max(peak, Math.abs(wav.readInt16LE(at)));
      expect(peak).toBeGreaterThan(3000);
    }
  });
  it("falls back to the notebook track", () => {
    expect(musicWav("nope").equals(musicWav("notebook"))).toBe(true);
  });
});