import request from "supertest";
import { describe, expect, it } from "vitest";
import app from "../src/app.js";
import { MAX_BYTES } from "../src/routes/recordings.routes.js";

// Validation runs before any database call, so a made-up address is enough.
process.env.AMPLIFY_BACKEND_URL = "http://127.0.0.1:9";
process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY = "test-key";
const token = "a".repeat(40);
const TOUR = "00000000-0000-4000-8000-000000000000";
const start = (body) => request(app).post("/api/recordings").set("Authorization", `Bearer ${token}`).send(body);
const good = { tourId: TOUR, sceneKey: "scene-1", kind: "audio", mime: "audio/webm", size: 1000 };

describe("recordings need a signed-in user", () => {
  it.each([
    ["post", "/api/recordings"],
    ["post", `/api/recordings/${TOUR}/complete`],
    ["get", `/api/recordings/${TOUR}/url`],
    ["get", `/api/recordings/${TOUR}/media`],
    ["delete", `/api/recordings/${TOUR}`],
    ["put", `/api/recordings/${TOUR}/local-upload`],
  ])("%s %s", async (method, path) => {
    await request(app)[method](path).expect(401);
  });
});

describe("POST /api/recordings", () => {
  it.each([
    [{ ...good, tourId: "nope" }],
    [{ ...good, tourId: undefined }],
    [{ ...good, sceneKey: "Bad Key" }],
    [{ ...good, sceneKey: "../x" }],
  ])("rejects a bad tour or scene %#", async (body) => {
    const response = await start(body);
    expect(response.status).toBe(400);
    expect(response.body.error).toMatch(/Choose a scene/);
  });

  it.each([
    [{ ...good, kind: "film" }],
    [{ ...good, mime: "video/webm" }],
    [{ ...good, mime: "audio/mpeg" }],
    [{ ...good, kind: "video", mime: "audio/webm" }],
    [{ ...good, mime: "audio/webm;codecs=opus" }],
  ])("rejects an unsupported or mismatched format %#", async (body) => {
    const response = await start(body);
    expect(response.status).toBe(400);
    expect(response.body.error).toMatch(/format isn't supported/);
  });

  it.each([[0], [-5], [1.5], ["10"], [undefined]])("rejects the size %s", async (size) => {
    const response = await start({ ...good, size });
    expect(response.status).toBe(400);
    expect(response.body.error).toMatch(/empty/);
  });

  it("refuses a recording over the limit for its kind", async () => {
    const audio = await start({ ...good, size: MAX_BYTES.audio + 1 });
    expect(audio.status).toBe(413);
    const video = await start({ ...good, kind: "video", mime: "video/webm", size: MAX_BYTES.video + 1 });
    expect(video.status).toBe(413);
    expect(video.body.error).toMatch(/turn the camera off/);
  });
});

describe("the other recording routes", () => {
  it("answer 404 for an id that is not a uuid, before touching the database", async () => {
    for (const [method, path] of [["post", "/api/recordings/nope/complete"], ["get", "/api/recordings/nope/url"], ["delete", "/api/recordings/nope"]]) {
      const response = await request(app)[method](path).set("Authorization", `Bearer ${token}`).send({ duration_ms: 1000 });
      expect(response.status, `${method} ${path}`).toBe(404);
    }
  });
});
