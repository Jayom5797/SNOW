// File storage for imported code: S3 in the cloud (BUCKET_NAME comes from the Amplify
// S3 integration), a local folder in development. The API reads and writes with the app's
// own AWS identity, never with anything from the browser.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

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
