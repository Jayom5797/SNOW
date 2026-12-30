import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// `aws amplifygen3 local run` passes PORT and trusts only that origin, so the
// dev server must listen on it. Plain `npm run dev` falls back to 5173.
const port = Number(process.env.PORT) || 5173;
const apiPort = Number(process.env.API_PORT) || 5000;
// The background blur runs in the browser with MediaPipe. Its two WebAssembly files are 18 MB, so they are copied from the
// package into public/mediapipe/wasm when the dev server or a build starts, and are not kept in git. The small model file
// (public/mediapipe/selfie_segmenter_landscape.tflite) is kept in git. Everything is served from our own site.
function mediapipeFiles() {
  const copy = () => {
    const from = [new URL("../node_modules/@mediapipe/tasks-vision/wasm/", import.meta.url), new URL("./node_modules/@mediapipe/tasks-vision/wasm/", import.meta.url)].map((url) => fileURLToPath(url)).find((dir) => existsSync(dir));
    if (!from) return;
    const to = fileURLToPath(new URL("./public/mediapipe/wasm/", import.meta.url));
    mkdirSync(to, { recursive: true });
    for (const name of readdirSync(from)) {
      const target = `${to}${name}`;
      if (!existsSync(target) || statSync(target).size !== statSync(`${from}${name}`).size) copyFileSync(`${from}${name}`, target);
    }
  };
  return { name: "snow-mediapipe-files", buildStart: copy, configureServer: copy };
}

export default defineConfig({
  plugins: [react(), mediapipeFiles()],
  // Only the backend URL and the publishable key reach browser code. Both are
  // public by design; nothing that bypasses row-level security goes here.
  define: {
    "import.meta.env.SNOW_BUILD_TIME": JSON.stringify(new Date().toISOString()),
    "import.meta.env.AMPLIFY_BACKEND_URL": JSON.stringify(process.env.AMPLIFY_BACKEND_URL ?? ""),
    "import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY": JSON.stringify(
      process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? ""
    ),
  },
  server: {
    // The shared folder sits next to this one.
    fs: { allow: [".."] },
    port,
    strictPort: true,
    proxy: {
      "/api": {
        target: `http://127.0.0.1:${apiPort}`,
        changeOrigin: true,
      },
    },
  },
  test: {
    environment: "node",
    // The shared tour format lives outside this folder and is tested with it.
    include: ["src/**/*.test.{js,jsx}", "../shared/**/*.test.js"],
  },
});
