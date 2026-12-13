import { describe, expect, it } from "vitest";
import { STEPS } from "./onboarding.js";
import { MOODS, buildRequest, isOn, setOn } from "./stuck.js";
import { readFileSync, readdirSync } from "node:fs";

const base = "https://example.test";
const key = "publishable";

describe("buildRequest", () => {
  const ok = { base, key, kind: "tour_leave", name: "chat", enabled: true };
  it("sends only the kind and the name, with no session and no account", () => {
    const request = buildRequest(ok);
    expect(request.url).toBe("https://example.test/rest/rpc/count_stuck");
    expect(JSON.parse(request.init.body)).toEqual({ p_kind: "tour_leave", p_key: "chat" });
    expect(request.init.credentials).toBe("omit");
    expect(Object.keys(request.init.headers).map((name) => name.toLowerCase()).sort()).toEqual(["apikey", "content-type"]);
  });
  it("sends nothing unless the person turned it on", () => {
    expect(buildRequest({ ...ok, enabled: false })).toBeNull();
  });
  it("sends nothing without a backend", () => {
    expect(buildRequest({ ...ok, base: undefined })).toBeNull();
    expect(buildRequest({ ...ok, key: "" })).toBeNull();
  });
  it("refuses a kind or name outside the fixed shape", () => {
    expect(buildRequest({ ...ok, kind: "anything" })).toBeNull();
    expect(buildRequest({ ...ok, name: "" })).toBeNull();
    expect(buildRequest({ ...ok, name: "x".repeat(41) })).toBeNull();
    expect(buildRequest({ ...ok, name: 7 })).toBeNull();
  });
  it("trims a trailing slash from the address", () => {
    expect(buildRequest({ ...ok, base: `${base}//` }).url).toBe("https://example.test/rest/rpc/count_stuck");
  });
});

describe("setting", () => {
  it("is off until set, and can be turned off again", () => {
    const data = new Map();
    const storage = { getItem: (name) => data.get(name) ?? null, setItem: (name, value) => data.set(name, value), removeItem: (name) => data.delete(name) };
    expect(isOn(storage)).toBe(false);
    setOn(storage, true);
    expect(isOn(storage)).toBe(true);
    setOn(storage, false);
    expect(isOn(storage)).toBe(false);
  });
  it("is off when storage throws", () => {
    const broken = {
      getItem() {
        throw new Error("blocked");
      },
    };
    expect(isOn(broken)).toBe(false);
  });
});

// The database accepts only the names it lists. This keeps that list and the app's own lists equal.
describe("the migration's list of names", () => {
  const dir = new URL("../../../migrations/", import.meta.url);
  // The newest migration that defines count_stuck holds the list in force.
  const file = readdirSync(dir).filter((name) => name.endsWith(".sql") && readFileSync(new URL(name, dir), "utf8").includes("function public.count_stuck")).sort().at(-1);
  const sql = readFileSync(new URL(file, dir), "utf8");
  const listAfter = (marker) => {
    const line = sql.split("\n").find((text) => text.includes(marker));
    return [...line.matchAll(/'([a-z-]+)'/g)].map((match) => match[1]).filter((name) => name !== marker.match(/'([a-z_]+)'/)?.[1]);
  };
  it("accepts every stop of the walk", () => {
    const names = listAfter("when 'tour_leave'");
    for (const step of STEPS) expect(names, step.id).toContain(step.id);
  });
  it("lists every mood the hints use", () => {
    expect(listAfter("when 'mood_hint'").sort()).toEqual([...MOODS].sort());
  });
});
