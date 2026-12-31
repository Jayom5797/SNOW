import fs from 'node:fs';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { loginRequired } from '@/lib/access';
import { getCurrentSessionUser } from '@/lib/auth';
import { ensureDir, getEnv } from '@/lib/env';
import type { ResourceItem } from '@/lib/schemas';
import { isS3Enabled, putObjectBuffer } from '@/lib/storage';
import { safeId } from '@/lib/utils';

export const runtime = 'nodejs';

const MAX_BYTES = 15 * 1024 * 1024;

function classifyResource(name: string, mime: string): ResourceItem['kind'] {
  const lower = name.toLowerCase();
  if (mime.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/.test(lower)) return 'image';
  if (mime === 'application/pdf' || lower.endsWith('.pdf')) return 'pdf';
  if (mime === 'application/json' || lower.endsWith('.json')) return 'json';
  if (/\.(ts|tsx|js|jsx|py|go|rs|java|css|html|sql|yml|yaml|sh|mjs)$/.test(lower)) return 'code';
  return 'text';
}

export async function POST(req: NextRequest) {
  try {
    if (!(await getCurrentSessionUser())) return loginRequired();
    const form = await req.formData();
    const files = form.getAll('files');
    if (!files.length) {
      return NextResponse.json({ error: 'No files provided.' }, { status: 400 });
    }

    const env = getEnv();
    ensureDir(env.uploadsDir);
    const items: ResourceItem[] = [];

    for (const entry of files) {
      if (!(entry instanceof File)) continue;
      if (entry.size > MAX_BYTES) {
        return NextResponse.json(
          { error: `${entry.name} exceeds the 15 MB upload limit.` },
          { status: 400 }
        );
      }

      const id = safeId('res');
      const ext = path.extname(entry.name).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 12);
      const safeFilename = `${id}${ext}`;
      const storedPath = path.join(env.uploadsDir, safeFilename);
      const buf = Buffer.from(await entry.arrayBuffer());
      const mimeType = entry.type || 'application/octet-stream';
      await putObjectBuffer(`uploads/${safeFilename}`, buf, mimeType);
      if (isS3Enabled()) {
        fs.writeFileSync(storedPath, buf);
      }

      const kind = classifyResource(entry.name, mimeType);
      let textPreview: string | undefined;

      if (kind === 'text' || kind === 'code' || kind === 'json') {
        textPreview = buf.toString('utf8').slice(0, 6000);
      }

      items.push({
        id,
        name: entry.name,
        mimeType,
        size: entry.size,
        kind,
        textPreview,
        storedPath,
        publicUrl: `/api/media/uploads/${safeFilename}`,
      });
    }

    return NextResponse.json({ resources: items });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Upload failed.' },
      { status: 500 }
    );
  }
}
