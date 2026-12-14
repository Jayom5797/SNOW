// read_file_range: a model that asks for 20 lines at a time never gets through a big file, so a call returns at least 60 lines (at most
// 150), and the heading always says which lines were really returned.
import { describe, expect, it } from "vitest";
import { createTourBuilderTools, LIMITS } from "../src/agent/tools.js";
import { createFakeData } from "./helpers/fake-data.js";
const OWNER = "user-1";
const REPO = "0a1b2c3d-0000-4000-8000-000000000004";
const BIG = Array.from({ length: 400 }, (_, i) => `line ${i + 1}`).join("\n");
const SMALL = Array.from({ length: 30 }, (_, i) => `small ${i + 1}`).join("\n");
const storage = {
  get: async (key) => {
    if (key === "snapshots/snap-1/src/big.ts") return Buffer.from(BIG);
    if (key === "snapshots/snap-1/src/small.ts") return Buffer.from(SMALL);
    throw new Error("no such object");
  },
};
const data = () =>
  createFakeData({
    repositories: [{ id: REPO, owner_id: OWNER, github_owner: "acme", github_name: "demo" }],
    snapshots: [{ id: "snap-1", repository_id: REPO, owner_id: OWNER, status: "ready", completed_at: "2026-01-01", file_count: 2 }],
    snapshot_files: [
      { id: 1, snapshot_id: "snap-1", path: "src/big.ts", language: "typescript", support_level: "symbols", line_count: 400, size_bytes: BIG.length },
      { id: 2, snapshot_id: "snap-1", path: "src/small.ts", language: "typescript", support_level: "symbols", line_count: 30, size_bytes: SMALL.length },
    ],
    symbols: [],
    symbol_edges: [],
    jobs: [{ id: "job-1", owner_id: OWNER, status: "running" }],
  });
const reader = async () => {
  const { tools } = await createTourBuilderTools({ client: data(), storage, snapshotId: "snap-1", onProposal: async () => {}, mode: "diagram" });
  return tools.find((tool) => tool.name === "read_file_range");
};
describe("read_file_range", () => {
  it("widens a short request to the minimum, and says which lines it returned", async () => {
    const read = await reader();
    const out = await read.run({ path: "src/big.ts", start_line: 100, end_line: 119 });
    expect(out.split("\n")[0]).toBe(`src/big.ts lines 100 to ${100 + LIMITS.minLines - 1} of 400`);
    expect(out.split("\n")).toHaveLength(1 + LIMITS.minLines);
  });
  it("gives what was asked for when it is between the minimum and the maximum", async () => {
    const read = await reader();
    expect((await read.run({ path: "src/big.ts", start_line: 1, end_line: 100 })).split("\n")[0]).toBe("src/big.ts lines 1 to 100 of 400");
  });
  it("never gives more than the maximum", async () => {
    const read = await reader();
    expect((await read.run({ path: "src/big.ts", start_line: 1, end_line: 400 })).split("\n")[0]).toBe(`src/big.ts lines 1 to ${LIMITS.maxLines} of 400`);
  });
  it("stops at the end of a file that is shorter than the minimum", async () => {
    const read = await reader();
    expect((await read.run({ path: "src/small.ts", start_line: 1, end_line: 5 })).split("\n")[0]).toBe("src/small.ts lines 1 to 30 of 30");
  });
  it("still refuses a start past the end and a file that does not exist", async () => {
    const read = await reader();
    await expect(read.run({ path: "src/small.ts", start_line: 99 })).rejects.toThrow(/only 30 lines/);
    await expect(read.run({ path: "src/nope.ts" })).rejects.toThrow(/There is no file/);
  });
});
