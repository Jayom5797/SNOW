import request from "supertest";
import { describe, expect, it } from "vitest";
import app from "../src/app.js";

describe("API", () => {
  it("returns backend health as JSON", async () => {
    const response = await request(app).get("/api/health").expect(200);

    expect(response.body).toMatchObject({
      status: "ok",
      service: "codetrail-api",
      version: "0.1.0",
    });
    expect(response.body).toHaveProperty("timestamp");
    expect(response.body.uptimeSeconds).toBeGreaterThanOrEqual(0);
  });

  it("serves the backend health page", async () => {
    const response = await request(app).get("/healthz").expect(200);

    expect(response.headers["content-type"]).toContain("text/html");
    expect(response.text).toContain("API health");
  });

  it("returns a JSON 404 for unknown API routes", async () => {
    const response = await request(app).get("/api/missing").expect(404);

    expect(response.body).toEqual({ error: "Route not found." });
  });
});