import { describe, expect, it } from "vitest";
import { withRetries } from "../src/agent/bedrock.js";

const busy = (name) => Object.assign(new Error("busy"), { name });
describe("withRetries", () => {
  it("tries again when the model service is busy, and waits longer each time", async () => {
    const waits = [];
    let calls = 0;
    const out = await withRetries(async () => (++calls < 3 ? Promise.reject(busy("ServiceUnavailableException")) : "ok"), { sleep: async (ms) => waits.push(ms) });
    expect(out).toBe("ok");
    expect(waits).toEqual([2000, 6000]);
  });
  it("gives up after the last wait and raises the error", async () => {
    await expect(withRetries(async () => Promise.reject(busy("ThrottlingException")), { sleep: async () => {} })).rejects.toMatchObject({ name: "ThrottlingException" });
  });
  it("raises any other error at once", async () => {
    let calls = 0;
    await expect(withRetries(async () => (calls++, Promise.reject(busy("ValidationException"))), { sleep: async () => {} })).rejects.toMatchObject({ name: "ValidationException" });
    expect(calls).toBe(1);
  });
});