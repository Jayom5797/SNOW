// Where finished videos are kept: an S3 bucket in the cloud, a folder on a developer's computer.
import { copyFile, mkdir, readFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
const SAFE_READ_KEY = /^(recordings\/[A-Za-z0-9_-]+\/[0-9a-f-]{36}|snapshots\/[0-9a-f-]{36}\/.+)$/;

// A download for the creator (exports/<owner>/<job>.mp4), or the video a share link plays (published/<slug>/<version>.mp4).
const SAFE_KEY = /^(?:exports\/[A-Za-z0-9_-]+\/[0-9a-f-]{36}|published\/[0-9a-f]{12}\/[0-9]{1,6})\.mp4$/;

export function createStorage({ bucket = null, region = undefined, localDir = null } = {}) {
  const s3 = bucket ? new S3Client({ region }) : null;
  return {
    /** True when files live in S3 (the cloud), false for a developer's folder. */
    hasBucket: Boolean(s3),
    /** A signed address the renderer's browser can read a stored recording or picture from for a while. Only recordings and snapshot files. */
    async presignGet(key, seconds = 3600) {
      if (!s3) throw new Error("Signed addresses need a bucket.");
      if (!SAFE_READ_KEY.test(key) || key.includes("..")) throw new Error("Unsafe storage key.");
      return getSignedUrl(s3, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: seconds });
    },
    /** Stores the file at `path` under `key` (only keys shaped like exports/<owner>/<job>.mp4 or published/<slug>/<version>.mp4). Returns its size in bytes. */
    async putFile(key, path, contentType = "video/mp4") {
      if (!SAFE_KEY.test(key)) throw new Error("Unsafe storage key.");
      const body = await readFile(path);
      if (s3) {
        await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType, ContentDisposition: key.startsWith("published/") ? "inline" : "attachment", CacheControl: key.startsWith("published/") ? "private, max-age=300" : undefined }));
      } else {
        const full = resolve(localDir, key);
        if (!full.startsWith(resolve(localDir) + sep)) throw new Error("Unsafe storage key.");
        await mkdir(dirname(full), { recursive: true });
        await copyFile(path, full);
      }
      return body.length;
    },
  };
}