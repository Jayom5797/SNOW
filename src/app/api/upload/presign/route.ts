import { NextRequest, NextResponse } from 'next/server';
import { loginRequired } from '@/lib/access';
import { getCurrentSessionUser } from '@/lib/auth';
import { isS3Enabled, presignPutUrl } from '@/lib/storage';
import {
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_FILES,
  newUploadName,
  signUploadToken,
  uploadContentType,
} from '@/lib/uploads';

export const runtime = 'nodejs';

interface PresignRequestFile {
  name?: unknown;
  size?: unknown;
  type?: unknown;
}

/**
 * Step 1 of a direct upload: returns one short-lived link per file. The browser sends each file
 * straight to S3, so it never passes through the app's 6 MB request-body limit.
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentSessionUser();
    if (!user) return loginRequired();

    // Without S3 (local development) there is nothing to sign: the client falls back to /api/upload.
    if (!isS3Enabled()) return NextResponse.json({ direct: false });

    const body = (await req.json().catch(() => null)) as { files?: PresignRequestFile[] } | null;
    const requested: PresignRequestFile[] = body && Array.isArray(body.files) ? body.files : [];
    if (!requested.length) {
      return NextResponse.json({ error: 'No files provided.' }, { status: 400 });
    }
    if (requested.length > MAX_UPLOAD_FILES) {
      return NextResponse.json(
        { error: `Attach at most ${MAX_UPLOAD_FILES} files at a time.` },
        { status: 400 }
      );
    }

    const uploads = [];
    for (const file of requested) {
      const name = typeof file.name === 'string' ? file.name.slice(0, 200) : '';
      const size = typeof file.size === 'number' ? file.size : NaN;
      if (!name || !Number.isFinite(size) || size <= 0) {
        return NextResponse.json({ error: 'Each file needs a name and a size.' }, { status: 400 });
      }
      if (size > MAX_UPLOAD_BYTES) {
        return NextResponse.json(
          { error: `${name} exceeds the ${MAX_UPLOAD_BYTES / 1024 / 1024} MB upload limit.` },
          { status: 400 }
        );
      }
      const type = uploadContentType(typeof file.type === 'string' ? file.type : undefined);
      const { id, filename } = newUploadName(name);
      uploads.push({
        id,
        filename,
        name,
        size,
        type,
        url: await presignPutUrl(`uploads/${filename}`, type),
        token: signUploadToken(user.id, filename, size, type),
      });
    }

    return NextResponse.json({ direct: true, uploads });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Could not prepare the upload.' },
      { status: 500 }
    );
  }
}
