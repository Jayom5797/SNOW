import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// `aws amplifygen3 local run` passes PORT and trusts only that origin, so the
// dev server must listen on it. Plain `npm run dev` falls back to 5173.
const port = Number(process.env.PORT) || 5173;
const apiPort = Number(process.env.API_PORT) || 5000;

export default defineConfig({
  plugins: [react()],
  // Only the backend URL and the publishable key reach browser code. Both are
  // public by design; nothing that bypasses row-level security goes here.
  define: {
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
