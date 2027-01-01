import { NextRequest, NextResponse } from 'next/server';
import { loginRequired } from '@/lib/access';
import { getCurrentSessionUser } from '@/lib/auth';
import type { ResourceItem } from '@/lib/schemas';
import { deleteObjectKey, getObjectSize, getObjectStart } from '@/lib/storage';
import {
  buildResourceItem,
  classifyResource,
  hasTextPreview,
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_FILES,
  parseUploadName,
  uploadContentType,
  verifyUploadToken,
} from '@/lib/uploads';

export const runtime = 'nodejs';

interface CompleteFile {
  id?: unknown;
  filename?: unknown;
  name?: unknown;
  size?: unknown;
  type?: unknown;
  token?: unknown;
}

/**
 * Step 2 of a direct upload: confirms each file reached S3 with the size that was signed for,
 * then returns the same resource records /api/upload returns.
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentSessionUser();
    if (!user) return loginRequired();

    const body = (await req.json().catch(() => null)) as { files?: CompleteFile[] } | null;
    const files: CompleteFile[] = body && Array.isArray(body.files) ? body.files : [];
    if (!files.length || files.length > MAX_UPLOAD_FILES) {
      return NextResponse.json({ error: 'No files provided.' }, { status: 400 });
    }

    const resources: ResourceItem[] = [];
    for (const file of files) {
      const id = typeof file.id === 'string' ? file.id : '';
      const filename = typeof file.filename === 'string' ? file.filename : '';
      const name = typeof file.name === 'string' ? file.name.slice(0, 200) : '';
      const size = typeof file.size === 'number' ? file.size : NaN;
      const type = uploadContentType(typeof file.type === 'string' ? file.type : undefined);
      const token = typeof file.token === 'string' ? file.token : '';

      if (
        !id ||
        !name ||
        parseUploadName(filename) !== id ||
        !verifyUploadToken(token, user.id, filename, size, type)
      ) {
        return NextResponse.json({ error: 'This upload could not be verified.' }, { status: 400 });
      }

      const key = `uploads/${filename}`;
      const stored = await getObjectSize(key);
      if (stored === null) {
        return NextResponse.json({ error: `${name} did not finish uploading.` }, { status: 400 });
      }
      if (stored !== size || stored > MAX_UPLOAD_BYTES) {
        await deleteObjectKey(key).catch(() => undefined);
        return NextResponse.json(
          { error: `${name} did not upload correctly. Try again.` },
          { status: 400 }
        );
      }

      const kind = classifyResource(name, type);
      const textSample = hasTextPreview(kind) ? await getObjectStart(key, 24_000) : null;
      resources.push(buildResourceItem({ id, filename, name, mimeType: type, size, textSample }));
    }

    return NextResponse.json({ resources });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Upload failed.' },
      { status: 500 }
    );
  }
}
