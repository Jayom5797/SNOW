// Clean-up of files that no longer belong to anything. Recordings, made voices and pictures are stored as `recordings/<owner>/<id>`. When
// a tour or an account is deleted the database rows go with it (cascade), but the files in S3 stay. Once a day this lists them and
// deletes the ones that have no row.
//
// A file is kept when ANY of these is true, and the default is to keep:
//   - it is younger than `minAgeMs` (an upload may still be about to get its row),
//   - its id is a row of `recordings`,
//   - a published version of a tour uses it (a published video keeps playing after the draft dropped the recording),
//   - the database could not answer (an error is never a reason to delete).
// Only the first `maxListed` files are looked at in one run, so a run is short; the next day carries on.
import { DeleteObjectsCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";

const KEY = /^recordings\/([^/]+)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The recording id of a storage key, or null for a key that is not a recording file. */
export function recordingIdOf(key) {
  return KEY.exec(String(key ?? ""))?.[2] ?? null;
}

async function listRecordings({ s3, bucket, maxListed }) {
  const objects = [];
  let token;
  do {
    const page = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: "recordings/", ContinuationToken: token, MaxKeys: Math.min(1000, maxListed - objects.length) }));
    for (const item of page.Contents ?? []) objects.push({ key: item.Key, modified: item.LastModified instanceof Date ? item.LastModified.getTime() : Date.parse(item.LastModified) });
    token = page.IsTruncated && objects.length < maxListed ? page.NextContinuationToken : undefined;
  } while (token);
  return objects.slice(0, maxListed);
}

/**
 * @param {{client: object, s3: object, bucket: string, now?: number, minAgeMs?: number, maxListed?: number, dryRun?: boolean}} options
 * @returns {Promise<{listed: number, young: number, kept: number, orphans: number, deleted: number, unsure: number}>}
 */
export async function cleanOrphans({ client, s3, bucket, now = Date.now(), minAgeMs = 2 * DAY_MS, maxListed = 5000, dryRun = false }) {
  const objects = await listRecordings({ s3, bucket, maxListed });
  const result = { listed: objects.length, young: 0, kept: 0, orphans: 0, deleted: 0, unsure: 0 };
  const old = [];
  for (const object of objects) {
    const id = recordingIdOf(object.key);
    if (!id) continue;
    if (now - object.modified < minAgeMs) result.young += 1;
    else old.push({ ...object, id });
  }
  // Which of the old files still have a row.
  const known = new Set();
  for (let at = 0; at < old.length; at += 100) {
    const ids = old.slice(at, at + 100).map((item) => item.id);
    const answer = await client.from("recordings").select("id").in("id", ids);
    if (answer.error) {
      // Not knowing is not a reason to delete anything.
      result.unsure += old.length;
      return result;
    }
    for (const row of answer.data ?? []) known.add(row.id);
  }
  const lonely = old.filter((item) => !known.has(item.id));
  result.kept += old.length - lonely.length;
  const doomed = [];
  for (const item of lonely) {
    const published = await client.rpc("recording_is_published", { p_recording_id: item.id });
    if (published.error || published.data !== false) {
      // Published, or the question could not be answered: keep it.
      result.kept += 1;
      if (published.error) result.unsure += 1;
      continue;
    }
    doomed.push(item.key);
  }
  result.orphans = doomed.length;
  if (dryRun) return result;
  for (let at = 0; at < doomed.length; at += 1000) {
    const batch = doomed.slice(at, at + 1000);
    const answer = await s3.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: batch.map((Key) => ({ Key })), Quiet: true } }));
    result.deleted += batch.length - (answer.Errors?.length ?? 0);
  }
  return result;
}
