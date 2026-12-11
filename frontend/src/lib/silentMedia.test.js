import { describe, expect, it } from "vitest";
import SilentMedia from "./silentMedia.js";

// A clock the test moves by hand, with the timer callback kept so the test can fire it.
function setup(durationMs) {
  let now = 1000;
  let callback = null;
  const media = new SilentMedia(durationMs, { now: () => now, setTimer: (fn) => ((callback = fn), 1), clearTimer: () => (callback = null) });
  const advance = (ms) => {
    now += ms;
    callback?.();
  };
  const seen = [];
  for (const name of ["play", "pause", "ended", "seeked", "timeupdate"]) media.addEventListener(name, () => seen.push(name));
  return { media, advance, seen, running: () => callback !== null };
}

describe("SilentMedia", () => {
  it("starts paused at zero with the length given", () => {
    const { media } = setup(4000);
    expect(media).toMatchObject({ paused: true, ended: false, duration: 4, currentTime: 0 });
  });
  it("moves forward while playing", () => {
    const { media, advance, seen } = setup(4000);
    media.play();
    advance(1500);
    expect(media.currentTime).toBeCloseTo(1.5, 5);
    expect(media.paused).toBe(false);
    expect(seen).toContain("play");
  });
  it("follows the playback rate", () => {
    const { media, advance } = setup(10000);
    media.playbackRate = 2;
    media.play();
    advance(1000);
    expect(media.currentTime).toBeCloseTo(2, 5);
  });
  it("stops at the end, then sends pause and ended", () => {
    const { media, advance, seen, running } = setup(2000);
    media.play();
    advance(2500);
    expect(media).toMatchObject({ currentTime: 2, paused: true, ended: true });
    expect(running()).toBe(false);
    expect(seen.slice(-2)).toEqual(["pause", "ended"]);
  });
  it("plays again from the start after it ended", () => {
    const { media, advance } = setup(2000);
    media.play();
    advance(3000);
    media.play();
    expect(media).toMatchObject({ currentTime: 0, ended: false, paused: false });
    advance(500);
    expect(media.currentTime).toBeCloseTo(0.5, 5);
  });
  it("pauses where it is", () => {
    const { media, advance, running } = setup(5000);
    media.play();
    advance(1000);
    media.pause();
    advance(1000);
    expect(media.currentTime).toBeCloseTo(1, 5);
    expect(running()).toBe(false);
  });
  it("seeks inside its length and never past it", () => {
    const { media, seen } = setup(3000);
    media.currentTime = 99;
    expect(media.currentTime).toBe(3);
    media.currentTime = -4;
    expect(media.currentTime).toBe(0);
    expect(seen).toContain("seeked");
  });
  it("does not start a second timer when play is called twice", () => {
    let timers = 0;
    const media = new SilentMedia(3000, { now: () => 0, setTimer: () => ++timers, clearTimer: () => {} });
    media.play();
    media.play();
    expect(timers).toBe(1);
  });
});
