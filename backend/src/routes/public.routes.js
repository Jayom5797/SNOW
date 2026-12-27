import { Router } from "express";
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { getObject, localPathFor, objectSize, presignGet, usesS3 } from "../lib/storage.js";

// Routes for people who are not signed in. They read the published copy of a tour and nothing
// else. Everything they may touch is decided by the database functions get_published_tour,
// published_media_info and published_file_info, which answer only for tours that are unlisted or
// public, and only for recordings and code files that belong to the newest published version.
export const publicRouter = Router();

const SLUG = /^[0-9a-f]{12}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const LIMIT = { windowMs: 60_000, max: 120 };

// A simple per-address limit so the open routes can't be hammered. Best effort: the app may run
// on several instances, and the address comes from a header a caller can set.
const hits = new Map();
export function rateLimit(request, response, next) {
  const who = (request.get("x-forwarded-for") ?? request.ip ?? "unknown").split(",")[0].trim();
  const now = Date.now();
  const entry = hits.get(who);
  if (!entry || now - entry.start > LIMIT.windowMs) hits.set(who, { start: now, count: 1 });
  else entry.count += 1;
  if ((hits.get(who)?.count ?? 0) > LIMIT.max) {
    response.status(429).json({ error: "Too many requests. Wait a minute and try again." });
    return;
  }
  if (hits.size > 5000) for (const [key, value] of hits) if (now - value.start > LIMIT.windowMs) hits.delete(key);
  next();
}
publicRouter.use("/public", rateLimit);

const anon = () => createClient(process.env.AMPLIFY_BACKEND_URL, process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY);
const keyFor = (info, id) => `recordings/${info.owner_id}/${id}`;

async function mediaInfo(request, response) {
  const { slug, id } = request.params;
  if (!SLUG.test(slug) || !UUID.test(id)) {
    response.status(404).json({ error: "That recording wasn't found." });
    return null;
  }
  if (!process.env.AMPLIFY_BACKEND_URL || !process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY) {
    response.status(503).json({ error: "The account service isn't connected to this copy of the site." });
    return null;
  }
  const answer = await anon().rpc("published_media_info", { p_slug: slug, p_recording_id: id });
  if (answer.error) {
    console.error("Public media lookup failed:", answer.error.message);
    response.status(502).json({ error: "The database didn't answer. Try again in a moment." });
    return null;
  }
  if (!answer.data) {
    response.status(404).json({ error: "That recording wasn't found." });
    return null;
  }
  return answer.data;
}

// Where to play a published recording from.
publicRouter.get("/public/tours/:slug/recordings/:id/url", async (request, response) => {
  const info = await mediaInfo(request, response);
  if (!info) return;
  const meta = { kind: info.kind, mime: info.mime };
  response.set("Cache-Control", "private, max-age=60");
  if (usesS3()) response.json({ ...meta, url: await presignGet(keyFor(info, request.params.id)), direct: true });
  else response.json({ ...meta, url: `/api/public/tours/${request.params.slug}/recordings/${request.params.id}/media`, direct: false });
});

// Local development only: serves the stored file, with byte ranges so seeking works.
publicRouter.get("/public/tours/:slug/recordings/:id/media", async (request, response) => {
  if (usesS3()) {
    response.status(404).json({ error: "Not found." });
    return;
  }
  const info = await mediaInfo(request, response);
  if (!info) return;
  response.set({ "Content-Type": info.mime, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=60" });
  response.sendFile(localPathFor(keyFor(info, request.params.id)), { dotfiles: "allow", headers: { "Content-Type": info.mime } }, (error) => {
    if (error && !response.headersSent) response.status(404).json({ error: "That recording wasn't found." });
  });
});

// The video file of the newest published version, when it has been made. The share link plays it; until it exists the page draws the
// tour live instead. It is made by the exporter when the creator publishes (jobs.routes.js, startExport with publish: true).
const videoKey = (slug, version) => `published/${slug}/${version}.mp4`;
publicRouter.get("/public/tours/:slug/video", async (request, response) => {
  const { slug } = request.params;
  if (!SLUG.test(slug)) {
    response.status(404).json({ error: "That video wasn't found." });
    return;
  }
  if (!process.env.AMPLIFY_BACKEND_URL || !process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY) {
    response.status(503).json({ error: "The account service isn't connected to this copy of the site." });
    return;
  }
  const answer = await anon().rpc("get_published_tour", { p_slug: slug });
  if (answer.error) {
    console.error("Public video lookup failed:", answer.error.message);
    response.status(502).json({ error: "The database didn't answer. Try again in a moment." });
    return;
  }
  const version = answer.data?.version;
  if (!Number.isInteger(version)) {
    response.status(404).json({ error: "That video wasn't found." });
    return;
  }
  const size = await objectSize(videoKey(slug, version));
  if (!size) {
    response.status(404).json({ error: "The video file isn't ready yet." });
    return;
  }
  response.set("Cache-Control", "private, max-age=30");
  if (usesS3()) response.json({ version, size_bytes: size, url: await presignGet(videoKey(slug, version), { contentType: "video/mp4" }), direct: true });
  else response.json({ version, size_bytes: size, url: `/api/public/tours/${slug}/video/media?v=${version}`, direct: false });
});
// Local development only: serves the stored video, with byte ranges so seeking works.
publicRouter.get("/public/tours/:slug/video/media", (request, response) => {
  const version = Number(request.query.v);
  if (usesS3() || !SLUG.test(request.params.slug) || !Number.isInteger(version) || version < 1 || version > 999999) {
    response.status(404).json({ error: "Not found." });
    return;
  }
  response.set({ "Content-Type": "video/mp4", "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=30" });
  response.sendFile(localPathFor(videoKey(request.params.slug, version)), { dotfiles: "allow", headers: { "Content-Type": "video/mp4" } }, (error) => {
    if (error && !response.headersSent) response.status(404).json({ error: "That video wasn't found." });
  });
});
// One code file a published tour points at. A path no diagram of the version points at is not found.
publicRouter.get("/public/tours/:slug/file", async (request, response) => {
  const { slug } = request.params;
  const path = String(request.query.path ?? "");
  if (!SLUG.test(slug) || !path || path.length > 1024) {
    response.status(400).json({ error: "Choose a file from the tour." });
    return;
  }
  if (!process.env.AMPLIFY_BACKEND_URL || !process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY) {
    response.status(503).json({ error: "The account service isn't connected to this copy of the site." });
    return;
  }
  const answer = await anon().rpc("published_file_info", { p_slug: slug, p_path: path });
  if (answer.error) {
    console.error("Public file lookup failed:", answer.error.message);
    response.status(502).json({ error: "The database didn't answer. Try again in a moment." });
    return;
  }
  if (!answer.data) {
    response.status(404).json({ error: "That file wasn't found." });
    return;
  }
  if (answer.data.language === "image") {
    response.status(415).json({ error: "That file is an image. It can't be shown as code." });
    return;
  }
  try {
    const body = await getObject(`snapshots/${answer.data.snapshot_id}/${path}`);
    response.set("Cache-Control", "private, max-age=300");
    response.json({ path, content: body.toString("utf8") });
  } catch (error) {
    console.error("Could not read a published file:", error?.message ?? error);
    response.status(404).json({ error: "That file wasn't found." });
  }
});
