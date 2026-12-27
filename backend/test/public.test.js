import request from "supertest";
import { describe, expect, it } from "vitest";
import app from "../src/app.js";

// Validation runs before any database call, so a made-up address is enough.
process.env.AMPLIFY_BACKEND_URL = "http://127.0.0.1:9";
process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY = "test-key";
const SLUG = "0123456789ab";
const ID = "00000000-0000-4000-8000-000000000000";

describe("the public routes ask for no sign-in, and check what they are given", () => {
  it.each(["nope", "0123456789AB", "0123456789abc", "../../etc"])("answers 404 for the slug %s on a recording", async (slug) => {
    await request(app).get(`/api/public/tours/${encodeURIComponent(slug)}/recordings/${ID}/url`).expect(404);
  });
  it("answers 404 for a recording id that is not a uuid", async () => {
    await request(app).get(`/api/public/tours/${SLUG}/recordings/nope/url`).expect(404);
  });
  it.each([[""], [undefined]])("asks for a file when the path is %s", async (path) => {
    const response = await request(app).get(`/api/public/tours/${SLUG}/file`).query(path === undefined ? {} : { path });
    expect(response.status).toBe(400);
    expect(response.body.error).toMatch(/Choose a file/);
  });
  it("refuses a path that is far too long", async () => {
    await request(app).get(`/api/public/tours/${SLUG}/file`).query({ path: "a".repeat(1025) }).expect(400);
  });
  it("answers 400 for a malformed slug on the file route", async () => {
    await request(app).get("/api/public/tours/not-a-slug/file").query({ path: "a.py" }).expect(400);
  });
});

describe("the video a share link plays", () => {
  it.each(["nope", "0123456789AB", "0123456789abc", "../../etc"])("answers 404 for the slug %s", async (slug) => {
    await request(app).get(`/api/public/tours/${encodeURIComponent(slug)}/video`).expect(404);
  });
  it.each([["0", 404], ["abc", 404], ["-1", 404], ["1000000", 404], [undefined, 404]])("serves the local file only for a plain version number (%s)", async (version, status) => {
    const response = await request(app).get(`/api/public/tours/${SLUG}/video/media`).query(version === undefined ? {} : { v: version });
    expect(response.status).toBe(status);
  });
  it("answers 404 for a version that has no file (local storage, nothing there)", async () => {
    await request(app).get(`/api/public/tours/${SLUG}/video/media`).query({ v: 1 }).expect(404);
  });
});
describe("the public routes are rate limited", () => {
  it("answers 429 after too many requests from one address", async () => {
    let last = 200;
    for (let i = 0; i < 130; i += 1) {
      const response = await request(app).get("/api/public/tours/nope/recordings/nope/url").set("X-Forwarded-For", "203.0.113.77");
      last = response.status;
    }
    expect(last).toBe(429);
    const other = await request(app).get("/api/public/tours/nope/recordings/nope/url").set("X-Forwarded-For", "203.0.113.78");
    expect(other.status).toBe(404);
  });
});
