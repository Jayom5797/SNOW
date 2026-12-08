import request from "supertest";
import { describe, expect, it } from "vitest";
import app from "../src/app.js";
import { parseRepositoryUrl } from "../src/lib/github-url.js";

// Validation runs before any database call, so a made-up address is enough.
process.env.AMPLIFY_BACKEND_URL = "http://127.0.0.1:9";
process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY = "test-key";

const token = "a".repeat(40);

describe("POST /api/jobs", () => {
  it("needs a signed-in user", async () => {
    const response = await request(app).post("/api/jobs").send({ type: "import_repo", url: "octocat/Hello-World" });
    expect(response.status).toBe(401);
  });

  it("rejects an unknown job type before touching anything", async () => {
    const response = await request(app).post("/api/jobs").set("Authorization", `Bearer ${token}`).send({ type: "run_agent", url: "octocat/Hello-World" });
    expect(response.status).toBe(400);
    expect(response.body.error).toMatch(/isn't supported/);
  });

  it.each(["https://evil.example.com/a/b", "https://github.com/a", "a/b; rm -rf /", "", undefined])("rejects the address %s", async (url) => {
    const response = await request(app).post("/api/jobs").set("Authorization", `Bearer ${token}`).send({ type: "import_repo", url });
    expect(response.status).toBe(400);
    expect(response.body.error).toMatch(/GitHub repository address/);
  });

  it("refuses a malformed authorization header", async () => {
    const response = await request(app).post("/api/jobs").set("Authorization", "Bearer short").send({ type: "import_repo", url: "octocat/Hello-World" });
    expect(response.status).toBe(401);
  });
});

describe("GET /api/snapshots/:id/file", () => {
  it("needs a signed-in user", async () => {
    await request(app).get("/api/snapshots/00000000-0000-4000-8000-000000000000/file?path=a.py").expect(401);
  });
});

describe("parseRepositoryUrl (same cases as the worker)", () => {
  it.each([
    ["https://github.com/Utsav-Singh-35/Alemeno-Assignment", "Utsav-Singh-35", "Alemeno-Assignment"],
    ["https://github.com/octocat/Hello-World.git", "octocat", "Hello-World"],
    ["octocat/Hello-World", "octocat", "Hello-World"],
  ])("accepts %s", (input, owner, name) => {
    expect(parseRepositoryUrl(input)).toEqual({ owner, name });
  });

  it.each(["https://gitlab.com/a/b", "https://github.com.evil.com/a/b", "https://github.com/a/b/tree/main", "https://github.com/a/..", "file:///etc/passwd", "", null])("rejects %s", (input) => {
    expect(parseRepositoryUrl(input)).toBeNull();
  });
});