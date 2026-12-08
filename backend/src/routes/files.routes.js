import { Router } from "express";
import { getObject } from "../lib/storage.js";
import { requireUser, sendDataError } from "../middleware/auth.middleware.js";

export const filesRouter = Router();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Returns one imported file's text. The file list row is read as the signed-in user, so
// only the owner's own files are found; the storage key is built from that row, never
// from the request.
filesRouter.get("/snapshots/:snapshotId/file", requireUser, async (request, response) => {
  const { snapshotId } = request.params;
  const path = String(request.query.path ?? "");
  if (!UUID.test(snapshotId) || !path || path.length > 1024) {
    response.status(400).json({ error: "Choose a file from the list." });
    return;
  }
  const row = await request.db.from("snapshot_files").select("path,size_bytes").eq("snapshot_id", snapshotId).eq("path", path).maybeSingle();
  if (row.error) return sendDataError(response, row.error);
  if (!row.data) {
    response.status(404).json({ error: "That file wasn't found." });
    return;
  }
  try {
    const body = await getObject(`snapshots/${snapshotId}/${row.data.path}`);
    response.json({ path: row.data.path, content: body.toString("utf8") });
  } catch (error) {
    console.error("Could not read a stored file:", error?.message ?? error);
    response.status(502).json({ error: "The file couldn't be read. Try again in a moment." });
  }
});
