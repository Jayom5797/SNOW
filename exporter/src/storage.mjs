// Where finished videos are kept: an S3 bucket in the cloud, a folder on a developer's computer.
import { copyFile, mkdir, readFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

const SAFE_KEY = /^exports\/[A-Za-z0-9_-]+\/[0-9a-f-]{36}\.mp4$/;

export function createStorage({ bucket = null, region = undefined, localDir = null } = {}) {
  const s3 = bucket ? new S3Client({ region }) : null;
  return {
    /** Stores the file at `path` under `key` (only keys shaped like exports/<owner>/<job>.mp4 are accepted). Returns its size in bytes. */
    async putFile(key, path, contentType = "video/mp4") {
      if (!SAFE_KEY.test(key)) throw new Error("Unsafe storage key.");
      const body = await readFile(path);
      if (s3) {
        await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType, ContentDisposition: "attachment" }));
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