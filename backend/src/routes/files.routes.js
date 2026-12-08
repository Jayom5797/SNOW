import { Router } from "express";
import { getObject } from "../lib/storage.js";
import { requireUser, sendDataError } from "../middleware/auth.middleware.js";

export const filesRouter = Router();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Image types the importer keeps. SVG is not here: it can carry scripts, so it is only ever
// text. The type sent to the browser comes from this table and from the file's own bytes,
// never from anything the request says.
const MIME_BY_EXTENSION = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" };

export function imageMimeForPath(path) {
  const dot = path.lastIndexOf(".");
  return dot < 0 ? null : (MIME_BY_EXTENSION[path.slice(dot + 1).toLowerCase()] ?? null);
}

export function detectImageMime(buffer) {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer.length >= 6 && ["GIF87a", "GIF89a"].includes(buffer.toString("latin1", 0, 6))) return "image/gif";
  if (buffer.length >= 12 && buffer.toString("latin1", 0, 4) === "RIFF" && buffer.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return null;
}

// Looks the file up as the signed-in user, so only the owner's own files are found.
async function findFile(request, response) {
  const { snapshotId } = request.params;
  const path = String(request.query.path ?? "");
  if (!UUID.test(snapshotId) || !path || path.length > 1024) {
    response.status(400).json({ error: "Choose a file from the list." });
    return null;
  }
  const row = await request.db.from("snapshot_files").select("path,size_bytes,language").eq("snapshot_id", snapshotId).eq("path", path).maybeSingle();
  if (row.error) {
    sendDataError(response, row.error);
    return null;
  }
  if (!row.data) {
    response.status(404).json({ error: "That file wasn't found." });
    return null;
  }
  return { snapshotId, ...row.data };
}

// Returns one imported text file. The storage key is built from the database row, never from
// the request.
filesRouter.get("/snapshots/:snapshotId/file", requireUser, async (request, response) => {
  const file = await findFile(request, response);
  if (!file) return;
  if (file.language === "image") {
    response.status(415).json({ error: "That file is an image. It opens as a picture, not as text." });
    return;
  }
  try {
    const body = await getObject(`snapshots/${file.snapshotId}/${file.path}`);
    response.json({ path: file.path, content: body.toString("utf8") });
  } catch (error) {
    console.error("Could not read a stored file:", error?.message ?? error);
    response.status(502).json({ error: "The file couldn't be read. Try again in a moment." });
  }
});

// Returns one imported image as bytes. The browser asks with its session token, so the image
// is never reachable by a plain URL.
filesRouter.get("/snapshots/:snapshotId/image", requireUser, async (request, response) => {
  const file = await findFile(request, response);
  if (!file) return;
  const claimed = file.language === "image" ? imageMimeForPath(file.path) : null;
  if (!claimed) {
    response.status(415).json({ error: "That file isn't an image." });
    return;
  }
  try {
    const body = await getObject(`snapshots/${file.snapshotId}/${file.path}`);
    // Checked again on the way out: the bytes must be the image type the name claims.
    if (detectImageMime(body) !== claimed) {
      response.status(415).json({ error: "That image can't be shown." });
      return;
    }
    response
      .status(200)
      .set({
        "Content-Type": claimed,
        "Content-Length": String(body.length),
        "Content-Disposition": "inline",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=300",
      })
      .send(body);
  } catch (error) {
    console.error("Could not read a stored image:", error?.message ?? error);
    response.status(502).json({ error: "The image couldn't be read. Try again in a moment." });
  }
});
