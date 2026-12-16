// Development tool: draws a made-up published tour through the real exporter code (remotion.mjs) on this computer, with no database
// and no S3. It checks the whole path: published content -> video input -> prepared code colours -> Remotion render -> MP4.
//   1. cd video; npx remotion bundle src/entry.ts --out-dir=out/bundle
//   2. cd video; npx esbuild src/node.ts --bundle --platform=node --format=esm --external:@code-hike/lighter --outfile=../exporter/src/video-node.mjs
//   3. cd exporter; node scripts/try-remotion.mjs [audio file] [chrome path]
import { createServer } from "node:http";
import { createReadStream, existsSync } from "node:fs";
import { resolve } from "node:path";
import { renderWithRemotion } from "../src/remotion.mjs";

const audio = resolve(process.argv[2] ?? "../rough/speech-sample.wav");
const chrome = process.argv[3] ?? ["C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "/usr/bin/google-chrome"].find((p) => existsSync(p));
// On a developer's computer Remotion is pointed at the installed Chrome; in the image it uses its own Chrome Headless Shell.
if (chrome) process.env.REMOTION_BROWSER_EXECUTABLE ??= chrome;
const OWNER = "owner-1";
const REC = "11111111-1111-4111-8111-111111111111";
const server = createServer((request, response) => {
  response.writeHead(200, { "Content-Type": "audio/wav", "Access-Control-Allow-Origin": "*" });
  createReadStream(audio).pipe(response);
}).listen(0);
const port = server.address().port;
const code = ["def import_report(path):", "    rows = read_csv(path)", "    return rows", "", "def find_outliers(rows):", "    return [r for r in rows if r > 3]"].join("\n");
const content = {
  tour: {
    transition: { type: process.env.TRANSITION ?? "fade", ms: 500 },
    // FX=1 turns the motion and finishing effects on (the same ones the studio offers).
    ...(process.env.FX ? { fx: { backdrop: "aurora", vignette: true, grain: true, glow: true, leaks: true, breathe: true, ...(process.env.FX === "blur" ? { motion_blur: "light" } : {}) } } : {}),
    caption_style: "karaoke",
    scenes: [
      { key: "a", title: "Narrated", diagram_id: "d1", recording: { id: REC, duration_ms: 10800 }, highlights: [{ at_ms: 1000, nodes: ["n1"], edges: [] }, { at_ms: 4000, nodes: ["n2"], edges: ["e1"] }] },
      { key: "b", title: "Code", duration_ms: 5000, code: [{ path: "app/a.py", language: "python", label: "import_report", start_line: 1, text: code, focus_from: 1, focus_to: 3 }, { path: "app/a.py", language: "python", label: "find_outliers", start_line: 1, text: code, focus_from: 5, focus_to: 6 }] },
    ],
  },
  diagrams: { d1: { content: { nodes: [{ key: "n1", label: "Read the file", x: 0, y: 0, references: [{ path: "app/a.py", start_line: 1, end_line: 2 }] }, { key: "n2", label: "Find odd rows", x: 300, y: 0, references: [] }], edges: [{ key: "e1", from: "n1", to: "n2" }] } } },
  transcripts: { [REC]: [{ text: "This is a sample of speech for the export test.", start_ms: 500, end_ms: 4500 }] },
  recordings: { [REC]: { duration_ms: 10800, kind: "audio" } },
};
const client = {
  rpc: async () => ({ data: { title: "Try", content }, error: null }),
  from: () => ({ select: () => ({ in: async () => ({ data: [{ id: REC, owner_id: OWNER, kind: "audio" }], error: null }) }) }),
};
const storage = { hasBucket: true, presignGet: async () => `http://localhost:${port}/a.wav` };
const out = resolve("../video/out/try-remotion.mp4");
try {
  const summary = await renderWithRemotion({ client, storage, slug: "0123456789ab", ownerId: OWNER, out, concurrency: 2, onProgress: (p) => process.stdout.write(`\r${p.done}/${p.total}`), log: console.log });
  console.log("\n", summary, out);
} finally {
  server.close();
}
