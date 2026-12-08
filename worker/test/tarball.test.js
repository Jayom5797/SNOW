import { Readable } from "node:stream";
import { gzipSync } from "node:zlib";
import tar from "tar-stream";
import { describe, expect, it } from "vitest";
import { LIMITS, UserError } from "../src/limits.js";
import { readRepositoryFiles, safePath, skipReasonForPath } from "../src/tarball.js";

// Builds a tar.gz in memory. Each entry: {name, body?, type?, linkname?}.
async function archive(entries) {
  const pack = tar.pack();
  const chunks = [];
  pack.on("data", (chunk) => chunks.push(chunk));
  const finished = new Promise((resolve) => pack.on("end", resolve));
  for (const entry of entries) {
    const body = entry.body ?? "";
    pack.entry({ name: entry.name, type: entry.type ?? "file", linkname: entry.linkname, size: entry.type && entry.type !== "file" ? 0 : Buffer.byteLength(body) }, entry.type && entry.type !== "file" ? undefined : body);
  }
  pack.finalize();
  await finished;
  return Readable.from([gzipSync(Buffer.concat(chunks))]);
}

const top = "owner-repo-abc/";

describe("readRepositoryFiles", () => {
  it("keeps text files and drops the top-level folder from paths", async () => {
    const result = await readRepositoryFiles(await archive([
      { name: top, type: "directory" },
      { name: `${top}README.md`, body: "# Hi\n" },
      { name: `${top}app/main.py`, body: "print(1)\nprint(2)\n" },
    ]));
    expect(result.files.map((f) => f.path)).toEqual(["README.md", "app/main.py"]);
    expect(result.files[1].lineCount).toBe(2);
  });

  it("skips vendored folders, lock files, minified files, binaries and over-size files, and says why", async () => {
    const big = "x".repeat(LIMITS.maxFileBytes + 1);
    const result = await readRepositoryFiles(await archive([
      { name: `${top}node_modules/lib/index.js`, body: "x" },
      { name: `${top}package-lock.json`, body: "{}" },
      { name: `${top}site.min.js`, body: "x" },
      { name: `${top}logo.png`, body: Buffer.from([0x89, 0x50, 0x00, 0x47]).toString("latin1") },
      { name: `${top}huge.txt`, body: big },
      { name: `${top}keep.py`, body: "ok\n" },
    ]));
    expect(result.files.map((f) => f.path)).toEqual(["keep.py"]);
    const reasons = Object.fromEntries(result.skipped.map((s) => [s.path, s.reason]));
    expect(reasons["node_modules/lib/index.js"]).toMatch(/vendored/);
    expect(reasons["package-lock.json"]).toMatch(/lock/);
    expect(reasons["site.min.js"]).toMatch(/minified/);
    expect(reasons["logo.png"]).toMatch(/binary/);
    expect(reasons["huge.txt"]).toMatch(/file limit/);
  });

  it("never follows links and never keeps unsafe paths", async () => {
    const result = await readRepositoryFiles(await archive([
      { name: `${top}link`, type: "symlink", linkname: "/etc/passwd" },
      { name: `${top}../escape.txt`, body: "x" },
      { name: `${top}a/../../escape2.txt`, body: "x" },
      { name: `${top}back\\slash.txt`, body: "x" },
      { name: `${top}ok.txt`, body: "fine\n" },
    ]));
    expect(result.files.map((f) => f.path)).toEqual(["ok.txt"]);
    expect(result.skippedCounts["link (not followed)"]).toBe(1);
    expect(result.skippedCounts["unsafe or too long path"]).toBe(3);
  });

  it("rejects a repository with more files than the limit, naming the limit", async () => {
    const limits = { ...LIMITS, maxFiles: 3 };
    const entries = Array.from({ length: 4 }, (_, i) => ({ name: `${top}f${i}.txt`, body: "x\n" }));
    await expect(readRepositoryFiles(await archive(entries), limits)).rejects.toThrow(/more than 3 text files/);
  });

  it("rejects a repository over the total size limit", async () => {
    const limits = { ...LIMITS, maxTotalBytes: 1000 };
    const entries = [{ name: `${top}a.txt`, body: "a".repeat(600) }, { name: `${top}b.txt`, body: "b".repeat(600) }];
    await expect(readRepositoryFiles(await archive(entries), limits)).rejects.toBeInstanceOf(UserError);
  });

  it("stops scanning an archive that is too large to be real", async () => {
    const limits = { ...LIMITS, maxScannedBytes: 2000, maxFileBytes: 100 };
    const entries = Array.from({ length: 5 }, (_, i) => ({ name: `${top}x${i}.txt`, body: "z".repeat(900) }));
    await expect(readRepositoryFiles(await archive(entries), limits)).rejects.toThrow(/too large to scan/);
  });
});

describe("path helpers", () => {
  it("normalizes safe paths and refuses the rest", () => {
    expect(safePath("a//b/c.py")).toBe("a/b/c.py");
    expect(safePath("../x")).toBeNull();
    expect(safePath("a/./b")).toBeNull();
    expect(safePath("/etc/passwd")).toBeNull();
    expect(safePath("a\\b")).toBeNull();
    expect(safePath("a".repeat(1025))).toBeNull();
  });

  it("flags vendored folders at any depth", () => {
    expect(skipReasonForPath("web/node_modules/x.js")).toMatch(/vendored/);
    expect(skipReasonForPath("src/app.py")).toBeNull();
  });
});
