// Development only: the app with an in-memory backend (harness/fake-backend.js) in place of the real client, so the real pages can be drawn
// in a browser and checked without the backend. Start with:   $env:PORT=5198; npx vite --config vite.audit.config.js
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { defineConfig, mergeConfig } from "vite";
import base from "./vite.config.js";

const here = dirname(fileURLToPath(import.meta.url));
const real = resolve(here, "src/lib/backend.js").replace(/\\/g, "/");
const fake = resolve(here, "harness/fake-backend.js");
const swapBackend = {
  name: "audit-fake-backend",
  enforce: "pre",
  async resolveId(source, importer, options) {
    if (!/backend\.js$/.test(source)) return null;
    const found = await this.resolve(source, importer, { ...options, skipSelf: true });
    return found && found.id.replace(/\\/g, "/") === real ? fake : null;
  },
};
// The public routes a visitor's player calls, answered here so the whole player path can be tested: the address of a picture, and the picture
// itself (a solid colour, so a test can see it). The real routes are in backend/src/routes/public.routes.js.
const PIXEL_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const publicRoutes = {
  name: "audit-public-routes",
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      const url = request.url ?? "";
      if (/^\/api\/public\/tours\/[0-9a-f]{12}\/recordings\/[0-9a-f-]{36}\/url/.test(url)) {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ direct: false, kind: "image", url: "/audit/picture.png" }));
        return;
      }
      // A published version with a video file (the slug is the one the fake backend publishes as "cccccccccccc"); every other link has none.
      if (/^\/api\/public\/tours\/cccccccccccc\/video(?:\?|$)/.test(url)) {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ version: 1, size_bytes: 2450, url: "/audit/video.mp4", direct: false }));
        return;
      }
      if (/^\/api\/public\/tours\/[0-9a-f]{12}\/video(?:\?|$)/.test(url)) {
        response.statusCode = 404;
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ error: "The video file isn't ready yet." }));
        return;
      }
      if (url.startsWith("/audit/video.mp4")) {
        const file = readFileSync(resolve(here, "harness/audit-video.mp4"));
        response.setHeader("content-type", "video/mp4");
        response.setHeader("content-length", file.length);
        response.end(file);
        return;
      }
      if (url.startsWith("/audit/picture.png")) {
        response.setHeader("content-type", "image/png");
        response.end(PIXEL_PNG);
        return;
      }
      next();
    });
  },
};
export default mergeConfig(base, defineConfig({ plugins: [swapBackend, publicRoutes] }));
