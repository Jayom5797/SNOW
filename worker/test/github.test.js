import { describe, expect, it } from "vitest";
import { parseRepositoryUrl, resolveRepository } from "../src/github.js";
import { UserError } from "../src/limits.js";

describe("parseRepositoryUrl", () => {
  it.each([
    ["https://github.com/Utsav-Singh-35/Alemeno-Assignment", "Utsav-Singh-35", "Alemeno-Assignment"],
    ["https://github.com/octocat/Hello-World.git", "octocat", "Hello-World"],
    ["http://www.github.com/octocat/Hello-World/", "octocat", "Hello-World"],
    ["octocat/Hello-World", "octocat", "Hello-World"],
    ["  octocat/my.repo_1  ", "octocat", "my.repo_1"],
  ])("accepts %s", (input, owner, name) => {
    expect(parseRepositoryUrl(input)).toEqual({ owner, name });
  });

  it.each([
    "https://gitlab.com/a/b",
    "https://github.com.evil.com/a/b",
    "https://github.com/a/b/tree/main",
    "https://github.com/a",
    "https://github.com/a/..",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "a/b; rm -rf /",
    "",
    null,
  ])("rejects %s", (input) => {
    expect(parseRepositoryUrl(input)).toBeNull();
  });
});

const respond = (status, body = {}) => async () => ({ ok: status >= 200 && status < 300, status, json: async () => body });

describe("resolveRepository", () => {
  const repo = { owner: "o", name: "n" };

  it("returns the default branch and the commit at its tip", async () => {
    const sha = "a".repeat(40);
    const fetchImpl = async (url) =>
      url.endsWith("/commits/main")
        ? { ok: true, status: 200, json: async () => ({ sha }) }
        : { ok: true, status: 200, json: async () => ({ private: false, default_branch: "main", size: 10 }) };
    await expect(resolveRepository(repo, { fetchImpl })).resolves.toEqual({ defaultBranch: "main", commitSha: sha });
  });

  it("explains a missing or private repository", async () => {
    await expect(resolveRepository(repo, { fetchImpl: respond(404) })).rejects.toThrow(/private, or the name may be wrong/);
    await expect(resolveRepository(repo, { fetchImpl: respond(200, { private: true, default_branch: "main" }) })).rejects.toThrow(/private/);
  });

  it("marks a rate limit as retryable", async () => {
    const error = await resolveRepository(repo, { fetchImpl: respond(403) }).catch((e) => e);
    expect(error).toBeInstanceOf(UserError);
    expect(error.retryable).toBe(true);
  });

  it("rejects a repository with no commits", async () => {
    const fetchImpl = async (url) =>
      url.includes("/commits/") ? { ok: false, status: 409, json: async () => ({}) } : { ok: true, status: 200, json: async () => ({ private: false, default_branch: "main" }) };
    await expect(resolveRepository(repo, { fetchImpl })).rejects.toThrow(/no commits/);
  });
});
