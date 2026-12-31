import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { getObjectStream } from '@/lib/storage';

export const runtime = 'nodejs';

const MIME_MAP: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.pdf': 'application/pdf',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

const VALID_KINDS = new Set(['uploads', 'audio', 'outputs', 'clips']);

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ kind: string; name: string }> }
) {
  const { kind, name } = await context.params;
  if (!VALID_KINDS.has(kind)) {
    return NextResponse.json({ error: 'Invalid media kind' }, { status: 400 });
  }
  if (!/^[a-zA-Z0-9._-]+$/.test(name)) {
    return NextResponse.json({ error: 'Invalid filename' }, { status: 400 });
  }

  const key = `${kind}/${name}`;
  const range = req.headers.get('range');
  const streamRes = await getObjectStream(key, range);
  if (!streamRes) {
    return NextResponse.json({ error: 'File not found' }, { status: 404 });
  }

  const ext = path.extname(name).toLowerCase();
  // Never trust the uploader's stored content type: unknown types download as binary.
  const contentType = MIME_MAP[ext] ?? 'application/octet-stream';
  const headers: Record<string, string> = {
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff',
  };
  if (streamRes.contentLength !== undefined) {
    headers['Content-Length'] = String(streamRes.contentLength);
  }
  if (streamRes.contentRange) {
    headers['Content-Range'] = streamRes.contentRange;
  }
  if (req.nextUrl.searchParams.get('download') === '1' || !MIME_MAP[ext]) {
    headers['Content-Disposition'] = `attachment; filename="${name}"`;
  }

  return new Response(streamRes.body, {
    status: streamRes.status,
    headers,
  });
}
