import express, { Router } from "express";
import { deleteObject, getObject, localPathFor, objectSize, presignGet, presignPut, putBytes, putLocalFile, readHead, usesS3 } from "../lib/storage.js";
import { detectImageMime, imageMimeForPath } from "./files.routes.js";
import { requireUser, sendDataError } from "../middleware/auth.middleware.js";

export const recordingsRouter = Router();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SCENE_KEY = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const MIB = 1024 * 1024;
// A five minute scene is about 2 to 3 MB of audio and 20 to 40 MB of 720p video.
// A picture is at most 5 MB. It rides the same routes as a recording and is stored the same way.
export const MAX_BYTES = { audio: 16 * MIB, video: 60 * MIB, image: 5 * MIB };
export const MIME_BY_KIND = { audio: ["audio/webm", "audio/mp4"], video: ["video/webm", "video/mp4"], image: ["image/png", "image/jpeg", "image/webp", "image/gif"] };
const MAX_DURATION_MS = 5 * 60 * 1000;
// A little slack over five minutes: the browser's clock and the stop button are not exact.
const DURATION_SLACK_MS = 2000;

const keyFor = (row) => `recordings/${row.owner_id}/${row.id}`;

// Loads one of the signed-in user's recordings. Row-level security means another user's id
// simply isn't found.
async function findRecording(request, response) {
  const { id } = request.params;
  if (!UUID.test(id)) {
    response.status(404).json({ error: "That recording wasn't found." });
    return null;
  }
  const row = await request.db.from("recordings").select("id,owner_id,tour_id,scene_key,kind,mime,status,size_bytes,duration_ms").eq("id", id).maybeSingle();
  if (row.error) {
    sendDataError(response, row.error);
    return null;
  }
  if (!row.data) {
    response.status(404).json({ error: "That recording wasn't found." });
    return null;
  }
  return row.data;
}

// Step 1: the browser says what it is about to upload. The row is created as the user, so the
// tour must be theirs, and the answer is an address to upload to. The size is part of what the
// address is signed for, so the limit can't be dodged by sending more.
recordingsRouter.post("/recordings", requireUser, async (request, response) => {
  const { tourId, sceneKey, kind, mime, size } = request.body ?? {};
  if (typeof tourId !== "string" || !UUID.test(tourId) || typeof sceneKey !== "string" || !SCENE_KEY.test(sceneKey)) {
    response.status(400).json({ error: "Choose a scene of one of your tours." });
    return;
  }
  if (!MIME_BY_KIND[kind]?.includes(mime)) {
    response.status(400).json({ error: kind === "image" ? "That picture format isn't supported. Use PNG, JPG, WebP or GIF." : "That recording format isn't supported. Use audio or video in WebM or MP4." });
    return;
  }
  if (!Number.isInteger(size) || size < 1) {
    response.status(400).json({ error: "The recording is empty." });
    return;
  }
  if (size > MAX_BYTES[kind]) {
    response.status(413).json({ error: kind === "image" ? `That picture is larger than the ${MAX_BYTES.image / MIB} MB limit. Use a smaller one.` : `That recording is larger than the ${MAX_BYTES[kind] / MIB} MB limit for ${kind}. Record a shorter scene${kind === "video" ? " or turn the camera off" : ""}.` });
    return;
  }
  const created = await request.db.from("recordings").insert({ tour_id: tourId, scene_key: sceneKey, kind, mime }).select("id,owner_id").single();
  if (created.error) {
    const message = String(created.error.message ?? "");
    if (message.includes("too_many_recordings")) {
      response.status(429).json({ error: "You have 400 recordings and pictures stored, which is the limit. Delete some you don't use." });
      return;
    }
    // A row-level security refusal (not the user's tour) comes back under one of these codes.
    if (["42501", "23503", "WRITE_CONFLICT"].includes(created.error.code)) {
      response.status(404).json({ error: "That tour wasn't found." });
      return;
    }
    return sendDataError(response, created.error);
  }
  const row = created.data;
  if (usesS3()) {
    const url = await presignPut(keyFor(row), mime, size);
    response.status(201).json({ id: row.id, upload: { method: "PUT", url, headers: { "Content-Type": mime }, direct: true } });
    return;
  }
  response.status(201).json({ id: row.id, upload: { method: "PUT", url: `/api/recordings/${row.id}/local-upload`, headers: { "Content-Type": mime }, direct: false } });
});

