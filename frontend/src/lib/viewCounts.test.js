import { describe, expect, it } from "vitest";
import { buildRequest, createTracker, decileOf, trackingRefused } from "./viewCounts.js";

const clock = () => {
  let at = 0;
  return { now: () => at, advance: (ms) => (at += ms) };
};
const ask = (event, extra = {}) => buildRequest({ base: "https://backend.example", key: "pk", slug: "abc123def456", event, enabled: true, ...extra });

describe("buildRequest", () => {
  it("makes a plain call with the slug, a kind and a key, and nothing that identifies a viewer", () => {
    const request = ask({ kind: "play" });
    expect(request.url).toBe("https://backend.example/rest/rpc/count_tour_view");
    expect(JSON.parse(request.init.body)).toEqual({ p_slug: "abc123def456", p_kind: "play", p_key: "all", p_n: 1 });
    expect(request.init.credentials).toBe("omit");
    expect(Object.keys(request.init.headers).sort()).toEqual(["apikey", "content-type"]);
  });
  it("sends the tenth for a leave and the seconds for a watch time", () => {
    expect(JSON.parse(ask({ kind: "leave", key: 4 }).init.body)).toMatchObject({ p_kind: "leave", p_key: "4", p_n: 1 });
    expect(JSON.parse(ask({ kind: "seconds", n: 41.6 }).init.body)).toMatchObject({ p_kind: "seconds", p_key: "all", p_n: 42 });
  });
  it("refuses anything outside the fixed lists", () => {
    expect(ask({ kind: "email" })).toBeNull();
    expect(ask({ kind: "leave", key: 10 })).toBeNull();
    expect(ask({ kind: "leave", key: "a" })).toBeNull();
    expect(ask({ kind: "seconds", n: 0 })).toBeNull();
    expect(ask({ kind: "seconds", n: 99999 })).toBeNull();
    expect(ask(null)).toBeNull();
  });
  it("does nothing when counting is off, the address is missing, or the slug is not a share slug", () => {
    expect(ask({ kind: "view" }, { enabled: false })).toBeNull();
    expect(ask({ kind: "view" }, { base: "" })).toBeNull();
    expect(ask({ kind: "view" }, { key: "" })).toBeNull();
    expect(ask({ kind: "view" }, { slug: "../etc" })).toBeNull();
    expect(ask({ kind: "view" }, { slug: "ABC" })).toBeNull();
  });
});

describe("trackingRefused", () => {
  it("respects Do Not Track and Global Privacy Control", () => {
    expect(trackingRefused({ doNotTrack: "1" }, {})).toBe(true);
    expect(trackingRefused({}, { doNotTrack: "1" })).toBe(true);
    expect(trackingRefused({ globalPrivacyControl: true }, {})).toBe(true);
    expect(trackingRefused({ doNotTrack: "0" }, {})).toBe(false);
    expect(trackingRefused({}, {})).toBe(false);
  });
});

describe("decileOf", () => {
  it("puts a position in the tenth of the video it falls in", () => {
    expect(decileOf(0, 10000)).toBe(0);
    expect(decileOf(999, 10000)).toBe(0);
    expect(decileOf(1000, 10000)).toBe(1);
    expect(decileOf(9999, 10000)).toBe(9);
    expect(decileOf(10000, 10000)).toBe(9);
    expect(decileOf(5, 0)).toBe(0);
  });
});

describe("createTracker", () => {
  it("counts a view once, a play once and a finish once", () => {
    const c = clock();
    const tracker = createTracker({ now: c.now });
    expect(tracker.open()).toEqual([{ kind: "view" }]);
    expect(tracker.open()).toEqual([]);
    expect(tracker.update({ playing: false, overall: 0, total: 10000 })).toEqual([]);
    expect(tracker.update({ playing: true, overall: 0, total: 10000 })).toEqual([{ kind: "play" }]);
    c.advance(1000);
    expect(tracker.update({ playing: true, overall: 1000, total: 10000 })).toEqual([]);
    c.advance(1000);
    expect(tracker.update({ playing: true, overall: 9800, total: 10000 })).toEqual([{ kind: "finish" }]);
    c.advance(1000);
    expect(tracker.update({ playing: true, overall: 10000, total: 10000 })).toEqual([]);
  });
  it("on leaving, reports the seconds watched and the tenth where a viewer who did not finish stopped", () => {
    const c = clock();
    const tracker = createTracker({ now: c.now });
    tracker.open();
    tracker.update({ playing: true, overall: 0, total: 20000 });
    for (let i = 1; i <= 6; i += 1) {
      c.advance(1000);
      tracker.update({ playing: true, overall: i * 1000, total: 20000 });
    }
    expect(tracker.leave()).toEqual([{ kind: "seconds", n: 6 }, { kind: "leave", key: 3 }]);
    expect(tracker.leave()).toEqual([]);
  });
  it("does not report a leave for someone who finished, or who never pressed play", () => {
    const c = clock();
    const finisher = createTracker({ now: c.now });
    finisher.update({ playing: true, overall: 0, total: 3000 });
    c.advance(1000);
    finisher.update({ playing: true, overall: 3000, total: 3000 });
    expect(finisher.leave().map((event) => event.kind)).toEqual(["seconds"]);
    const looker = createTracker({ now: c.now });
    looker.open();
    looker.update({ playing: false, overall: 0, total: 3000 });
    expect(looker.leave()).toEqual([]);
  });
  it("does not count the time a sleeping tab was away as watching", () => {
    const c = clock();
    const tracker = createTracker({ now: c.now });
    tracker.update({ playing: true, overall: 0, total: 600000 });
    c.advance(60000);
    tracker.update({ playing: true, overall: 1000, total: 600000 });
    expect(tracker.leave()[0]).toEqual({ kind: "seconds", n: 3 });
  });
  it("ignores a video whose length is not known", () => {
    const tracker = createTracker({ now: () => 0 });
    expect(tracker.update({ playing: true, overall: 0, total: 0 })).toEqual([{ kind: "play" }]);
    expect(tracker.leave()).toEqual([]);
  });
});
