import request from "supertest";
import { describe, expect, it } from "vitest";
import app from "../src/app.js";
import { parseRepositoryUrl } from "../src/lib/github-url.js";
import { detectImageMime, imageMimeForPath } from "../src/routes/files.routes.js";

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
    const response = await request(app).post("/api/jobs").set("Authorization", `Bearer ${token}`).send({ type: "delete_everything", url: "octocat/Hello-World" });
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

describe("POST /api/jobs run_agent", () => {
  const auth = { Authorization: `Bearer ${token}` };
  const repositoryId = "00000000-0000-4000-8000-000000000000";
  it("needs a signed-in user", async () => {
    await request(app).post("/api/jobs").send({ type: "run_agent", agent: "tour_builder", repositoryId, goal: "x" }).expect(401);
  });
  it("rejects an unknown agent", async () => {
    const r = await request(app).post("/api/jobs").set(auth).send({ type: "run_agent", agent: "root", repositoryId, goal: "x" });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/agent isn't supported/);
  });
  it.each(["nope", "", undefined, 5])("rejects the repository id %s", async (id) => {
    const r = await request(app).post("/api/jobs").set(auth).send({ type: "run_agent", agent: "tour_builder", repositoryId: id, goal: "x" });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/imported repositories/);
  });
  it.each(["", "   ", undefined, 7, "a".repeat(801)])("rejects the storyboard brief %s", async (goal) => {
    const r = await request(app).post("/api/jobs").set(auth).send({ type: "run_agent", agent: "tour_builder", mode: "storyboard", repositoryId, goal });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/1 to 800/);
  });
  it("lets a storyboard brief be longer than a diagram goal", async () => {
    // 600 characters passes the length check, so the request goes on to the database (which is not there in this test).
    const r = await request(app).post("/api/jobs").set(auth).send({ type: "run_agent", agent: "tour_builder", mode: "storyboard", repositoryId, goal: "a".repeat(600) });
    expect(r.body.error ?? "").not.toMatch(/1 to (500|800)/);
  });
  it.each([0, 5, 91, 181, 10.5, "10", null])("rejects the video length %s", async (seconds) => {
    const r = await request(app).post("/api/jobs").set(auth).send({ type: "run_agent", agent: "tour_builder", mode: "storyboard", repositoryId, goal: "A short video", seconds });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/whole number of seconds from 6 to 90/);
  });
  it("rejects a video length on a run that is not a storyboard", async () => {
    const r = await request(app).post("/api/jobs").set(auth).send({ type: "run_agent", agent: "tour_builder", mode: "chat", repositoryId, goal: "How does it work?", seconds: 10 });
    expect(r.status).toBe(400);
  });
  const OUTLINE = { title: "NeuroSight", scenes: [{ layout: "title", seconds: 4, purpose: "Open with the name" }, { layout: "statement", seconds: 5, purpose: "Say what the problem is" }, { layout: "end", seconds: 4, purpose: "Close with the name" }] };
  it("takes an outline brief as long as a storyboard brief, and no longer", async () => {
    const long = await request(app).post("/api/jobs").set(auth).send({ type: "run_agent", agent: "tour_builder", mode: "outline", repositoryId, goal: "a".repeat(801) });
    expect(long.status).toBe(400);
    expect(long.body.error).toMatch(/Describe the video in 1 to 800 characters/);
    const fine = await request(app).post("/api/jobs").set(auth).send({ type: "run_agent", agent: "tour_builder", mode: "outline", repositoryId, goal: "a".repeat(700) });
    expect(fine.body.error ?? "").not.toMatch(/Describe the video/);
  });
  it("lets an outline ask for a length, and nothing else may", async () => {
    const outline = await request(app).post("/api/jobs").set(auth).send({ type: "run_agent", agent: "tour_builder", mode: "outline", repositoryId, goal: "A short video", seconds: 30 });
    expect(outline.body.error ?? "").not.toMatch(/whole number of seconds/);
    const scene = await request(app).post("/api/jobs").set(auth).send({ type: "run_agent", agent: "tour_builder", mode: "scene", repositoryId, goal: "A video", outline: OUTLINE, index: 0, seconds: 30 });
    expect(scene.status).toBe(400);
    expect(scene.body.error).toMatch(/whole number of seconds/);
  });
  it("builds a scene only from an outline, and only a scene that is in it", async () => {
    const send = (extra) => request(app).post("/api/jobs").set(auth).send({ type: "run_agent", agent: "tour_builder", mode: "scene", repositoryId, goal: "A video", ...extra });
    expect((await send({ index: 0 })).body.error).toMatch(/outline of the video is missing/);
    expect((await send({ outline: { title: "x", scenes: [] }, index: 0 })).body.error).toMatch(/outline of the video is missing/);
    expect((await send({ outline: OUTLINE, index: 3 })).body.error).toMatch(/scene that is in the outline/);
    expect((await send({ outline: OUTLINE, index: -1 })).body.error).toMatch(/scene that is in the outline/);
    expect((await send({ outline: OUTLINE, index: "0" })).body.error).toMatch(/scene that is in the outline/);
    const huge = { ...OUTLINE, scenes: OUTLINE.scenes.map((scene) => ({ ...scene, purpose: "p".repeat(9000) })) };
    // Refused either by the server's own body limit or by the outline size check; both are a refusal.
    const refused = await send({ outline: huge, index: 0 });
    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect(refused.status).toBeLessThan(500);
    expect((await send({ outline: OUTLINE, index: 0 })).body.error ?? "").not.toMatch(/outline|scene that is in/);
  });
  it("refuses an outline sent with any other kind of run", async () => {
    const r = await request(app).post("/api/jobs").set(auth).send({ type: "run_agent", agent: "tour_builder", mode: "storyboard", repositoryId, goal: "A video", outline: OUTLINE, index: 0 });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/only sent to build a scene/);
  });
  it("lets a storyboard ask for 10 seconds (the request goes on to the database)", async () => {
    const r = await request(app).post("/api/jobs").set(auth).send({ type: "run_agent", agent: "tour_builder", mode: "storyboard", repositoryId, goal: "A short video", seconds: 10 });
    expect(r.body.error ?? "").not.toMatch(/whole number of seconds/);
  });  it.each([undefined, "", "not-a-uuid", 7, "../../x"])("rejects an export of the tour %s", async (tourId) => {
    const r = await request(app).post("/api/jobs").set(auth).send({ type: "export_video", tourId });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/Choose one of your tours/);
  });
  it("knows export_video as a kind of job (it goes on to look the tour up)", async () => {
    const r = await request(app).post("/api/jobs").set(auth).send({ type: "export_video", tourId: "11111111-1111-4111-8111-111111111111" });
    expect(r.body.error ?? "").not.toMatch(/isn.t supported/);
  });
  it("answers an export download for an address that is not an id with not found", async () => {
    const r = await request(app).get("/api/exports/not-an-id/url").set(auth);
    expect(r.status).toBe(404);
  });
  it.each(["", "   ", undefined, 7, "a".repeat(501)])("rejects the chat question %s", async (goal) => {
    const r = await request(app).post("/api/jobs").set(auth).send({ type: "run_agent", agent: "tour_builder", mode: "chat", repositoryId, goal });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/1 to 500/);
  });
  it("accepts chat as a run mode (a 500 character question goes on to the database)", async () => {
    const r = await request(app).post("/api/jobs").set(auth).send({ type: "run_agent", agent: "tour_builder", mode: "chat", repositoryId, goal: "How does an upload get cleaned?" });
    expect(r.body.error ?? "").not.toMatch(/run isn.t supported/);
  });
  it.each(["video", "diagram", "storyboards", 5, null])("rejects the run mode %s", async (mode) => {
    const r = await request(app).post("/api/jobs").set(auth).send({ type: "run_agent", agent: "tour_builder", mode, repositoryId, goal: "x" });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/run isn.t supported/);
  });
  it.each(["", "   ", undefined, 7, "a".repeat(501)])("rejects the goal %s", async (goal) => {
    const r = await request(app).post("/api/jobs").set(auth).send({ type: "run_agent", agent: "tour_builder", repositoryId, goal });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/1 to 500/);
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
describe("GET /api/snapshots/:id/image", () => {
  it("needs a signed-in user", async () => {
    await request(app).get("/api/snapshots/00000000-0000-4000-8000-000000000000/image?path=a.png").expect(401);
  });

  it("rejects a bad snapshot id or an empty path before touching anything", async () => {
    const auth = { Authorization: `Bearer ${token}` };
    await request(app).get("/api/snapshots/not-a-uuid/image?path=a.png").set(auth).expect(400);
    await request(app).get("/api/snapshots/00000000-0000-4000-8000-000000000000/image").set(auth).expect(400);
  });
});

describe("image helpers", () => {
  it("accepts only the four raster types, by extension and by bytes", () => {
    expect(imageMimeForPath("docs/a.PNG")).toBe("image/png");
    expect(imageMimeForPath("a.jpeg")).toBe("image/jpeg");
    expect(imageMimeForPath("logo.svg")).toBeNull();
    expect(imageMimeForPath("README")).toBeNull();
    expect(detectImageMime(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe("image/png");
    expect(detectImageMime(Buffer.from("<svg onload=alert(1)>"))).toBeNull();
    expect(detectImageMime(Buffer.from("GIF89a....", "latin1"))).toBe("image/gif");
    expect(detectImageMime(Buffer.from("not an image"))).toBeNull();
  });
});
describe("POST /api/jobs for a transcript", () => {
  const start = (body) => request(app).post("/api/jobs").set("Authorization", `Bearer ${token}`).send({ type: "transcribe_scene", ...body });
  it("needs a signed-in user", async () => {
    await request(app).post("/api/jobs").send({ type: "transcribe_scene", recordingId: "00000000-0000-4000-8000-000000000000" }).expect(401);
  });
  it.each([[undefined], ["nope"], [5], ["../x"], [""]])("rejects the recording id %s", async (recordingId) => {
    const response = await start({ recordingId });
    expect(response.status).toBe(400);
    expect(response.body.error).toMatch(/saved recording/);
  });
});
describe("POST /api/jobs to design a scene", () => {
  const start = (body) => request(app).post("/api/jobs").set("Authorization", `Bearer ${token}`).send({ type: "write_scene_code", ...body });
  it("needs a signed-in user", async () => {
    await request(app).post("/api/jobs").send({ type: "write_scene_code", tourId: "00000000-0000-4000-8000-000000000000", sceneKey: "scene-1" }).expect(401);
  });
  const real = { tourId: "00000000-0000-4000-8000-000000000000", sceneKey: "scene-1" };
  it.each([[5, /written as text/], [{}, /written as text/], ["   ", /Write what should change/], ["", /Write what should change/], ["x".repeat(301), /Keep the change to 300/]])("rejects the change %j before touching anything", async (change, message) => {
    const response = await start({ ...real, change });
    expect(response.status).toBe(400);
    expect(response.body.error).toMatch(message);
  });
  it.each([[undefined, "scene-1"], ["nope", "scene-1"], ["00000000-0000-4000-8000-000000000000", undefined], ["00000000-0000-4000-8000-000000000000", "../x"], ["00000000-0000-4000-8000-000000000000", ""]])("rejects the tour %s and scene %s", async (tourId, sceneKey) => {
    const response = await start({ tourId, sceneKey });
    expect(response.status).toBe(400);
    expect(response.body.error).toMatch(/scene of one of your tours/);
  });
});
describe("the limit of designed scenes", () => {
  it("is the same in the API as in the tour format", async () => {
    const { readFileSync } = await import("node:fs");
    const { TOUR_LIMITS } = await import("../../shared/tour-schema.js");
    const source = readFileSync(new URL("../src/routes/jobs.routes.js", import.meta.url), "utf8");
    expect(Number(/const MAX_DESIGNED_SCENES = (\d+);/.exec(source)?.[1])).toBe(TOUR_LIMITS.maxCompositions);
  });
});
describe("the limit of a change request", () => {
  it("is the same in the API as in the shared rules", async () => {
    const { readFileSync } = await import("node:fs");
    const { MAX_CHANGE_CHARS } = await import("../../shared/scene-code.js");
    const source = readFileSync(new URL("../src/routes/jobs.routes.js", import.meta.url), "utf8");
    expect(Number(/const MAX_CHANGE_CHARS = (\d+);/.exec(source)?.[1])).toBe(MAX_CHANGE_CHARS);
  });
});

describe("POST /api/jobs delete_account", () => {
  const auth = { Authorization: `Bearer ${token}` };
  it.each([undefined, "", "delete", "DELETE MY ACCOUNT please", 1])("needs the typed phrase, not %s", async (confirm) => {
    const r = await request(app).post("/api/jobs").set(auth).send({ type: "delete_account", confirm });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/Type DELETE MY ACCOUNT/);
  });
  it("needs a signed-in user", async () => {
    const r = await request(app).post("/api/jobs").send({ type: "delete_account", confirm: "DELETE MY ACCOUNT" });
    expect(r.status).toBe(401);
  });
  it("is a kind of job (with the phrase it goes on to the database)", async () => {
    const r = await request(app).post("/api/jobs").set(auth).send({ type: "delete_account", confirm: "DELETE MY ACCOUNT" });
    expect(r.body.error ?? "").not.toMatch(/isn.t supported|Type DELETE/);
  });
});

describe("POST /api/jobs story run", () => {
  const auth = { Authorization: `Bearer ${token}` };
  const base = { type: "run_agent", agent: "tour_builder", mode: "story", repositoryId: "11111111-1111-4111-8111-111111111111", goal: "Write the script of my story" };
  it.each([undefined, {}, { answers: {}, audience: "family" }, { answers: { who: "x" }, audience: "nobody" }, { answers: { who: "x".repeat(601) }, audience: "family" }, { answers: ["x"], audience: "family" }])("refuses the story %#", async (story) => {
    const r = await request(app).post("/api/jobs").set(auth).send({ ...base, story });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/Answer the questions first/);
  });
  it("lets a well shaped story through to the database", async () => {
    const r = await request(app).post("/api/jobs").set(auth).send({ ...base, story: { answers: { who: "My sister." }, audience: "family" } });
    expect(r.body.error ?? "").not.toMatch(/Answer the questions|isn.t supported/);
  });
});