// A picture that is already in the creator's imported repository (a logo, a screenshot) becomes a picture of the tour: the
// bytes are copied on the server, from the import to the recordings folder, so nothing passes through the browser. The row is
// made as the user (so the tour and the snapshot must be theirs), and the file is believed only after its first bytes are checked.
recordingsRouter.post("/recordings/from-snapshot", requireUser, async (request, response) => {
  const { tourId, sceneKey, snapshotId, path } = request.body ?? {};
  if (typeof tourId !== "string" || !UUID.test(tourId) || typeof sceneKey !== "string" || !SCENE_KEY.test(sceneKey) || typeof snapshotId !== "string" || !UUID.test(snapshotId)) {
    response.status(400).json({ error: "Choose a scene of one of your tours and a repository picture." });
    return;
  }
  if (typeof path !== "string" || !path || path.length > 1024) {
    response.status(400).json({ error: "Choose a picture from the repository." });
    return;
  }
  const file = await request.db.from("snapshot_files").select("path,size_bytes,language").eq("snapshot_id", snapshotId).eq("path", path).maybeSingle();
  if (file.error) return sendDataError(response, file.error);
  const mime = file.data?.language === "image" ? imageMimeForPath(file.data.path) : null;
  if (!mime) {
    response.status(404).json({ error: "That picture wasn't found in the repository." });
    return;
  }
  if ((file.data.size_bytes ?? 0) > MAX_BYTES.image) {
    response.status(413).json({ error: `That picture is larger than the ${MAX_BYTES.image / MIB} MB limit.` });
    return;
  }
  let bytes;
  try {
    bytes = await getObject(`snapshots/${snapshotId}/${file.data.path}`);
  } catch (error) {
    console.error("Could not read a stored picture:", error?.message ?? error);
    response.status(502).json({ error: "The picture couldn't be read. Try again in a moment." });
    return;
  }
  if (bytes.length < 1 || bytes.length > MAX_BYTES.image || detectImageMime(bytes) !== mime) {
    response.status(415).json({ error: "That file isn't the kind of picture it says it is." });
    return;
  }
  const created = await request.db.from("recordings").insert({ tour_id: tourId, scene_key: sceneKey, kind: "image", mime }).select("id,owner_id").single();
  if (created.error) {
    const message = String(created.error.message ?? "");
    if (message.includes("too_many_recordings")) {
      response.status(429).json({ error: "You have 400 recordings and pictures stored, which is the limit. Delete some you don't use." });
      return;
    }
    if (["42501", "23503", "WRITE_CONFLICT"].includes(created.error.code)) {
      response.status(404).json({ error: "That tour wasn't found." });
      return;
    }
    return sendDataError(response, created.error);
  }
  const row = created.data;
  try {
    await putBytes(keyFor(row), bytes, mime);
  } catch (error) {
    console.error("Could not store a copied picture:", error?.message ?? error);
    await request.db.from("recordings").delete().eq("id", row.id);
    response.status(502).json({ error: "The picture couldn't be saved. Try again in a moment." });
    return;
  }
  const saved = await request.db.from("recordings").update({ status: "ready", size_bytes: bytes.length, duration_ms: 0 }).eq("id", row.id).select("id,kind,mime,size_bytes,duration_ms").single();
  if (saved.error) return sendDataError(response, saved.error);
  response.status(201).json(saved.data);
});

// Local development only: the stand-in for the S3 upload address.
recordingsRouter.put("/recordings/:id/local-upload", requireUser, express.raw({ type: () => true, limit: `${MAX_BYTES.video}b` }), async (request, response) => {
  if (usesS3()) {
    response.status(404).json({ error: "Not found." });
    return;
  }
  const row = await findRecording(request, response);
  if (!row) return;
  const body = request.body;
  if (row.status !== "pending" || !Buffer.isBuffer(body) || body.length === 0 || body.length > MAX_BYTES[row.kind]) {
    response.status(400).json({ error: "That upload isn't allowed." });
    return;
  }
  await putLocalFile(keyFor(row), body);
  response.status(204).end();
});

