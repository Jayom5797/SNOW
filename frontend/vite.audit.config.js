// Development only: the app with an in-memory backend (harness/fake-backend.js) in place of the real client, so the real pages can be drawn
// in a browser and checked without the backend. Start with:   $env:PORT=5198; npx vite --config vite.audit.config.js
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
export default mergeConfig(base, defineConfig({ plugins: [swapBackend] }));
