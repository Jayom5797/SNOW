import { describe, expect, it } from "vitest";
import { cleanOrphans, recordingIdOf } from "../src/cleanup.js";

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-12-30T00:00:00Z");
const object = (n, ageDays, owner = "user-1") => ({ Key: `recordings/${owner}/${id(n)}`, LastModified: new Date(NOW - ageDays * DAY) });

/** A stand-in for S3 that lists the given objects and records what was deleted. */
function fakeS3(objects, { pageSize = 1000 } = {}) {
  const deleted = [];
  return {
    deleted,
    async send(command) {
      const name = command.constructor.name;
      if (name === "ListObjectsV2Command") {
        const start = Number(command.input.ContinuationToken ?? 0);
        const size = Math.min(pageSize, command.input.MaxKeys ?? pageSize);
        const slice = objects.slice(start, start + size);
        const more = start + size < objects.length;
        return { Contents: slice, IsTruncated: more, NextContinuationToken: more ? String(start + size) : undefined };
      }
      if (name === "DeleteObjectsCommand") {
        deleted.push(...command.input.Delete.Objects.map((o) => o.Key));
        return {};
      }
      throw new Error(`unexpected ${name}`);
    },
  };
}

/** A stand-in for the data client: rows of `recordings`, and which ids a published version uses. */
function fakeClient({ rows = [], published = [], rowsError = false, publishedError = false } = {}) {
  return {
    from: () => ({ select: () => ({ in: async (_column, ids) => (rowsError ? { error: { message: "down" } } : { data: rows.filter((row) => ids.includes(row)).map((row) => ({ id: row })) }) }) }),
    rpc: async (_name, args) => (publishedError ? { error: { message: "denied" } } : { data: published.includes(args.p_recording_id) }),
  };
}

describe("recordingIdOf", () => {
  it("reads the id from a recording key and nothing else", () => {
    expect(recordingIdOf(`recordings/user-1/${id(1)}`)).toBe(id(1));
    expect(recordingIdOf("recordings/user-1/not-an-id")).toBeNull();
    expect(recordingIdOf(`snapshots/s/${id(1)}`)).toBeNull();
    expect(recordingIdOf(`recordings/a/b/${id(1)}`)).toBeNull();
    expect(recordingIdOf(null)).toBeNull();
  });
});

describe("cleanOrphans", () => {
  it("deletes a file that has no row and no published version, and keeps the rest", async () => {
    const s3 = fakeS3([object(1, 10), object(2, 10), object(3, 10), object(4, 0.5)]);
    const client = fakeClient({ rows: [id(1)], published: [id(3)] });
    const result = await cleanOrphans({ client, s3, bucket: "b", now: NOW });
    expect(s3.deleted).toEqual([`recordings/user-1/${id(2)}`]);
    expect(result).toMatchObject({ listed: 4, young: 1, orphans: 1, deleted: 1, kept: 2 });
  });
  it("never deletes a file younger than the minimum age, even without a row", async () => {
    const s3 = fakeS3([object(1, 1), object(2, 1.9)]);
    const result = await cleanOrphans({ client: fakeClient(), s3, bucket: "b", now: NOW });
    expect(s3.deleted).toEqual([]);
    expect(result.young).toBe(2);
  });
  it("deletes nothing when the database cannot answer", async () => {
    const s3 = fakeS3([object(1, 10)]);
    const result = await cleanOrphans({ client: fakeClient({ rowsError: true }), s3, bucket: "b", now: NOW });
    expect(s3.deleted).toEqual([]);
    expect(result.unsure).toBeGreaterThan(0);
  });
  it("keeps a file whose published-ness cannot be asked", async () => {
    const s3 = fakeS3([object(1, 10)]);
    const result = await cleanOrphans({ client: fakeClient({ publishedError: true }), s3, bucket: "b", now: NOW });
    expect(s3.deleted).toEqual([]);
    expect(result).toMatchObject({ kept: 1, unsure: 1, orphans: 0 });
  });
  it("ignores keys that are not recording files", async () => {
    const s3 = fakeS3([{ Key: "recordings/readme.txt", LastModified: new Date(NOW - 30 * DAY) }, object(1, 10)]);
    await cleanOrphans({ client: fakeClient(), s3, bucket: "b", now: NOW });
    expect(s3.deleted).toEqual([`recordings/user-1/${id(1)}`]);
  });
  it("reads more than one page, and checks the rows in groups", async () => {
    const objects = Array.from({ length: 250 }, (_, i) => object(i + 1, 10));
    const s3 = fakeS3(objects, { pageSize: 100 });
    const kept = objects.slice(0, 120).map((_, i) => id(i + 1));
    const result = await cleanOrphans({ client: fakeClient({ rows: kept }), s3, bucket: "b", now: NOW });
    expect(result).toMatchObject({ listed: 250, orphans: 130, deleted: 130, kept: 120 });
  });
  it("changes nothing in a dry run, and stops at the most files it may look at", async () => {
    const s3 = fakeS3(Array.from({ length: 30 }, (_, i) => object(i + 1, 10)));
    const dry = await cleanOrphans({ client: fakeClient(), s3, bucket: "b", now: NOW, dryRun: true });
    expect(dry).toMatchObject({ orphans: 30, deleted: 0 });
    expect(s3.deleted).toEqual([]);
    const limited = await cleanOrphans({ client: fakeClient(), s3: fakeS3(Array.from({ length: 30 }, (_, i) => object(i + 1, 10))), bucket: "b", now: NOW, maxListed: 10, dryRun: true });
    expect(limited.listed).toBe(10);
  });
});
