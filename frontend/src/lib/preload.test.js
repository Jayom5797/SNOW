import { describe, expect, it } from "vitest";
import { upcomingMedia } from "./preload.js";

const scene = (key, media) => ({ key, media });
const ready = (url, kind = "audio") => ({ status: "ready", url, kind });

describe("upcomingMedia", () => {
  const scenes = [scene("a", ready("blob:a")), scene("b", ready("blob:b")), scene("c", ready("blob:c", "video")), scene("d", ready("blob:d"))];
  it("is the next two scenes after the one playing", () => {
    expect(upcomingMedia(scenes, 0).map((item) => item.key)).toEqual(["b", "c"]);
    expect(upcomingMedia(scenes, 1).map((item) => item.key)).toEqual(["c", "d"]);
  });
  it("says whether each is sound or picture", () => {
    expect(upcomingMedia(scenes, 0)[1]).toEqual({ key: "c", url: "blob:c", kind: "video" });
  });
  it("is empty at the last scene", () => {
    expect(upcomingMedia(scenes, 3)).toEqual([]);
  });
  it("skips scenes with nothing ready, silent cards and unknown kinds, and looks further on", () => {
    const mixed = [scene("a", ready("blob:a")), scene("b", { status: "loading" }), scene("c", { status: "none" }), scene("d", ready("blob:d", "silent")), scene("e", ready("blob:e")), scene("f", ready("blob:f"))];
    expect(upcomingMedia(mixed, 0).map((item) => item.key)).toEqual(["e", "f"]);
  });
  it("does not repeat a recording that two scenes share", () => {
    const split = [scene("a", ready("blob:x")), scene("b", ready("blob:x")), scene("c", ready("blob:y")), scene("d", ready("blob:y"))];
    expect(upcomingMedia(split, 0).map((item) => item.key)).toEqual(["c"]);
  });
  it("copes with scenes that have no media field", () => {
    expect(upcomingMedia([{ key: "a" }, { key: "b" }], 0)).toEqual([]);
  });
});