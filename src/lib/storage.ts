import fs from 'node:fs';
import path from 'node:path';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { ensureDir, getEnv } from './env';

let cachedClient: S3Client | null = null;
let cachedPresignClient: S3Client | null = null;

export function getS3BucketName(): string {
  return process.env.BUCKET_NAME?.trim() || process.env.SNOW_S3_BUCKET?.trim() || '';
}

export function getS3Region(): string {
  return (
    process.env.BUCKET_REGION?.trim() ||
    process.env.AWS_REGION?.trim() ||
    process.env.AWS_DEFAULT_REGION?.trim() ||
    'us-east-1'
  );
}

export function getS3Prefix(): string {
  const raw = (process.env.S3_PREFIX || '').trim().replace(/^\/+/, '').replace(/\/+$/, '');
  return raw ? `${raw}/` : '';
}

function fullS3Key(key: string): string {
  const clean = key.replace(/^\/+/, '');
  return `${getS3Prefix()}${clean}`;
}

export function isS3Enabled(): boolean {
  return getS3BucketName().length > 0;
}

function getS3Client(): S3Client {
  if (!cachedClient) {
    cachedClient = new S3Client({
      region: getS3Region(),
      maxAttempts: 4,
    });
  }
  return cachedClient;
}

/**
 * Signs PUT links without the SDK's default checksum: a checksum signed into the link would be
 * of an empty body, so S3 would reject the browser's real file.
 */
function getPresignClient(): S3Client {
  if (!cachedPresignClient) {
    cachedPresignClient = new S3Client({
      region: getS3Region(),
      requestChecksumCalculation: 'WHEN_REQUIRED',
    });
  }
  return cachedPresignClient;
}

/** A short-lived link to read one stored object (S3 only). */
export async function presignGetUrl(key: string, expiresInSeconds = 600): Promise<string> {
  if (!isS3Enabled()) throw new Error('Read links need S3 storage.');
  return getSignedUrl(getS3Client(), new GetObjectCommand({ Bucket: getS3BucketName(), Key: fullS3Key(key) }), { expiresIn: expiresInSeconds });
}

/** A short-lived link the browser can PUT one file to, so uploads skip the app's request-size limit. */
export async function presignPutUrl(
  key: string,
  contentType: string,
  expiresInSeconds = 600
): Promise<string> {
  if (!isS3Enabled()) throw new Error('Direct uploads need S3 storage.');
  return getSignedUrl(
    getPresignClient(),
    new PutObjectCommand({
      Bucket: getS3BucketName(),
      Key: fullS3Key(key),
      ContentType: contentType,
    }),
    { expiresIn: expiresInSeconds }
  );
}

