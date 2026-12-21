// When the model names a file that is not there, the error shows the real files, so it does not guess again until the run is
// stopped as stuck (seen on preview 2026-12-16: Nova Pro tried raid.ts, game.ts, index.ts, app.ts, main.ts, server.ts, routes.ts).
import { describe, expect, it } from "vitest";
import { suggestPaths } from "../src/agent/tools.js";

const PATHS = ["README.md", "src/server/account.ts", "src/server/raids.ts", "src/server/raids.test.ts", "src/server/deep/one.ts", "src/client/raids.ts", "docs/guide.md"];

describe("suggestPaths", () => {
  it("lists the files that really sit in the folder the model named", () => {
    const text = suggestPaths("src/server/raid.ts", PATHS);
    expect(text).toContain("src/server/account.ts");
    expect(text).toContain("src/server/raids.ts");
  });

  it("does not list files in folders below it", () => {
    expect(suggestPaths("src/server/raid.ts", PATHS)).not.toContain("deep/one.ts");
  });

  it("points at a file with the same name in another folder", () => {
    const text = suggestPaths("lib/raids.ts", PATHS);
    expect(text).toContain("A file with that name is at: src/server/raids.ts, src/client/raids.ts.");
  });

  it("goes up to the nearest folder that has files when the named folder does not exist", () => {
    const text = suggestPaths("src/server/missing/folder/x.ts", PATHS);
    expect(text).toContain("Files in src/server:");
    expect(text).toContain("src/server/raids.ts");
  });

  it("falls back to the top folder", () => {
    expect(suggestPaths("nowhere/at/all.ts", PATHS)).toContain("Files in the top folder: README.md");
  });

  it("shortens a long folder and says how many more there are", () => {
    const many = Array.from({ length: 40 }, (_, i) => `src/f${i}.ts`);
    const text = suggestPaths("src/x.ts", many);
    expect(text).toContain("and 25 more");
    expect(text.match(/src\/f\d+\.ts/g)).toHaveLength(15);
  });

  it("copes with an empty or odd path", () => {
    expect(() => suggestPaths("", PATHS)).not.toThrow();
    expect(() => suggestPaths(undefined, PATHS)).not.toThrow();
    expect(suggestPaths("x.ts", [])).toBe("");
  });
});
