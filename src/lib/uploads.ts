import crypto from 'node:crypto';
import path from 'node:path';
import { getEnv } from './env';
import type { ResourceItem } from './schemas';
import { safeId } from './utils';

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
export const MAX_UPLOAD_FILES = 10;
const TEXT_PREVIEW_CHARS = 6000;

export function classifyResource(name: string, mime: string): ResourceItem['kind'] {
  const lower = name.toLowerCase();
  if (mime.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/.test(lower)) return 'image';
  if (mime === 'application/pdf' || lower.endsWith('.pdf')) return 'pdf';
  if (mime === 'application/json' || lower.endsWith('.json')) return 'json';
  if (/\.(ts|tsx|js|jsx|py|go|rs|java|css|html|sql|yml|yaml|sh|mjs)$/.test(lower)) return 'code';
  return 'text';
}

export function hasTextPreview(kind: ResourceItem['kind']): boolean {
  return kind === 'text' || kind === 'code' || kind === 'json';
}

/** A new resource id and the stored file name built from it (the client's name is never used as a path). */
export function newUploadName(originalName: string): { id: string; filename: string } {
  const id = safeId('res');
  const ext = path.extname(originalName).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 12);
  return { id, filename: `${id}${ext}` };
}

/** Matches only names made by newUploadName, and returns the id part. */
export function parseUploadName(filename: string): string | null {
  const match = /^(res-[a-z0-9]+-[a-z0-9]+)(\.[a-zA-Z0-9]*)?$/.exec(filename);
  return match ? match[1] : null;
}

export function uploadContentType(type: string | undefined): string {
  const clean = (type || '').trim().toLowerCase();
  return /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(clean) ? clean : 'application/octet-stream';
}

function signingSecret(): string | null {
  const secret = process.env.SNOW_SESSION_SECRET?.trim();
  if (secret) return secret;
  return process.env.NODE_ENV === 'production' ? null : 'snow-studio-local-dev-only';
}

function tokenPayload(userId: string, filename: string, size: number, contentType: string) {
  return `upload|${userId}|${filename}|${size}|${contentType}`;
}

/** Ties a direct upload to the user who asked for it, so nobody can claim another user's file. */
export function signUploadToken(
  userId: string,
  filename: string,
  size: number,
  contentType: string
): string {
  const secret = signingSecret();
  if (!secret) throw new Error('Uploads are unavailable: SNOW_SESSION_SECRET is not configured.');
  return crypto
    .createHmac('sha256', secret)
    .update(tokenPayload(userId, filename, size, contentType))
    .digest('base64url');
}

export function verifyUploadToken(
  token: string,
  userId: string,
  filename: string,
  size: number,
  contentType: string
): boolean {
  const secret = signingSecret();
  if (!secret || !token) return false;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(tokenPayload(userId, filename, size, contentType))
    .digest('base64url');
  const given = Buffer.from(token);
  const wanted = Buffer.from(expected);
  return given.length === wanted.length && crypto.timingSafeEqual(given, wanted);
}

export function buildResourceItem(input: {
  id: string;
  filename: string;
  name: string;
  mimeType: string;
  size: number;
  textSample?: Buffer | null;
}): ResourceItem {
  const kind = classifyResource(input.name, input.mimeType);
  return {
    id: input.id,
    name: input.name,
    mimeType: input.mimeType,
    size: input.size,
    kind,
    textPreview:
      hasTextPreview(kind) && input.textSample
        ? input.textSample.toString('utf8').slice(0, TEXT_PREVIEW_CHARS)
        : undefined,
    storedPath: path.join(getEnv().uploadsDir, input.filename),
    publicUrl: `/api/media/uploads/${input.filename}`,
  };
}
