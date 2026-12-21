// Builds the page that runs a designed scene inside the editor's sandboxed iframe (task 50): one self-contained script (React, Remotion's
// Player, the kit and the host) and an HTML page with a Content-Security-Policy that allows no network and no outside script.
//
//   node video/scripts/build-sandbox.mjs [outputDir]      (default: frontend/public/scene-sandbox)
//
// The frontend's build runs this before Vite, so every deploy has the page. The output is generated and not kept in git.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..");
const out = resolve(process.argv[2] ?? join(root, "frontend", "public", "scene-sandbox"));
const { build } = createRequire(join(root, "package.json"))("esbuild");

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
await build({
  entryPoints: [join(root, "video", "src", "sandbox", "runtime.tsx")],
  outfile: join(out, "scene-sandbox.js"),
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2022",
  jsx: "automatic",
  minify: true,
  legalComments: "none",
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "warning",
});
// The fonts of the video, so a scene is drawn with the same type as the export. They are written into the page as data addresses: the iframe
// has an opaque origin (it is sandboxed), so fonts fetched from the site would need CORS headers, which static hosting here cannot set.
const fontData = (file) => `data:font/woff2;base64,${readFileSync(join(root, "video", "public", "fonts", file)).toString("base64")}`;

// default-src 'none': nothing loads unless listed. Scripts and styles come from this page only; pictures come from the same site and from
// blob and data addresses (the editor hands pictures over as blob addresses it made itself); no connect-src, so no fetch, XHR, WebSocket or beacon.
const csp = ["default-src 'none'", "script-src 'self' 'unsafe-eval'", "style-src 'self' 'unsafe-inline'", "img-src 'self' blob: data:", "font-src data:", "media-src 'none'", "connect-src 'none'", "form-action 'none'", "frame-src 'none'", "object-src 'none'", "worker-src 'none'", "base-uri 'none'"].join("; ");
const fontFace = (family, file, weight) => `@font-face { font-family: "${family}"; src: url("${fontData(file)}") format("woff2"); font-weight: ${weight}; }`;
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Scene sandbox</title>
<style>
${fontFace("Inter Tight", "InterTight.woff2", "100 900")}
${fontFace("Roboto Mono", "RobotoMono-400.woff2", "400")}
${fontFace("Roboto Mono", "RobotoMono-700.woff2", "700")}
${fontFace("Cinzel", "Cinzel.woff2", "400 900")}
html, body, #root { margin: 0; width: 100%; height: 100%; background: #070b11; overflow: hidden; }
</style>
</head>
<body>
<div id="root"></div>
<script src="scene-sandbox.js"></script>
</body>
</html>
`;
writeFileSync(join(out, "index.html"), html);
const size = Math.round(readFileSync(join(out, "scene-sandbox.js")).length / 1024);
console.log(`Built the scene sandbox in ${out} (${size} KB of script)`);
