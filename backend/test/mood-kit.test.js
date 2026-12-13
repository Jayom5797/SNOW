import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { COUNT_NAME, PART_SIZE, packFolder, splitText, textFromEnv, unpackText, variablesFor } from "../../scripts/mood-kit-lib.mjs";

const dirs = [];
const temp = () => {
  const dir = mkdtempSync(join(tmpdir(), "mood-"));
  dirs.push(dir);
  return dir;
};
afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));
const sample = () => {
  const dir = temp();
  mkdirSync(join(dir, "src"));
  writeFileSync(join(dir, "model.json"), JSON.stringify({ trees: Array.from({ length: 3000 }, (_, i) => [i, i * 2.5]) }));
  writeFileSync(join(dir, "src", "index.ts"), "export const x = 1;\n");
  writeFileSync(join(dir, "LICENSE.md"), "licence text");
  return dir;
};

describe("the mood kit packer", () => {
  it("packs a folder and unpacks it to the same files", () => {
    const source = sample();
    const target = temp();
    const written = unpackText(packFolder(source), target);
    expect(written.sort()).toEqual(["LICENSE.md", "model.json", "src/index.ts"]);
    expect(readFileSync(join(target, "model.json"), "utf8")).toBe(readFileSync(join(source, "model.json"), "utf8"));
    expect(readFileSync(join(target, "src/index.ts"), "utf8")).toBe("export const x = 1;\n");
  });
  it("makes variables that fit under the 4,096 character cap and come back in order", () => {
    const vars = variablesFor(sample());
    expect(vars[0][0]).toBe(COUNT_NAME);
    expect(Number(vars[0][1])).toBe(vars.length - 1);
    expect(vars.slice(1).every(([name, value]) => /^MOOD_KIT_PART_\d{3}$/.test(name) && value.length <= PART_SIZE && value.length <= 4096)).toBe(true);
    const env = Object.fromEntries(vars);
    const target = temp();
    unpackText(textFromEnv(env), target);
    expect(readFileSync(join(target, "LICENSE.md"), "utf8")).toBe("licence text");
  });
  it("gives nothing when a part is missing or the count is not there", () => {
    const env = Object.fromEntries(variablesFor(sample()));
    expect(textFromEnv({})).toBeNull();
    expect(textFromEnv({ [COUNT_NAME]: "abc" })).toBeNull();
    delete env.MOOD_KIT_PART_002;
    expect(textFromEnv(env)).toBeNull();
  });
  it("refuses a packed file whose name leaves the folder", () => {
    const evil = gzipSync(Buffer.from(JSON.stringify({ "../escape.txt": Buffer.from("x").toString("base64") }))).toString("base64");
    expect(() => unpackText(evil, temp())).toThrow(/outside its folder/);
  });
  it("splits text without losing a character", () => {
    const text = "a".repeat(9001);
    expect(splitText(text).join("")).toBe(text);
    expect(splitText(text).length).toBe(3);
  });
});