import { describe, expect, it } from "vitest";
import { exportInput, processExport } from "../src/process-export.mjs";

// A stand-in for the Data API client: one jobs table, with the few calls the exporter makes.
function fakeClient(job) {
  const row = job ? { ...job } : null;
  const updates = [];
  const query = (patch = null) => {
    const filters = [];
    const chain = {
      eq: (column, value) => (filters.push([column, value]), chain),
      in: (column, values) => (filters.push([column, values]), chain),
      select: () => chain,
      maybeSingle: async () => ({ data: row, error: null }),
      then: (resolve) => {
        if (patch) {
          const matches = row && filters.every(([column, value]) => (Array.isArray(value) ? value.includes(row[column]) : row[column] === value));
          if (matches) Object.assign(row, patch);
          updates.push({ patch, matched: Boolean(matches) });
          resolve({ data: matches ? [{ id: row.id }] : [], error: null });
        } else resolve({ data: row, error: null });
      },
    };
    return chain;
  };
  return { row, updates, from: () => ({ select: () => query(), update: (patch) => query(patch) }) };
}
const silent = { log() {}, warn() {}, error() {} };
const base = { id: "11111111-1111-4111-8111-111111111111", owner_id: "owner-1", type: "export_video", status: "queued", started_at: null, input: { tour_id: "t1", slug: "0123456789ab", version: 2 } };
const run = (client, extra = {}) => processExport({ client, storage: { putFile: async () => 0 }, jobId: base.id, siteUrl: "http://localhost:3000", chrome: { executablePath: "none" }, log: silent, ...extra });

describe("exportInput", () => {
  it("accepts a tour id and a 12 character link name", () => {
    expect(exportInput({ tour_id: "t1", slug: "0123456789ab", version: 3 })).toEqual({ tourId: "t1", slug: "0123456789ab", version: 3, publish: false });
  });
  it("keeps the video for the share link only when it is asked for and the version is known", () => {
    expect(exportInput({ tour_id: "t1", slug: "0123456789ab", version: 3, publish: true })).toEqual({ tourId: "t1", slug: "0123456789ab", version: 3, publish: true });
    expect(exportInput({ tour_id: "t1", slug: "0123456789ab", publish: true }).publish).toBe(false);
    expect(exportInput({ tour_id: "t1", slug: "0123456789ab", version: 0, publish: true }).publish).toBe(false);
    expect(exportInput({ tour_id: "t1", slug: "0123456789ab", version: 3, publish: "yes" }).publish).toBe(false);
  });
  it("keeps the version only when it is a whole number", () => {
    expect(exportInput({ tour_id: "t1", slug: "0123456789ab", version: "3" }).version).toBeNull();
  });
  it.each([null, {}, { tour_id: "t1" }, { tour_id: "t1", slug: "short" }, { tour_id: "t1", slug: "0123456789AB" }, { tour_id: "t1", slug: "../../etc/pa" }, { tour_id: 5, slug: "0123456789ab" }])("refuses %j", (input) => {
    expect(exportInput(input)).toBeNull();
  });
});

describe("processExport", () => {
  it("says so when there is no such job", async () => {
    expect(await run(fakeClient(null))).toEqual({ status: "missing" });
  });
  it("leaves a job of another kind alone", async () => {
    const client = fakeClient({ ...base, type: "import_repo" });
    expect((await run(client)).status).toBe("skipped");
    expect(client.updates).toEqual([]);
  });
  it("leaves a job that is already running, finished or cancelled alone", async () => {
    for (const status of ["running", "succeeded", "failed", "cancelled"]) {
      const client = fakeClient({ ...base, status, started_at: new Date().toISOString() });
      expect((await run(client)).status).toBe("skipped");
      expect(client.updates).toEqual([]);
    }
  });
  it("takes over a job that has been running for longer than a run can last", async () => {
    const client = fakeClient({ ...base, status: "running", started_at: new Date(Date.now() - 30 * 60 * 1000).toISOString(), input: {} });
    expect((await run(client)).status).toBe("failed");
  });
  it("fails a job with missing details with a message for the person, and does not throw", async () => {
    const client = fakeClient({ ...base, input: { tour_id: "t1" } });
    const outcome = await run(client);
    expect(outcome.status).toBe("failed");
    expect(client.row.status).toBe("failed");
    expect(client.row.error).toMatch(/details are missing/);
    expect(client.row.finished_at).toBeTruthy();
  });
  it("claims the job first, so a second run of the same job does nothing", async () => {
    const client = fakeClient({ ...base, input: {} });
    await run(client);
    expect(client.updates[0].patch.status).toBe("running");
    expect((await run(client)).status).toBe("skipped");
  });
});