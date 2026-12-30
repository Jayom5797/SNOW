import { describe, expect, it } from "vitest";
import { deleteAccount, deletePrefix } from "../src/delete-account.js";
import { createFakeData } from "./helpers/fake-data.js";

const OWNER = "user-1";
const OTHER = "user-2";
// A bucket in memory that understands the two calls the job makes.
function fakeS3(keys) {
  const objects = new Set(keys);
  return {
    objects,
    async send(command) {
      const name = command.constructor.name;
      if (name === "ListObjectsV2Command") {
        const found = [...objects].filter((key) => key.startsWith(command.input.Prefix)).slice(0, command.input.MaxKeys);
        return { Contents: found.map((Key) => ({ Key })), IsTruncated: false };
      }
      if (name === "DeleteObjectsCommand") {
        for (const item of command.input.Delete.Objects) objects.delete(item.Key);
        return {};
      }
      throw new Error(`unexpected ${name}`);
    },
  };
}
function world() {
  const data = createFakeData({
    repositories: [{ id: "r1", owner_id: OWNER }, { id: "r2", owner_id: OTHER }],
    snapshots: [{ id: "s1", owner_id: OWNER, repository_id: "r1" }, { id: "s2", owner_id: OTHER, repository_id: "r2" }],
    tours: [{ id: "t1", owner_id: OWNER, slug: "abcdef123456" }, { id: "t2", owner_id: OTHER, slug: "zzzzzzzzzzzz" }],
    diagrams: [{ id: "d1", owner_id: OWNER }, { id: "d2", owner_id: OTHER }],
    recordings: [{ id: "c1", owner_id: OWNER }, { id: "c2", owner_id: OTHER }],
    agent_runs: [{ id: "a1", owner_id: OWNER }, { id: "a2", owner_id: OTHER }],
    jobs: [
      { id: "job-del", owner_id: OWNER, type: "delete_account", status: "running" },
      { id: "j-old", owner_id: OWNER, type: "import_repo", status: "succeeded" },
      { id: "j-exp", owner_id: OWNER, type: "export_video", status: "succeeded", result: { key: "exports/j-exp.mp4" } },
      { id: "j-other", owner_id: OTHER, type: "import_repo", status: "succeeded" },
    ],
  });
  const s3 = fakeS3([
    `recordings/${OWNER}/c1`, `recordings/${OWNER}/c9`, `recordings/${OTHER}/c2`,
    "snapshots/s1/a.py", "snapshots/s1/b/c.py", "snapshots/s2/a.py",
    "published/abcdef123456/1.mp4", "published/zzzzzzzzzzzz/1.mp4",
    "exports/j-exp.mp4", "exports/j-other.mp4", "jobs/job-del.json",
  ]);
  const deleted = [];
  const admin = { deleteUser: async (arg) => (deleted.push(arg), {}) };
  return { data, s3, admin, deleted };
}
const run = (w) => deleteAccount({ client: w.data, job: { id: "job-del", owner_id: OWNER }, report: async () => {}, account: { s3: w.s3, bucket: "bucket", admin: w.admin } });

describe("deleteAccount", () => {
  it("removes the owner's rows, files and sign-in account, and nobody else's", async () => {
    const w = world();
    const out = await run(w);
    expect(out).toMatchObject({ deleted: true });
    const left = (table) => w.data.tables[table].map((row) => row.id);
    expect(left("repositories")).toEqual(["r2"]);
    expect(left("tours")).toEqual(["t2"]);
    expect(left("diagrams")).toEqual(["d2"]);
    expect(left("recordings")).toEqual(["c2"]);
    expect(left("agent_runs")).toEqual(["a2"]);
    expect(left("jobs").sort()).toEqual(["j-other", "job-del"]);
    expect([...w.s3.objects].sort()).toEqual([`recordings/${OTHER}/c2`, "exports/j-other.mp4", "jobs/job-del.json", "published/zzzzzzzzzzzz/1.mp4", "snapshots/s2/a.py"].sort());
    expect(w.deleted).toEqual([{ userId: OWNER }]);
  });
  it("can be run again after it stopped halfway", async () => {
    const w = world();
    await run(w);
    await expect(run(w)).resolves.toMatchObject({ deleted: true });
    expect(w.deleted).toHaveLength(2);
  });
  it("says so when the sign-in account cannot be deleted, after the data is gone", async () => {
    const w = world();
    w.admin.deleteUser = async () => ({ error: { message: "not allowed" } });
    await expect(run(w)).rejects.toThrow(/sign-in account could not be deleted: not allowed/);
    expect(w.data.tables.tours.map((row) => row.id)).toEqual(["t2"]);
  });
  it("does nothing without its tools", async () => {
    await expect(deleteAccount({ client: world().data, job: { id: "x", owner_id: OWNER }, report: async () => {}, account: null })).rejects.toThrow(/not configured/);
  });
});
describe("deletePrefix", () => {
  it("refuses a prefix that is not a folder or is too short", async () => {
    const s3 = fakeS3(["a/b"]);
    await expect(deletePrefix(s3, "bucket", "")).rejects.toThrow(/Refusing/);
    await expect(deletePrefix(s3, "bucket", "recordings")).rejects.toThrow(/Refusing/);
    await expect(deletePrefix(s3, "bucket", "a/")).rejects.toThrow(/Refusing/);
  });
});