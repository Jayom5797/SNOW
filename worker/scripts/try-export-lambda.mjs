// Dev tool: a REAL export of a tour with a designed scene through the DEPLOYED exporter (task 50). It makes a temporary user with a tour whose first scene
// is a designed scene (the real code Kimi wrote earlier, so this run spends no model credit) and a plain second scene, signs in on the preview site,
// presses Export in the studio, waits for the exporter Lambda, downloads the MP4 from real storage and looks INSIDE it with ffmpeg: its size, its length,
// and the pixels of three frames. Then it deletes the user. The exporter costs a few cents of Lambda time.
//   AWS_PROFILE=snow node worker/scripts/try-export-lambda.mjs <site-url> <backend-url> <bucket> [out-dir]
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";
import { createDataClient, must } from "../src/data.js";
import { decodeCode, encodeCode } from "../../shared/code-text.js";

const [site, backendUrl, bucket, outArg = "../video/spike/runs/export-lambda"] = process.argv.slice(2);
if (!site?.startsWith("https://") || !backendUrl?.startsWith("https://") || !bucket) throw new Error("Usage: node worker/scripts/try-export-lambda.mjs <site url> <backend url> <bucket> [out dir]");
if (new URL(site).hostname === "snow.amplify.app") throw new Error("Refusing to run against production.");
process.env.AWS_REGION ??= "us-east-1";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const { PNG } = await import("../../exporter/node_modules/pngjs/lib/png.js");
const { transform } = await import(new URL("../../exporter/node_modules/esbuild/lib/main.js", import.meta.url).href);
const out = resolve(outArg);
mkdirSync(out, { recursive: true });
const chromePath = [process.env.CHROME_PATH, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe", "/usr/bin/google-chrome"].find((candidate) => candidate && existsSync(candidate));
if (!chromePath) throw new Error("Chrome was not found. Set CHROME_PATH to its executable.");
const admin = createServerAdmin({ baseUrl: `${backendUrl}/auth`, awsCredentialsProvider: fromNodeProviderChain() });
const client = createDataClient(backendUrl);
const s3 = new S3Client({ region: "us-east-1" });
const started = Date.now();
const since = () => `${((Date.now() - started) / 1000).toFixed(0).padStart(4)} s`;
const results = [];
const check = (name, pass, detail = "") => {
  results.push({ name, pass });
  console.log(`${since()}  ${pass ? "PASS" : "FAIL"}  ${name}${detail && !pass ? `  (${String(detail).slice(0, 300)})` : ""}`);
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const text = (t, y, extra = {}) => ({ key: `t${y}`, kind: "text", text: t, x: 1000, y, w: 6000, size: "medium", style: "plain", ...extra });
const run = (command, args) => spawnSync(command, args, { encoding: "utf8" });
let userId;
let browser;
try {
  // ---- the real designed scene, compiled and stored the way the worker stores it ---------------------------------------------------------------
  const saved = join(resolve("../video/spike/runs/try-design-lambda"));
  const rawSource = readFileSync(join(saved, "Scene.tsx"), "utf8").trim();
  const source = (() => { try { return decodeCode(rawSource); } catch { return rawSource; } })();
  const { code: js } = await transform(source, { loader: "tsx", format: "cjs", jsx: "automatic", target: "es2022", logLevel: "silent" });
  const facts = JSON.parse(readFileSync(join(saved, "composition.json"), "utf8")).facts;

  const email = `export-lambda-${Date.now()}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const created = await admin.createUser({ email, password, name: "Export lambda", data: { emailVerified: true } });
  if (created.error) throw new Error(`createUser: ${created.error.message}`);
  userId = (created.data.user ?? created.data).id;
  const picture = new PNG({ width: 354, height: 442 });
  for (let i = 0; i < picture.data.length; i += 4) [picture.data[i], picture.data[i + 1], picture.data[i + 2], picture.data[i + 3]] = [200, 40, 160, 255];
  const bytes = PNG.sync.write(picture);
  const assetId = randomUUID();
  await s3.send(new PutObjectCommand({ Bucket: bucket, Key: `recordings/${userId}/${assetId}`, Body: bytes, ContentType: "image/png" }));
  const repo = must(await client.from("repositories").insert({ owner_id: userId, github_owner: "trial", github_name: `export-${Date.now()}` }).select("id").single(), "repo");
  const snap = must(await client.from("snapshots").insert({ repository_id: repo.id, owner_id: userId, commit_sha: "e".repeat(40), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const tour = must(await client.from("tours").insert({ owner_id: userId, repository_id: repo.id, title: "Export trial" }).select("id").single(), "tour");
  must(await client.from("recordings").insert({ id: assetId, owner_id: userId, tour_id: tour.id, scene_key: "scene-1", kind: "image", mime: "image/png", status: "ready", size_bytes: bytes.length, duration_ms: 0 }), "picture row");
  const designed = {
    key: "scene-1",
    title: "A brain MRI answer",
    notes: "",
    recording: null,
    diagram_id: null,
    highlights: [],
    duration_ms: 10000,
    layers: [text("SIMPLE VERSION OF THE SCENE", 500, { size: "large" }), { key: "p1", kind: "image", asset: assetId, alt: "A sample scan", x: 600, y: 2000, w: 3400 }],
    composition: { source: encodeCode(source), js: encodeCode(js), facts, pictures: { picture: { asset: assetId, aspect: 0.8009 } }, model: "saved from an earlier real run" },
  };
  const plain = { key: "scene-2", title: "A plain scene", notes: "", recording: null, diagram_id: null, highlights: [], duration_ms: 3000, layers: [text("PLAIN SECOND SCENE", 4000, { size: "large" })] };
  must(await client.from("tour_drafts").insert({ tour_id: tour.id, owner_id: userId, snapshot_id: snap.id, content: { schema: 2, scenes: [designed, plain] } }), "draft");

  // ---- the real studio: Export -> Publish and export -> wait -> Download ------------------------------------------------------------------------------
  browser = await chromium.launch({ executablePath: chromePath, headless: true });
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true });
  await context.addInitScript(() => {
    if (window.top !== window) return;
    window.localStorage.setItem("snow.onboarding", JSON.stringify({ status: "dismissed", index: 0, offered: true }));
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) errors.push(message.text());
  });
  await page.goto(`${site}/signin`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard");
  await page.goto(`${site}/tours/${tour.id}?scene=scene-1`);
  await page.getByTestId("studio-stage").waitFor({ timeout: 60000 });
  await page.getByRole("button", { name: /^Export/ }).first().click();
  await page.getByTestId("export-dialog").waitFor({ timeout: 30000 });
  check("The export dialog opens", true);
  await page.getByTestId("export-start").click();
  const asked = Date.now();
  let phase = "waiting";
  while (Date.now() - asked < 17 * 60 * 1000) {
    if (await page.getByTestId("export-done").isVisible().catch(() => false)) { phase = "done"; break; }
    if (await page.getByTestId("export-failed").isVisible().catch(() => false)) { phase = "failed"; break; }
    await sleep(4000);
  }
  const failureText = phase === "failed" ? await page.getByTestId("export-failed").innerText().catch(() => "") : "";
  const jobRow = must(await client.from("jobs").select("id,status,message,error,result,started_at,finished_at,created_at").eq("type", "export_video").eq("owner_id", userId).order("created_at", { ascending: false }).limit(1).single(), "export job");
  console.log(`        job ${jobRow.id}: ${jobRow.status} (${jobRow.message ?? ""})${jobRow.error ? ` error: ${jobRow.error}` : ""}`);
  check("The exporter finished the video", phase === "done" && jobRow.status === "succeeded", `${phase}: ${failureText} ${jobRow.error ?? ""}`);
  if (phase !== "done") throw new Error(`The export did not finish: ${phase}`);
  const took = jobRow.started_at && jobRow.finished_at ? (new Date(jobRow.finished_at) - new Date(jobRow.started_at)) / 1000 : null;
  console.log(`        the exporter ran for ${took?.toFixed(0)} s, the file is ${jobRow.result?.size_bytes} bytes, ${JSON.stringify({ ...jobRow.result, key: undefined })}`);

  // ---- download the MP4 from real storage ----------------------------------------------------------------------------------------------------------
  const key = jobRow.result.key;
  check("The video is stored under exports/ for this user", key.startsWith(`exports/${userId}/`), key);
  const object = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  const file = join(out, "export.mp4");
  writeFileSync(file, Buffer.from(await object.Body.transformToByteArray()));
  console.log(`        downloaded ${statSync(file).size} bytes to ${file}`);
  // The same through the page's Download button.
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }).catch(() => null), page.getByTestId("export-download").click()]);
  check("The Download MP4 button gives a file", Boolean(download), "no download event");

  // ---- look inside the video ------------------------------------------------------------------------------------------------------------------------------
  const probe = run("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name,width,height,r_frame_rate,nb_frames:format=duration,size", "-of", "json", file]);
  const info = JSON.parse(probe.stdout || "{}");
  const stream = info.streams?.find((item) => item.codec_name) ?? {};
  const duration = Number(info.format?.duration);
  check("It is an H.264 video, 1280 x 720", stream.codec_name === "h264" && stream.width === 1280 && stream.height === 720, JSON.stringify(stream));
  check("Its length is the tour's length: 13 seconds, give or take a second", Math.abs(duration - 13) < 1.2, `${duration}s`);
  const frameAt = (t, name) => {
    const target = join(out, `${name}.png`);
    run("ffmpeg", ["-y", "-v", "error", "-ss", String(t), "-i", file, "-frames:v", "1", target]);
    return existsSync(target) ? PNG.sync.read(readFileSync(target)) : null;
  };
  const share = (image, test) => {
    let n = 0;
    for (let i = 0; i < image.data.length; i += 4) if (test(image.data[i], image.data[i + 1], image.data[i + 2])) n += 1;
    return n / (image.width * image.height);
  };
  const isPicture = (r, g, b) => r > 150 && g < 90 && b > 110;
  const isCyan = (r, g, b) => b > 150 && r < 150 && g > 120;
  const early = frameAt(1.5, "frame-1.5s");
  const middle = frameAt(8.5, "frame-8.5s");
  const last = frameAt(12, "frame-12s");
  check("The frames could be read from the video", Boolean(early && middle && last));
  check("The designed scene's picture is drawn in the video (the creator's own colour)", share(middle, isPicture) > 0.03, `${(share(middle, isPicture) * 100).toFixed(2)}%`);
  check("The designed scene's figure and headline are drawn (cyan figure, light text)", share(middle, isCyan) > 0.004, `${(share(middle, isCyan) * 100).toFixed(2)}%`);
  check("The scene is not the simple version (it has no big plain-text-only look: the picture is in the picture's place)", share(middle, isPicture) > share(last, isPicture) + 0.02);
  check("The second scene is the plain one: no picture", share(last, isPicture) < 0.002, `${(share(last, isPicture) * 100).toFixed(2)}%`);
  check("The scene animates: the first frames differ from the settled one", share(early, isPicture) !== share(middle, isPicture) || share(early, isCyan) !== share(middle, isCyan));
  check("The browser showed no errors", errors.length === 0, errors.slice(0, 2).join(" | "));
  const audio = run("ffprobe", ["-v", "error", "-select_streams", "a", "-show_entries", "stream=codec_name", "-of", "csv=p=0", file]);
  console.log(`        audio track: ${audio.stdout.trim() || "none (the tour has no narration)"}`);
} finally {
  await browser?.close();
  if (userId) await admin.deleteUser({ userId });
  console.log("cleaned up the temporary user");
}
const failed = results.filter((result) => !result.pass).length;
console.log(`\n${results.length - failed} of ${results.length} checks passed. The video and three frames are in ${out}`);
process.exit(failed ? 1 : 0);
