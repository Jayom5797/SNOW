import { NextRequest, NextResponse } from 'next/server';
import { loginRequired } from '@/lib/access';
import { getCurrentSessionUser } from '@/lib/auth';
import type { ResourceItem } from '@/lib/schemas';
import { putObjectBuffer } from '@/lib/storage';
import {
  buildResourceItem,
  classifyResource,
  hasTextPreview,
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_FILES,
  newUploadName,
  uploadContentType,
} from '@/lib/uploads';

export const runtime = 'nodejs';

/**
 * Multipart upload through the app. Deployments use /api/upload/presign and /complete instead,
 * because the hosting platform rejects request bodies over about 6 MB. This route is the
 * fallback when S3 is not configured (local development).
 */
export async function POST(req: NextRequest) {
  try {
    if (!(await getCurrentSessionUser())) return loginRequired();
    const form = await req.formData();
    const files = form.getAll('files');
    if (!files.length) {
      return NextResponse.json({ error: 'No files provided.' }, { status: 400 });
    }
    if (files.length > MAX_UPLOAD_FILES) {
      return NextResponse.json(
        { error: `Attach at most ${MAX_UPLOAD_FILES} files at a time.` },
        { status: 400 }
      );
    }

    const items: ResourceItem[] = [];
    for (const entry of files) {
      if (!(entry instanceof File)) continue;
      if (entry.size > MAX_UPLOAD_BYTES) {
        return NextResponse.json(
          { error: `${entry.name} exceeds the ${MAX_UPLOAD_BYTES / 1024 / 1024} MB upload limit.` },
          { status: 400 }
        );
      }

      const { id, filename } = newUploadName(entry.name);
      const buf = Buffer.from(await entry.arrayBuffer());
      const mimeType = uploadContentType(entry.type);
      await putObjectBuffer(`uploads/${filename}`, buf, mimeType);

      items.push(
        buildResourceItem({
          id,
          filename,
          name: entry.name,
          mimeType,
          size: entry.size,
          textSample: hasTextPreview(classifyResource(entry.name, mimeType)) ? buf : null,
        })
      );
    }

    return NextResponse.json({ resources: items });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Upload failed.' },
      { status: 500 }
    );
  }
}
