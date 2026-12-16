import { describe, expect, it, vi } from "vitest";
import { BROWSER_RUNGS } from "../src/remotion.mjs";
import { pickBrowser, startByHand } from "../src/browser-ladder.mjs";

const browser = () => ({ close: vi.fn(async () => {}) });
const rung = (name, extra = {}) => ({ name, chromiumOptions: { gl: "swangle" }, ...extra });

describe("pickBrowser", () => {
  it("uses the first setup that opens and does not try the rest", async () => {
    const open = vi.fn(async () => browser());
    const result = await pickBrowser({ rungs: [rung("a"), rung("b")], open });
    expect(result.rung.name).toBe("a");
    expect(open).toHaveBeenCalledTimes(1);
    expect(result.tried).toEqual([{ name: "a", ok: true, ms: expect.any(Number) }]);
  });

  it("moves on after a failure, logs each result, and closes the browser it opened to test", async () => {
    const opened = browser();
    const open = vi.fn().mockRejectedValueOnce(new Error("Timed out after 25000 ms")).mockResolvedValueOnce(opened);
    const log = vi.fn();
    const result = await pickBrowser({ rungs: [rung("a"), rung("b", { chromeMode: "chrome-for-testing" })], open, log });
    expect(result.rung.name).toBe("b");
    expect(result.options.chromeMode).toBe("chrome-for-testing");
    expect(opened.close).toHaveBeenCalledOnce();
    const lines = log.mock.calls.map(([line]) => JSON.parse(line));
    expect(lines[0]).toMatchObject({ message: "Browser did not start", rung: "a", error: "Timed out after 25000 ms" });
    expect(lines[1]).toMatchObject({ message: "Browser started", rung: "b", after: 1 });
  });

  it("asks for the executable only when a setup needs one, and passes it on", async () => {
    const open = vi.fn(async () => browser());
    const pick = vi.fn(async () => "/tmp/chromium");
    const result = await pickBrowser({ rungs: [rung("a"), rung("b", { browserExecutable: pick })], open: vi.fn().mockRejectedValueOnce(new Error("no")).mockImplementationOnce(open) });
    expect(pick).toHaveBeenCalledOnce();
    expect(result.options.browserExecutable).toBe("/tmp/chromium");
  });

  it("runs the diagnosis once, after the first failure only", async () => {
    const onFirstFailure = vi.fn(async () => {});
    const open = vi.fn().mockRejectedValueOnce(new Error("x")).mockRejectedValueOnce(new Error("y")).mockResolvedValueOnce(browser());
    await pickBrowser({ rungs: [rung("a"), rung("b"), rung("c")], open, onFirstFailure });
    expect(onFirstFailure).toHaveBeenCalledOnce();
  });

  it("does not run the diagnosis when the first setup works", async () => {
    const onFirstFailure = vi.fn();
    await pickBrowser({ rungs: [rung("a")], open: async () => browser(), onFirstFailure });
    expect(onFirstFailure).not.toHaveBeenCalled();
  });

  it("a diagnosis that throws does not stop the search", async () => {
    const log = vi.fn();
    const open = vi.fn().mockRejectedValueOnce(new Error("x")).mockResolvedValueOnce(browser());
    const result = await pickBrowser({ rungs: [rung("a"), rung("b")], open, log, onFirstFailure: async () => { throw new Error("boom"); } });
    expect(result.rung.name).toBe("b");
    expect(log.mock.calls.map(([line]) => line).join(" ")).toMatch(/Browser diagnosis failed/);
  });

  it("names every setup it tried when none works", async () => {
    const error = await pickBrowser({ rungs: [rung("a"), rung("b")], open: async () => { throw new Error("nope"); } }).catch((e) => e);
    expect(error.message).toBe("No browser setup started. Tried: a, b.");
    expect(error.tried.map((t) => t.name)).toEqual(["a", "b"]);
  });
});

describe("the setups Remotion tries", () => {
  it("start with Remotion's own browser, and every name is unique so EXPORT_BROWSER can pick one", () => {
    expect(BROWSER_RUNGS[0].name).toBe("headless-shell");
    expect(new Set(BROWSER_RUNGS.map((r) => r.name)).size).toBe(BROWSER_RUNGS.length);
  });
});

describe("startByHand", () => {
  it("reports a program that cannot be started instead of throwing", async () => {
    const result = await startByHand("/definitely/not/here", { ms: 200 });
    expect(result.spawned).toBe(false);
    expect(result.error).toMatch(/ENOENT|not/);
  });
  it("reports how a program that ends at once ended", async () => {
    const result = await startByHand(process.execPath, { ms: 3000, args: ["-e", "process.exit(3)"] });
    expect(result).toMatchObject({ spawned: true });
  });
});