// Step 2: the browser says the upload is done. Nothing is believed until the stored object has
// been looked at: it must exist and be within the limit.
recordingsRouter.post("/recordings/:id/complete", requireUser, async (request, response) => {
  const row = await findRecording(request, response);
  if (!row) return;
  const duration = request.body?.duration_ms;
  if (!Number.isInteger(duration) || duration < 0 || duration > MAX_DURATION_MS + DURATION_SLACK_MS) {
    response.status(400).json({ error: "A scene recording can be at most 5 minutes." });
    return;
  }
  if (row.status === "ready") {
    response.json({ id: row.id, kind: row.kind, mime: row.mime, size_bytes: row.size_bytes, duration_ms: row.duration_ms });
    return;
  }
  const size = await objectSize(keyFor(row));
  if (size === null || size < 1) {
    response.status(409).json({ error: "The upload didn't arrive. Try recording again, or upload it again." });
    return;
  }
  if (size > MAX_BYTES[row.kind]) {
    await deleteObject(keyFor(row));
    await request.db.from("recordings").delete().eq("id", row.id);
    response.status(413).json({ error: "That recording is over the size limit." });
    return;
  }
  // A picture is only believed if its first bytes say it is the picture type it claims to be.
  if (row.kind === "image") {
    const actual = detectImageMime(await readHead(keyFor(row), 16));
    if (actual !== row.mime) {
      await deleteObject(keyFor(row));
      await request.db.from("recordings").delete().eq("id", row.id);
      response.status(415).json({ error: "That file isn't the kind of picture it says it is. Use a PNG, JPG, WebP or GIF." });
      return;
    }
  }
  const saved = await request.db
    .from("recordings")
    .update({ status: "ready", size_bytes: size, duration_ms: row.kind === "image" ? 0 : Math.min(duration, MAX_DURATION_MS) })
    .eq("id", row.id)
    .select("id,kind,mime,size_bytes,duration_ms")
    .single();
  if (saved.error) return sendDataError(response, saved.error);
  response.json(saved.data);
});

// Where to play a recording from. In the cloud this is a signed S3 address that works for an
// hour, so the player can stream it directly. Locally it is the API's own media route.
recordingsRouter.get("/recordings/:id/url", requireUser, async (request, response) => {
  const row = await findRecording(request, response);
  if (!row) return;
  if (row.status !== "ready") {
    response.status(409).json({ error: "That recording hasn't finished uploading." });
    return;
  }
  const meta = { kind: row.kind, mime: row.mime, duration_ms: row.duration_ms };
  if (usesS3()) {
    response.json({ ...meta, url: await presignGet(keyFor(row)), direct: true });
    return;
  }
  response.json({ ...meta, url: `/api/recordings/${row.id}/media`, direct: false });
});

// Local development only: serves the stored file, with byte ranges so seeking works.
recordingsRouter.get("/recordings/:id/media", requireUser, async (request, response) => {
  if (usesS3()) {
    response.status(404).json({ error: "Not found." });
    return;
  }
  const row = await findRecording(request, response);
  if (!row || row.status !== "ready") {
    if (row) response.status(409).json({ error: "That recording hasn't finished uploading." });
    return;
  }
  response.set({ "Content-Type": row.mime, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store", "Content-Security-Policy": "default-src 'none'; sandbox" });
  response.sendFile(localPathFor(keyFor(row)), { dotfiles: "allow", headers: { "Content-Type": row.mime } }, (error) => {
    if (error && !response.headersSent) response.status(404).json({ error: "That recording wasn't found." });
  });
});

recordingsRouter.delete("/recordings/:id", requireUser, async (request, response) => {
  const row = await findRecording(request, response);
  if (!row) return;
  // A recording that a published version uses stays in storage, so the published tour keeps
  // playing even after the creator replaces or deletes it in the draft.
  const published = await request.db.rpc("recording_is_published", { p_recording_id: row.id });
  if (published.error) return sendDataError(response, published.error);
  if (!published.data) await deleteObject(keyFor(row));
  const removed = await request.db.from("recordings").delete().eq("id", row.id).select("id");
  if (removed.error) return sendDataError(response, removed.error);
  response.status(204).end();
});
