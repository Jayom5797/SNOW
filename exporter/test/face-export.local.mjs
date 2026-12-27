// Real-render test of the presenter's camera picture and the pointer and pen in the video, LOCAL only. It bundles the video package,
// makes a short camera clip (solid green, with sound), builds a published-style tour with a camera recording and a pointer, and renders
// stills with Remotion as the exporter does. It checks that the green picture is drawn in the layout asked for (corner, shape, mirror
// does not matter for a solid colour), that the pointer and a pen stroke are drawn at the right time and gone when they should be, and
// that an audio recording draws no face.
//
//   node exporter/test/face-export.local.mjs
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, createReadStream, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { PNG } from "pngjs";
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..");
const requireRoot = createRequire(join(root, "package.json"));
const { bundle } = requireRoot("@remotion/bundler");
const { renderStill, selectComposition } = requireRoot("@remotion/renderer");
const { build } = requireRoot("esbuild");
let passed = 0;
let failed = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : `  (${String(detail).slice(0, 400)})`}`);
  if (ok) passed += 1;
  else failed += 1;
};
const work = join(tmpdir(), `face-export-${process.pid}`);
mkdirSync(work, { recursive: true });
// A 6 second camera clip like the browser records (WebM, VP8 and Opus): solid green, a tone for sound.
const clip = join(work, "camera.webm");
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=0x00ff00:s=320x240:r=30:d=6", "-f", "lavfi", "-i", "sine=frequency=440:duration=6", "-c:v", "libvpx", "-c:a", "libopus", "-shortest", clip]);
const server = createServer((request, response) => {
  const size = statSync(clip).size;
  response.writeHead(200, { "content-type": "video/webm", "content-length": size, "access-control-allow-origin": "*" });
  createReadStream(clip).pipe(response);
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const clipUrl = `http://127.0.0.1:${server.address().port}/camera.webm`;
const nodeFile = join(root, "exporter", "src", "video-node.mjs");
await build({ entryPoints: [join(root, "video", "src", "node.ts")], bundle: true, platform: "node", format: "esm", external: ["@code-hike/lighter"], outfile: nodeFile, logLevel: "silent" });
const video = await import(pathToFileURL(nodeFile).href);
const serveUrl = await bundle({ entryPoint: join(root, "video", "src", "entry.ts"), publicDir: join(root, "video", "public") });
const content = (kind, presenter) => ({
  tour: {
    presenter,
    scenes: [
      { key: "s1", title: "Camera", recording: { id: "r1", duration_ms: 6000 }, layers: [{ key: "t", kind: "text", text: "Hello", size: "large", style: "plain", x: 1000, y: 4000, w: 8000 }] },
    ],
  },
  diagrams: {},
  transcripts: {},
  recordings: { r1: { duration_ms: 6000, kind } },
  annotations: {
    r1: {
      v: 1,
      events: [
        ["m", 1500, 2000, 8000], // the pointer, bottom left, seen at 2 s (500 ms after it moved) and gone by 3.5 s
        ["s", 1000, "#4cc9f0", [[0, 6000, 2000], [400, 9000, 2000]]], // a blue pen stroke along the top right, held 3.5 s after it ends
      ],
    },
  },
});
const urls = { voice: { r1: clipUrl }, pictures: {} };
async function still(kind, presenter, frame, name) {
  const input = video.publishedToInput({ title: "Face", content: content(kind, presenter) }, urls);
  const logs = [];
  const common = { serveUrl, inputProps: { video: video.resolveVideo(input, { fps: 30 }) }, logLevel: "error", onBrowserLog: (log) => logs.push(`${log.type}: ${String(log.text).slice(0, 200)}`), timeoutInMilliseconds: 90000 };
  const composition = await selectComposition({ ...common, id: "TourVideo" });
  const output = join(work, `${name}.png`);
  await renderStill({ ...common, composition, frame, output, imageFormat: "png" });
  return { image: PNG.sync.read(readFileSync(output)), logs };
}
// The share of pixels in a box (fractions of the picture) that pass a test.
const share = (image, [x0, y0, x1, y1], test) => {
  let n = 0;
  let total = 0;
  for (let y = Math.floor(y0 * image.height); y < Math.floor(y1 * image.height); y += 2)
    for (let x = Math.floor(x0 * image.width); x < Math.floor(x1 * image.width); x += 2) {
      const i = (y * image.width + x) * 4;
      total += 1;
      if (test(image.data[i], image.data[i + 1], image.data[i + 2])) n += 1;
    }
  return total ? n / total : 0;
};
const green = (r, g, b) => g > 180 && r < 90 && b < 90;
const red = (r, g, b) => r > 200 && g < 90 && b < 90;
const blue = (r, g, b) => b > 200 && r < 120 && g > 150;
const EVERYWHERE = [0, 0, 1, 1];
try {
  // The default layout: round, bottom right, medium (24 percent of the width).
  const corner = await still("video", { shape: "round", corner: "top-left", size: "medium", mirror: false }, 60, "corner");
  check("No browser errors while drawing", corner.logs.every((line) => !line.startsWith("error")), corner.logs.filter((line) => line.startsWith("error")).join(" | "));
  check("The camera picture is drawn in the top left corner", share(corner.image, [0.02, 0.03, 0.24, 0.40], green) > 0.3, `green ${(share(corner.image, [0.02, 0.03, 0.24, 0.40], green) * 100).toFixed(0)}%`);
  check("...and nowhere else", share(corner.image, [0.4, 0.4, 1, 1], green) < 0.01, `green elsewhere ${(share(corner.image, [0.4, 0.4, 1, 1], green) * 100).toFixed(1)}%`);
  check("It is round: the corners of its box are not green", share(corner.image, [0.014, 0.026, 0.03, 0.06], green) < 0.5 && share(corner.image, [0.1, 0.12, 0.16, 0.25], green) > 0.9);
  check("The pointer is drawn where it was recorded (bottom left)", share(corner.image, [0.18, 0.74, 0.22, 0.86], red) > 0.05, `red ${(share(corner.image, [0.18, 0.74, 0.22, 0.86], red) * 100).toFixed(1)}%`);
  check("The pen stroke is drawn (top right, blue)", share(corner.image, [0.6, 0.15, 0.92, 0.23], blue) > 0.02, `blue ${(share(corner.image, [0.6, 0.15, 0.92, 0.23], blue) * 100).toFixed(1)}%`);
  // A frame placed by hand, in the bottom right.
  const free = await still("video", { shape: "rectangle", corner: "bottom-right", size: "small", mirror: true, x: 6000, y: 5500, w: 3000 }, 60, "free");
  check("A frame placed by hand is drawn where it was put", share(free.image, [0.62, 0.58, 0.88, 0.76], green) > 0.8 && share(free.image, [0.02, 0.03, 0.24, 0.40], green) < 0.01);
  // Later in the scene the pointer has gone.
  const late = await still("video", { shape: "round", corner: "top-left", size: "medium", mirror: false }, 5 * 30, "late"); // 5 s: the video fades to black over its last 0.8 s
  check("The pointer is gone later in the scene", share(late.image, [0.18, 0.74, 0.22, 0.86], red) < 0.005);
  check("The camera is still there", share(late.image, [0.02, 0.03, 0.24, 0.40], green) > 0.3, `green ${(share(late.image, [0.02, 0.03, 0.24, 0.40], green) * 100).toFixed(0)}%`);
  // An audio recording has no picture.
  const audio = await still("audio", { shape: "round", corner: "top-left", size: "medium", mirror: false }, 60, "audio");
  check("An audio recording draws no camera picture", share(audio.image, EVERYWHERE, green) < 0.005, `green ${(share(audio.image, EVERYWHERE, green) * 100).toFixed(2)}%`);
  check("...but the pointer is still drawn", share(audio.image, [0.18, 0.74, 0.22, 0.86], red) > 0.05);
} finally {
  server.close();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed.`);
process.exit(failed ? 1 : 0);
