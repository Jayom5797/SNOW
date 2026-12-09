import { describe, expect, it } from "vitest";
import { UserError } from "../src/limits.js";
import { transcribeScene } from "../src/transcribe-scene.js";

const RECORDING = "0a1b2c3d-0000-4000-8000-000000000001";
const OWNER = "user-1";

// A tiny in-memory stand-in for the Data API client, enough for this one job.
function fakeClient({ recordings, transcripts = [] }) {
  const log = [];
  const tables = { recordings, transcripts };
  const from = (table) => {
    const filters = [];
    const chain = {
      _op: "select",
      _row: null,
      select() {
        return chain;
      },
      eq(column, value) {
        filters.push([column, value]);
        return chain;
      },
      delete() {
        chain._op = "delete";
        return chain;
      },
      insert(row) {
        chain._op = "insert";
        chain._row = row;
        return chain;
      },
      maybeSingle: () => run("one-or-null"),
      single: () => run("one"),
      // Awaiting a query (a delete, say) runs it, like the real client.
      then: (resolve, reject) => run("many").then(resolve, reject),
    };
    const matching = () => tables[table].filter((row) => filters.every(([column, value]) => row[column] === value));
    const run = async (mode) => {
      if (chain._op === "delete") {
        const keep = tables[table].filter((row) => !matching().includes(row));
        log.push(["delete", table, tables[table].length - keep.length]);
        tables[table] = keep;
        return { data: null, error: null };
      }
      if (chain._op === "insert") {
        const row = { id: "new-transcript-id", ...chain._row };
        tables[table].push(row);
        log.push(["insert", table, row]);
        return { data: { id: row.id }, error: null };
      }
      const rows = matching();
      return { data: mode === "one-or-null" ? (rows[0] ?? null) : rows[0], error: null };
    };
    return chain;
  };
  return { from, tables, log };
}

const job = (...given) => ({ id: "job-1", owner_id: OWNER, type: "transcribe_scene", input: given.length ? given[0] : { recording_id: RECORDING } });
const ready = { id: RECORDING, owner_id: OWNER, status: "ready", duration_ms: 4000 };
const speech = [{ Content: "Hello", StartTime: 0, EndTime: 0.4 }, { Content: "there" , StartTime: 0.5, EndTime: 0.9 }, { Content: "." }];
const transcriberOf = (items) => ({ engine: "transcribe", transcribe: async () => items });
const reports = () => {
  const seen = [];
  return { seen, report: async (progress, message) => seen.push([progress, message]) };
};

describe("transcribeScene", () => {
  it("transcribes the owner's recording and stores words and segments as the owner", async () => {
    const client = fakeClient({ recordings: [ready] });
    const { report, seen } = reports();
    const result = await transcribeScene({ client, job: job(), report, transcriber: transcriberOf(speech) });
    expect(result).toEqual({ transcript_id: "new-transcript-id", words: 2, segments: 1 });
    const stored = client.tables.transcripts[0];
    expect(stored).toMatchObject({ owner_id: OWNER, recording_id: RECORDING, engine: "transcribe", language: "en" });
    expect(stored.words[0]).toEqual({ w: "Hello", s: 0, e: 400 });
    expect(stored.segments[0].text).toBe("Hello there.");
    expect(seen.map(([progress]) => progress)).toEqual([15, 80]);
  });

  it("replaces an earlier transcript of the same recording", async () => {
    const client = fakeClient({ recordings: [ready], transcripts: [{ id: "old", recording_id: RECORDING, owner_id: OWNER }] });
    await transcribeScene({ client, job: job(), report: reports().report, transcriber: transcriberOf(speech) });
    expect(client.tables.transcripts.map((row) => row.id)).toEqual(["new-transcript-id"]);
  });

  it("will not transcribe someone else's recording", async () => {
    const client = fakeClient({ recordings: [{ ...ready, owner_id: "someone-else" }] });
    await expect(transcribeScene({ client, job: job(), report: reports().report, transcriber: transcriberOf(speech) })).rejects.toThrow("That recording wasn't found.");
    expect(client.tables.transcripts).toHaveLength(0);
  });

  it.each([[undefined], [{}], [{ recording_id: "../etc/passwd" }], [{ recording_id: 5 }]])("rejects the input %j", async (input) => {
    const client = fakeClient({ recordings: [ready] });
    await expect(transcribeScene({ client, job: job(input), report: reports().report, transcriber: transcriberOf(speech) })).rejects.toBeInstanceOf(UserError);
  });

  it("refuses a recording that has not finished uploading", async () => {
    const client = fakeClient({ recordings: [{ ...ready, status: "pending" }] });
    await expect(transcribeScene({ client, job: job(), report: reports().report, transcriber: transcriberOf(speech) })).rejects.toThrow("hasn't finished uploading");
  });

  it("says so when there is no speech, and stores nothing", async () => {
    const client = fakeClient({ recordings: [ready] });
    await expect(transcribeScene({ client, job: job(), report: reports().report, transcriber: transcriberOf([]) })).rejects.toThrow("No speech was found");
    expect(client.tables.transcripts).toHaveLength(0);
  });

  it("turns the service's audio complaints into plain sentences, and lets other errors through", async () => {
    const failing = (error) => ({ engine: "transcribe", transcribe: async () => { throw error; } });
    const client = fakeClient({ recordings: [ready] });
    await expect(transcribeScene({ client, job: job(), report: reports().report, transcriber: failing({ name: "BadRequestException", Reason: "audioTooShort" }) })).rejects.toThrow("too short");
    await expect(transcribeScene({ client, job: job(), report: reports().report, transcriber: failing({ name: "BadRequestException", Reason: "invalidAudio" }) })).rejects.toThrow("couldn't be read");
    await expect(transcribeScene({ client, job: job(), report: reports().report, transcriber: failing(new Error("boom")) })).rejects.toThrow("boom");
  });
});
