import { describe, expect, it } from "vitest";
import { fetchHistory, journeyFrom } from "./journey.js";

const first = { date: "2026-11-03T10:00:00Z", message: "Start the reminder\n\nbody" };
const latest = { date: "2026-12-20T10:00:00Z", message: "Fix double messages" };
const week = Date.parse("2026-11-15T00:00:00Z") / 1000;

describe("journeyFrom", () => {
  it("tells only what the history supports", () => {
    expect(journeyFrom({ first, latest, count: 42, activity: [{ week, total: 17 }], frequency: [[week, 900, -700]] })).toEqual([
      'First commit on 3 November 2026: "Start the reminder".',
      "Busiest week of the last year: 15 November 2026, with 17 commits.",
      "Big rewrite in the week of 15 November 2026: 700 lines removed, 900 added.",
      'Latest commit on 20 December 2026, number 42: "Fix double messages".',
    ]);
    expect(journeyFrom({ first, latest: first, count: 1, activity: [{ week, total: 1 }], frequency: [[week, 9000, -20]] })).toHaveLength(1);
    expect(journeyFrom({})).toEqual([]);
  });
});

describe("fetchHistory", () => {
  const answer = (body, { status = 200, link = null } = {}) => ({ ok: status >= 200 && status < 300, status, json: async () => body, headers: { get: () => link } });
  const item = (commit) => [{ commit: { author: { date: commit.date }, message: commit.message } }];
  it("finds the first commit from the last page and copes with statistics that are not ready", async () => {
    const seen = [];
    const fetchImpl = async (url) => {
      seen.push(url);
      if (url.includes("/stats/")) return answer(null, { status: 202 });
      if (url.includes("page=7")) return answer(item(first));
      return answer(item(latest), { link: '<https://api.github.com/x?per_page=1&page=7>; rel="last"' });
    };
    const out = await fetchHistory("u", "p", { fetchImpl, wait: async () => {} });
    expect(out).toMatchObject({ count: 7, first: { date: first.date }, activity: [], frequency: [] });
    expect(seen).toHaveLength(8);
  });
  it("says so when GitHub refuses", async () => {
    await expect(fetchHistory("u", "p", { fetchImpl: async () => answer({}, { status: 403 }) })).rejects.toThrow(/busy/);
  });
});