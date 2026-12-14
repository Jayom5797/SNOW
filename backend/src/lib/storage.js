// File storage for imported code: S3 in the cloud (BUCKET_NAME comes from the Amplify
// S3 integration), a local folder in development. The API reads and writes with the app's
// own AWS identity, never with anything from the browser.
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const localDir = resolve(import.meta.dirname, "../../../.local-storage");

function assertSafeKey(key) {
  if (!key || key.startsWith("/") || key.includes("\0") || key.split("/").some((part) => part === ".." || part === ".")) {
    throw new Error("Unsafe storage key.");
  }
}

let s3;
export const usesS3 = () => Boolean(process.env.BUCKET_NAME);

export async function putObject(key, body) {
  assertSafeKey(key);
  if (usesS3()) {
    s3 ??= new S3Client({ region: process.env.BUCKET_REGION });
    await s3.send(new PutObjectCommand({ Bucket: process.env.BUCKET_NAME, Key: key, Body: body, ContentType: "application/json" }));
    return;
  }
  const full = resolve(localDir, key);
  if (!full.startsWith(localDir + sep)) throw new Error("Unsafe storage key.");
  await mkdir(dirname(full), { recursive: true });
  await writeFile(full, body);
}

export async function getObject(key) {
  assertSafeKey(key);
  if (usesS3()) {
    s3 ??= new S3Client({ region: process.env.BUCKET_REGION });
    const object = await s3.send(new GetObjectCommand({ Bucket: process.env.BUCKET_NAME, Key: key }));
    return Buffer.from(await object.Body.transformToByteArray());
  }
  const full = resolve(localDir, key);
  if (!full.startsWith(localDir + sep)) throw new Error("Unsafe storage key.");
  return readFile(full);
}

// Recordings are too big to pass through the API (the platform caps a request at about 6 MB),
// so the browser talks to S3 directly with short-lived addresses signed here. Each address
// names one key, and an upload address also fixes the content type and exact size.
const client = () => (s3 ??= new S3Client({ region: process.env.BUCKET_REGION }));
export const UPLOAD_URL_SECONDS = 15 * 60;
export const DOWNLOAD_URL_SECONDS = 60 * 60;
export async function presignPut(key, contentType, size) {
  assertSafeKey(key);
  const command = new PutObjectCommand({ Bucket: process.env.BUCKET_NAME, Key: key, ContentType: contentType, ContentLength: size });
  return getSignedUrl(client(), command, { expiresIn: UPLOAD_URL_SECONDS, signableHeaders: new Set(["content-type", "content-length"]) });
}
export async function presignGet(key, { downloadName = null, contentType = null } = {}) {
  assertSafeKey(key);
  // With a name, the address makes the browser save the file under that name instead of playing it.
  const safeName = downloadName ? downloadName.replace(/[^A-Za-z0-9._ -]/g, "_").slice(0, 100) : null;
  return getSignedUrl(
    client(),
    new GetObjectCommand({ Bucket: process.env.BUCKET_NAME, Key: key, ...(safeName ? { ResponseContentDisposition: `attachment; filename="${safeName}"` } : {}), ...(contentType ? { ResponseContentType: contentType } : {}) }),
    { expiresIn: DOWNLOAD_URL_SECONDS },
  );
}
/** The size of a stored object in bytes, or null if there is none. */
export async function objectSize(key) {
  assertSafeKey(key);
  if (usesS3()) {
    try {
      const head = await client().send(new HeadObjectCommand({ Bucket: process.env.BUCKET_NAME, Key: key }));
      return head.ContentLength ?? null;
    } catch (error) {
      if (error?.name === "NotFound" || error?.$metadata?.httpStatusCode === 404) return null;
      throw error;
    }
  }
  try {
    return (await stat(localPathFor(key))).size;
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}
/** The first `count` bytes of a stored object (to check what kind of file it really is). */
export async function readHead(key, count = 16) {
  assertSafeKey(key);
  if (usesS3()) {
    const object = await client().send(new GetObjectCommand({ Bucket: process.env.BUCKET_NAME, Key: key, Range: `bytes=0-${count - 1}` }));
    return Buffer.from(await object.Body.transformToByteArray());
  }
  const { open } = await import("node:fs/promises");
  const file = await open(localPathFor(key), "r");
  try {
    const buffer = Buffer.alloc(count);
    const { bytesRead } = await file.read(buffer, 0, count, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await file.close();
  }
}
/** Stores bytes under a key with the given content type (S3 in the cloud, a file in development). */
export async function putBytes(key, body, contentType) {
  assertSafeKey(key);
  if (usesS3()) {
    await client().send(new PutObjectCommand({ Bucket: process.env.BUCKET_NAME, Key: key, Body: body, ContentType: contentType }));
    return;
  }
  await putLocalFile(key, body);
}
export async function deleteObject(key) {
  assertSafeKey(key);
  if (usesS3()) {
    await client().send(new DeleteObjectCommand({ Bucket: process.env.BUCKET_NAME, Key: key }));
    return;
  }
  await rm(localPathFor(key), { force: true });
}
/** Local development only: the file path for a key, checked to stay inside the storage folder. */
export function localPathFor(key) {
  assertSafeKey(key);
  const full = resolve(localDir, key);
  if (!full.startsWith(localDir + sep)) throw new Error("Unsafe storage key.");
  return full;
}
export async function putLocalFile(key, body) {
  const full = localPathFor(key);
  await mkdir(dirname(full), { recursive: true });
  await writeFile(full, body);
}
