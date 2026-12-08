// File storage for imported code. S3 in the cloud, a local folder in development.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

/** Keys are built from snapshot ids and checked paths, but verify anyway. */
function assertSafeKey(key) {
  if (!key || key.startsWith("/") || key.includes("\0") || key.split("/").some((part) => part === ".." || part === ".")) {
    throw new Error("Unsafe storage key.");
  }
}

export function snapshotFileKey(snapshotId, path) {
  return `snapshots/${snapshotId}/${path}`;
}

export function createStorage({ bucket, region, localDir } = {}) {
  if (bucket) {
    const s3 = new S3Client({ region });
    return {
      kind: "s3",
      async put(key, body, contentType = "text/plain; charset=utf-8") {
        assertSafeKey(key);
        await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType }));
      },
      async get(key) {
        assertSafeKey(key);
        const object = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        return Buffer.from(await object.Body.transformToByteArray());
      },
    };
  }
  const base = resolve(localDir ?? ".local-storage");
  const place = (key) => {
    assertSafeKey(key);
    const full = resolve(base, key);
    if (!full.startsWith(base + sep)) throw new Error("Unsafe storage key.");
    return full;
  };
  return {
    kind: "local",
    async put(key, body) {
      const full = place(key);
      await mkdir(dirname(full), { recursive: true });
      await writeFile(full, body);
    },
    async get(key) {
      return readFile(place(key));
    },
  };
}
