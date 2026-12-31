import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { NextRequest, NextResponse } from 'next/server';
import { promptMotionEnabled } from '@/lib/features';
import { getS3BucketName, getS3Prefix, getS3Region, isS3Enabled } from '@/lib/storage';

export const runtime = 'nodejs';

const FILES = new Set(['poster.webp', 'preview.mp4', 'video.mp4']);
let client: S3Client | null = null;

/** Redirects to a short-lived S3 link, so large videos do not stream through the app. */
export async function GET(_req: NextRequest, context: { params: Promise<{ slug: string; file: string }> }) {
  const { slug, file } = await context.params;
  if (!promptMotionEnabled() || !isS3Enabled() || !/^[a-zA-Z0-9_-]+$/.test(slug) || !FILES.has(file)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  client ??= new S3Client({ region: getS3Region() });
  const url = await getSignedUrl(
    client,
    new GetObjectCommand({
      Bucket: getS3BucketName(),
      Key: `${getS3Prefix()}skills/prompt-motion/${slug}/${file}`,
    }),
    { expiresIn: 3600 }
  );
  return new NextResponse(null, { status: 302, headers: { Location: url, 'Cache-Control': 'private, max-age=1800' } });
}
