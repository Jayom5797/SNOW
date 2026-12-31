import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { addStoryMusic } from "../src/story-mix.mjs";

// The two reads the module makes: the tour by slug and owner, then the published version.
const client = (vibe) => ({
  from: (table) => {
    const data = table === "tours" ? { id: "t1" } : { content: { tour: vibe ? { story: { vibe } } : {} } };
    const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data }) };
    return chain;
  },
});
const setup = () => {
  const work = mkdtempSync(join(tmpdir(), "mix-"));
  const video = join(work, "video.mp4");
  writeFileSync(video, "picture");
  return { work, video, ownerId: "u", slug: "abc", version: 1, durationMs: 4000 };
};

describe("addStoryMusic", () => {
  it("leaves a video without a story alone", async () => {
    let ran = 0;
    expect(await addStoryMusic({ client: client(null), ...setup(), exec: async () => (ran += 1) })).toBe(false);
    expect(ran).toBe(0);
  });
  it("mixes the look's music and replaces the file, without re-encoding the picture", async () => {
    const o = setup();
    let args;
    const exec = async (_ffmpeg, given) => {
      args = given;
      writeFileSync(given.at(-1), "mixed");
    };
    expect(await addStoryMusic({ client: client("notebook"), ...o, exec })).toBe(true);
    expect(readFileSync(o.video, "utf8")).toBe("mixed");
    expect(args.join(" ")).toContain("-c:v copy");
    expect(args.join(" ")).toContain("sidechaincompress");
  });
  it("plays the music alone when the video has no sound, and keeps the video if mixing fails", async () => {
    const o = setup();
    let calls = 0;
    const second = async (_ffmpeg, given) => {
      calls += 1;
      if (calls === 1) throw new Error("no audio stream");
      writeFileSync(given.at(-1), "mixed");
    };
    expect(await addStoryMusic({ client: client("launch"), ...o, exec: second })).toBe(true);
    const kept = setup();
    expect(await addStoryMusic({ client: client("launch"), ...kept, exec: async () => Promise.reject(new Error("broken")) })).toBe(false);
    expect(readFileSync(kept.video, "utf8")).toBe("picture");
  });
});