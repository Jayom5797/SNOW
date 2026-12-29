import { describe, expect, it, vi } from "vitest";

vi.mock("./backend.js", () => ({ backend: { rpc: vi.fn() } }));
import { backend } from "./backend.js";
import { ensureWorkspace, isWorkspace, repositoryLabel, withoutWorkspace } from "./workspace.js";

const work = { github_owner: "snow", github_name: "prompt-videos" };
const real = { github_owner: "acme", github_name: "billing" };

describe("the prompt workspace", () => {
  it("is recognised and left out of lists of imports", () => {
    expect(isWorkspace(work)).toBe(true);
    expect(isWorkspace(real)).toBe(false);
    expect(isWorkspace(null)).toBe(false);
    expect(withoutWorkspace([real, work])).toEqual([real]);
    expect(withoutWorkspace(undefined)).toEqual([]);
  });
  it("is named for what it holds", () => {
    expect(repositoryLabel(work)).toBe("Written ideas");
    expect(repositoryLabel(real)).toBe("acme/billing");
  });
  it("returns the repository id, or a plain message when it cannot be set up", async () => {
    backend.rpc.mockResolvedValueOnce({ data: "11111111-1111-4111-8111-111111111111", error: null });
    expect(await ensureWorkspace()).toEqual({ ok: true, repositoryId: "11111111-1111-4111-8111-111111111111" });
    backend.rpc.mockResolvedValueOnce({ data: null, error: { message: "no" } });
    expect((await ensureWorkspace()).ok).toBe(false);
  });
});