function isMissing(err: unknown): boolean {
  const name = (err as { name?: string })?.name;
  const status = (err as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
  return name === 'NoSuchKey' || name === 'NotFound' || status === 404;
}

/** Size in bytes of a stored object, or null when it does not exist. */
export async function getObjectSize(key: string): Promise<number | null> {
  if (isS3Enabled()) {
    try {
      const resp = await getS3Client().send(
        new HeadObjectCommand({ Bucket: getS3BucketName(), Key: fullS3Key(key) })
      );
      return resp.ContentLength ?? null;
    } catch (err) {
      if (isMissing(err)) return null;
      throw err;
    }
  }
  const full = localPathForKey(key);
  return fs.existsSync(full) ? fs.statSync(full).size : null;
}

/** The first `maxBytes` of a stored object, or null when it does not exist. */
export async function getObjectStart(key: string, maxBytes: number): Promise<Buffer | null> {
  if (isS3Enabled()) {
    try {
      const resp = await getS3Client().send(
        new GetObjectCommand({
          Bucket: getS3BucketName(),
          Key: fullS3Key(key),
          Range: `bytes=0-${Math.max(0, maxBytes - 1)}`,
        })
      );
      if (!resp.Body) return null;
      return Buffer.from(await resp.Body.transformToByteArray());
    } catch (err) {
      if (isMissing(err)) return null;
      throw err;
    }
  }
  const buf = await getObjectBuffer(key);
  return buf ? buf.subarray(0, maxBytes) : null;
}

/**
 * Bytes of an uploaded resource. Reads from storage (S3 on deployments), never from the
 * server's temp folder, which differs between instances.
 */
export async function readUploadBytes(storedPath: string): Promise<Buffer | null> {
  const file = storedPath.split(/[\\/]/).pop() || '';
  if (!file) return null;
  try {
    return await getObjectBuffer(`uploads/${file}`);
  } catch (err) {
    console.error('Upload read failed:', err instanceof Error ? err.message : err);
    return null;
  }
}

function localPathForKey(key: string): string {
  const safeKey = key.replace(/^\/+/, '').replace(/\.\./g, '');
  const full = path.join(getEnv().generatedDir, safeKey);
  ensureDir(path.dirname(full));
  return full;
}

export async function putObjectBuffer(
  key: string,
  body: Buffer,
  contentType: string
): Promise<void> {
  if (isS3Enabled()) {
    await getS3Client().send(
      new PutObjectCommand({
        Bucket: getS3BucketName(),
        Key: fullS3Key(key),
        Body: body,
        ContentType: contentType,
      })
    );
    return;
  }
  fs.writeFileSync(localPathForKey(key), body);
}

export async function putObjectJson(key: string, data: unknown): Promise<void> {
  const text = JSON.stringify(data, null, 2);
  await putObjectBuffer(key, Buffer.from(text, 'utf8'), 'application/json; charset=utf-8');
}

export async function getObjectBuffer(key: string): Promise<Buffer | null> {
  if (isS3Enabled()) {
    try {
      const resp = await getS3Client().send(
        new GetObjectCommand({
          Bucket: getS3BucketName(),
          Key: fullS3Key(key),
        })
      );
      if (!resp.Body) return null;
      const bytes = await resp.Body.transformToByteArray();
      return Buffer.from(bytes);
    } catch (err) {
      const code = (err as { name?: string; $metadata?: { httpStatusCode?: number } })?.name;
      const status = (err as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
      if (code === 'NoSuchKey' || status === 404) return null;
      throw err;
    }
  }
  const full = localPathForKey(key);
  if (!fs.existsSync(full)) return null;
  return fs.readFileSync(full);
}

export interface StorageStreamResult {
  body: ReadableStream<Uint8Array>;
  contentLength?: number;
  contentRange?: string;
  contentType?: string;
  status: 200 | 206;
}

export async function getObjectStream(
  key: string,
  rangeHeader?: string | null
): Promise<StorageStreamResult | null> {
  if (isS3Enabled()) {
    try {
      const resp = await getS3Client().send(
        new GetObjectCommand({
          Bucket: getS3BucketName(),
          Key: fullS3Key(key),
          Range: rangeHeader || undefined,
        })
      );
      if (!resp.Body) return null;
      const webStream = resp.Body.transformToWebStream() as ReadableStream<Uint8Array>;
      return {
        body: webStream,
        contentLength: resp.ContentLength,
        contentRange: resp.ContentRange,
        contentType: resp.ContentType,
        status: resp.ContentRange ? 206 : 200,
      };
    } catch (err) {
      const code = (err as { name?: string; $metadata?: { httpStatusCode?: number } })?.name;
      const status = (err as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
      if (code === 'NoSuchKey' || status === 404) return null;
      throw err;
    }
  }

  const full = localPathForKey(key);
  if (!fs.existsSync(full)) return null;
  const stat = fs.statSync(full);

  if (rangeHeader) {
    const parts = rangeHeader.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
    const clampedStart = Number.isFinite(start) ? Math.max(0, Math.min(start, stat.size - 1)) : 0;
    const clampedEnd = Number.isFinite(end) ? Math.max(clampedStart, Math.min(end, stat.size - 1)) : stat.size - 1;
    const chunkSize = clampedEnd - clampedStart + 1;
    const nodeStream = fs.createReadStream(full, { start: clampedStart, end: clampedEnd });
    const webStream = new ReadableStream<Uint8Array>({
      start(controller) {
        nodeStream.on('data', (chunk) => controller.enqueue(chunk instanceof Buffer ? chunk : Buffer.from(chunk)));
        nodeStream.on('end', () => controller.close());
        nodeStream.on('error', (err) => controller.error(err));
      },
      cancel() {
        nodeStream.destroy();
      },
    });
    return {
      body: webStream,
      contentLength: chunkSize,
      contentRange: `bytes ${clampedStart}-${clampedEnd}/${stat.size}`,
      status: 206,
    };
  }

  const nodeStream = fs.createReadStream(full);
  const webStream = new ReadableStream<Uint8Array>({
    start(controller) {
      nodeStream.on('data', (chunk) => controller.enqueue(chunk instanceof Buffer ? chunk : Buffer.from(chunk)));
      nodeStream.on('end', () => controller.close());
      nodeStream.on('error', (err) => controller.error(err));
    },
    cancel() {
      nodeStream.destroy();
    },
  });
  return {
    body: webStream,
    contentLength: stat.size,
    status: 200,
  };
}

export async function getObjectJson<T>(key: string): Promise<T | null> {
  const buf = await getObjectBuffer(key);
  if (!buf) return null;
  try {
    return JSON.parse(buf.toString('utf8').replace(/^\uFEFF/, '')) as T;
  } catch {
    return null;
  }
}

export async function deleteObjectKey(key: string): Promise<void> {
  if (isS3Enabled()) {
    await getS3Client().send(
      new DeleteObjectCommand({
        Bucket: getS3BucketName(),
        Key: fullS3Key(key),
      })
    );
    return;
  }
  const full = localPathForKey(key);
  if (fs.existsSync(full)) fs.unlinkSync(full);
}

export async function listObjectKeys(prefix: string): Promise<string[]> {
  if (isS3Enabled()) {
    const pfx = getS3Prefix();
    const keys: string[] = [];
    let continuationToken: string | undefined;
    do {
      const resp = await getS3Client().send(
        new ListObjectsV2Command({
          Bucket: getS3BucketName(),
          Prefix: fullS3Key(prefix),
          ContinuationToken: continuationToken,
        })
      );
      for (const obj of resp.Contents || []) {
        if (obj.Key) {
          keys.push(pfx && obj.Key.startsWith(pfx) ? obj.Key.slice(pfx.length) : obj.Key);
        }
      }
      continuationToken = resp.IsTruncated ? resp.NextContinuationToken : undefined;
    } while (continuationToken);
    return keys;
  }

  const baseDir = path.join(getEnv().generatedDir, prefix.replace(/^\/+/, ''));
  if (!fs.existsSync(baseDir)) return [];
  const entries = fs.readdirSync(baseDir);
  return entries.map((f) => path.posix.join(prefix.replace(/\/+$/, ''), f));
}

/**
 * Reads a JSON object with its ETag, for compare-and-swap updates with putObjectJsonIfMatch.
 * Without S3 (local development) the ETag is empty and writes are not guarded.
 */
export async function getObjectJsonWithEtag<T>(key: string): Promise<{ data: T; etag: string } | null> {
  if (!isS3Enabled()) {
    const data = await getObjectJson<T>(key);
    return data ? { data, etag: '' } : null;
  }
  try {
    const resp = await getS3Client().send(
      new GetObjectCommand({ Bucket: getS3BucketName(), Key: fullS3Key(key) })
    );
    if (!resp.Body) return null;
    const text = Buffer.from(await resp.Body.transformToByteArray()).toString('utf8').replace(/^\uFEFF/, '');
    return { data: JSON.parse(text) as T, etag: resp.ETag ?? '' };
  } catch (err) {
    if (isMissing(err)) return null;
    throw err;
  }
}

/**
 * Writes JSON only if the object is still the version that was read (etag), or only if it does
 * not exist yet (etag null). Returns false when another writer got there first.
 */
export async function putObjectJsonIfMatch(key: string, data: unknown, etag: string | null): Promise<boolean> {
  if (!isS3Enabled()) {
    await putObjectJson(key, data);
    return true;
  }
  try {
    await getS3Client().send(
      new PutObjectCommand({
        Bucket: getS3BucketName(),
        Key: fullS3Key(key),
        Body: Buffer.from(JSON.stringify(data, null, 2), 'utf8'),
        ContentType: 'application/json; charset=utf-8',
        ...(etag ? { IfMatch: etag } : { IfNoneMatch: '*' }),
      })
    );
    return true;
  } catch (err) {
    const name = (err as { name?: string })?.name;
    const status = (err as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
    if (status === 412 || status === 409 || name === 'PreconditionFailed' || name === 'ConditionalRequestConflict') return false;
    throw err;
  }
}