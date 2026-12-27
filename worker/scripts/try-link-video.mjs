// Dev tool: a REAL run of "the share link plays an MP4" through the DEPLOYED preview. It makes a temporary user with a tour whose first scene is
// a camera recording (a solid green clip with a tone) with a pointer, and a second scene that is a plain card. It signs in on the preview site,
// presses Publish in the studio (which starts the video for the link), waits for the exporter, asks the PUBLIC route for the video as a signed-out
// visitor, downloads it and looks inside: the camera picture is in its corner, the pointer is drawn, the sound is there. Then it opens the share
// page as a visitor and checks that it plays that file. The temporary user is deleted. The exporter costs a few cents of Lambda time.
//   AWS_PROFILE=snow node worker/scripts/try-link-video.mjs <site-url> <backend-url> <bucket> [out-dir]
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";
import { createDataClient, must } from "../src/data.js";
const [site, backendUrl, bucket, outArg = "../video/spike/runs/link-video"] = process.argv.slice(2);
if (!site?.startsWith("https://") || !backendUrl?.startsWith("https://") || !bucket) throw new Error("Usage: node worker/scripts/try-link-video.mjs <site url> <backend url> <bucket> [out dir]");
if (new URL(site).hostname === "snow.amplify.app") throw new Error("Refusing to run against production.");
process.env.AWS_REGION ??= "us-east-1";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const { PNG } = await import("../../exporter/node_modules/pngjs/lib/png.js");
const out = resolve(outArg);
mkdirSync(out, { recursive: true });
const chromePath = [process.env.CHROME_PATH, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe", "/usr/bin/google-chrome"].find((path) => path && existsSync(path));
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
const run = (command, args) => spawnSync(command, args, { encoding: "utf8" });
let userId;
let browser;
try {
  // A 4 second camera clip like the browser records it (WebM, VP8 and Opus): solid green, with a tone.
  const clip = join(tmpdir(), `camera-${Date.now()}.webm`);
  const made = run("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=0x00ff00:s=320x240:r=30:d=4", "-f", "lavfi", "-i", "sine=frequency=440:duration=4", "-c:v", "libvpx", "-c:a", "libopus", "-shortest", clip]);
  if (made.status !== 0) throw new Error(`ffmpeg: ${made.stderr}`);
  const email = `link-video-${Date.now()}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const created = await admin.createUser({ email, password, name: "Link video", data: { emailVerified: true } });
  if (created.error) throw new Error(`createUser: ${created.error.message}`);
  userId = (created.data.user ?? created.data).id;
  const repo = must(await client.from("repositories").insert({ owner_id: userId, github_owner: "trial", github_name: `link-${Date.now()}` }).select("id").single(), "repo");
  const snap = must(await client.from("snapshots").insert({ repository_id: repo.id, owner_id: userId, commit_sha: "a".repeat(40), status: "ready", completed_at: new Date().toISOString() }).select("id").single(), "snapshot");
  const tour = must(await client.from("tours").insert({ owner_id: userId, repository_id: repo.id, title: "Link video trial" }).select("id,slug").single(), "tour");
  const recordingId = randomUUID();
  const bytes = readFileSync(clip);
  await s3.send(new PutObjectCommand({ Bucket: bucket, Key: `recordings/${userId}/${recordingId}`, Body: bytes, ContentType: "video/webm" }));
  must(await client.from("recordings").insert({ id: recordingId, owner_id: userId, tour_id: tour.id, scene_key: "scene-1", kind: "video", mime: "video/webm", status: "ready", size_bytes: bytes.length, duration_ms: 4000 }), "recording");
  // The pointer: bottom left from 1 s, and a blue pen stroke along the top right.
  must(await client.from("recording_annotations").insert({ owner_id: userId, recording_id: recordingId, data: { v: 1, events: [["m", 1000, 2000, 8000], ["s", 500, "#4cc9f0", [[0, 6000, 2000], [400, 9000, 2000]]]] } }), "annotations");
  const text = (t, y, extra = {}) => ({ key: `t${y}`, kind: "text", text: t, x: 1000, y, w: 6000, size: "medium", style: "plain", ...extra });
  const camera = { key: "scene-1", title: "A camera scene", notes: "", recording: { id: recordingId, kind: "video", duration_ms: 4000 }, diagram_id: null, highlights: [], presenter: { shape: "round", corner: "top-left", size: "medium", mirror: false }, layers: [text("A CAMERA SCENE", 4500, { size: "large" })] };
  const card = { key: "scene-2", title: "A card", notes: "", recording: null, diagram_id: null, highlights: [], duration_ms: 3000, layers: [text("THE SECOND SCENE", 4000, { size: "large" })] };
  must(await client.from("tour_drafts").insert({ tour_id: tour.id, owner_id: userId, snapshot_id: snap.id, content: { schema: 2, scenes: [camera, card] } }), "draft");
  // ---- the real studio: Publish starts the video for the link -------------------------------------------------------------------------------------------
  browser = await chromium.launch({ executablePath: chromePath, headless: true });
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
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
  await page.goto(`${site}/tours/${tour.id}?panel=publish`);
  await page.getByTestId("studio-stage").waitFor({ timeout: 60000 });
  await page.getByRole("button", { name: /^Publish version 1/ }).waitFor({ timeout: 60000 });
  await page.getByRole("button", { name: /^Publish version 1/ }).click();
  await page.getByTestId("publish-live").waitFor({ timeout: 60000 });
  check("The tour is published and gets a share link", true);
  const asked = Date.now();
  let phase = "working";
  let last = "";
  while (Date.now() - asked < 17 * 60 * 1000) {
    const note = (await page.getByTestId("publish-video").innerText().catch(() => "")).replace(/\s+/g, " ");
    if (note !== last) console.log(`        ${note.slice(0, 160)}`);
    last = note;
    if (/Viewers watch a video file/.test(note)) { phase = "ready"; break; }
    if (/wasn't made/.test(note)) { phase = "failed"; break; }
    await sleep(5000);
  }
  const job = must(await client.from("jobs").select("id,status,message,error,result,started_at,finished_at").eq("type", "export_video").eq("owner_id", userId).order("created_at", { ascending: false }).limit(1).single(), "job");
  console.log(`        job ${job.id}: ${job.status} ${job.error ?? ""} ${JSON.stringify({ ...job.result, key: undefined })}`);
  check("Publishing made the video for the link (the panel says viewers watch a file)", phase === "ready", `${phase}: ${last}`);
  if (phase !== "ready") throw new Error("The video was not made.");
  console.log(`        the exporter ran for ${((new Date(job.finished_at) - new Date(job.started_at)) / 1000).toFixed(0)} s`);
  check("It is stored under published/<link>/<version>.mp4", job.result?.key === `published/${tour.slug}/1.mp4`, job.result?.key);
  // ---- a signed-out visitor asks the public route ------------------------------------------------------------------------------------------------------
  const answer = await fetch(`${site}/api/public/tours/${tour.slug}/video`);
  const body = await answer.json().catch(() => null);
  check("A visitor with no account gets the video's address", answer.ok && body?.version === 1 && typeof body?.url === "string", `${answer.status} ${JSON.stringify(body)}`);
  const file = join(out, "link.mp4");
  const download = await fetch(body.url);
  writeFileSync(file, Buffer.from(await download.arrayBuffer()));
  check("The address gives an MP4 that plays in a browser (inline, video/mp4)", download.ok && /video\/mp4/.test(download.headers.get("content-type") ?? "") && !/attachment/.test(download.headers.get("content-disposition") ?? ""), `${download.status} ${download.headers.get("content-type")} ${download.headers.get("content-disposition")}`);
  console.log(`        downloaded ${statSync(file).size} bytes to ${file}`);
  // ---- look inside ---------------------------------------------------------------------------------------------------------------------------------------------------
  const probe = JSON.parse(run("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name,codec_type,width,height:format=duration", "-of", "json", file]).stdout || "{}");
  const video = probe.streams?.find((item) => item.codec_type === "video");
  const sound = probe.streams?.find((item) => item.codec_type === "audio");
  check("It is an H.264 video, 1280 x 720", video?.codec_name === "h264" && video.width === 1280 && video.height === 720, JSON.stringify(video));
  check("Its length is the tour's: 7 seconds, give or take a second", Math.abs(Number(probe.format?.duration) - 7) < 1.2, `${probe.format?.duration}s`);
  check("It has the narration's sound", Boolean(sound), "no audio stream");
  const frameAt = (t, name) => {
    const target = join(out, `${name}.png`);
    run("ffmpeg", ["-y", "-v", "error", "-ss", String(t), "-i", file, "-frames:v", "1", target]);
    return existsSync(target) ? PNG.sync.read(readFileSync(target)) : null;
  };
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
  const green = (r, g, b) => g > 150 && r < 110 && b < 110;
  const red = (r, g, b) => r > 190 && g < 100 && b < 100;
  const two = frameAt(2, "frame-2s");
  const six = frameAt(6, "frame-6s");
  check("The frames could be read", Boolean(two && six));
  check("The camera picture is in the top left corner at 2 s", share(two, [0.02, 0.03, 0.24, 0.40], green) > 0.3, `${(share(two, [0.02, 0.03, 0.24, 0.40], green) * 100).toFixed(0)}% green`);
  check("...and nowhere else", share(two, [0.4, 0.4, 1, 1], green) < 0.01);
  check("The pointer is drawn at 2 s where it was recorded (bottom left)", share(two, [0.18, 0.74, 0.22, 0.86], red) > 0.03, `${(share(two, [0.18, 0.74, 0.22, 0.86], red) * 100).toFixed(1)}% red`);
  check("The second scene (a card, after 4 s) has no camera picture", share(six, [0, 0, 1, 1], green) < 0.005, `${(share(six, [0, 0, 1, 1], green) * 100).toFixed(2)}% green`);
  // ---- the share page, as a visitor ---------------------------------------------------------------------------------------------------------------------------
  const visitor = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  const visitorErrors = [];
  visitor.on("pageerror", (error) => visitorErrors.push(error.message));
  await visitor.goto(`${site}/t/${tour.slug}`);
  await visitor.getByTestId("public-video").waitFor({ timeout: 60000 });
  check("The share page plays that video file", true);
  await visitor.waitForFunction(() => Number.isFinite(document.querySelector("video")?.duration), null, { timeout: 30000 }).catch(() => {});
  const state = await visitor.evaluate(() => {
    const element = document.querySelector("video");
    return { src: element?.currentSrc ?? "", duration: element?.duration ?? 0, ready: element?.readyState ?? 0 };
  });
  check("The browser loaded it (it has a length)", state.duration > 5, JSON.stringify(state));
  await visitor.getByTestId("open-interactive").click();
  await visitor.locator(".player__stage").first().waitFor({ timeout: 30000 });
  check("'Open the interactive player' shows the live player", (await visitor.getByTestId("public-video").count()) === 0);
  check("No script errors (studio and share page)", errors.length === 0 && visitorErrors.length === 0, [...errors, ...visitorErrors].slice(0, 2).join(" | "));
} finally {
  await browser?.close();
  if (userId) await admin.deleteUser({ userId });
  console.log("cleaned up the temporary user");
}
const failed = results.filter((result) => !result.pass).length;
console.log(`\n${results.length - failed} of ${results.length} checks passed. The video and two frames are in ${out}`);
process.exit(failed ? 1 : 0);
