import fs from 'node:fs';
import path from 'node:path';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { ensureDir, getEnv } from './env';

let cachedClient: S3Client | null = null;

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
