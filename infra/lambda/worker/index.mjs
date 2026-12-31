import { DeleteObjectsCommand, ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';

const s3 = new S3Client({});

/**
 * Snow Studio background worker Lambda.
 * Handles scheduled daily clean-up of expired temporary uploads/clips and future async jobs.
 * Intentionally uses NO Amazon Bedrock calls (generation remains on Google AI Studio Free Tier).
 */
export async function handler(event) {
  const action = event?.action || 'health';
  const bucket = process.env.BUCKET_NAME;
  const ttlDays = Math.max(1, Number(process.env.TEMP_TTL_DAYS || '7'));

  if (action === 'cleanup') {
    if (!bucket) return { ok: false, reason: 'Missing BUCKET_NAME' };
    const cutoffMs = Date.now() - ttlDays * 24 * 60 * 60 * 1000;
    const prefixes = ['clips/', 'tmp/'];
    let deleted = 0;

    for (const prefix of prefixes) {
      const listed = await s3.send(
        new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix })
      );
      const stale = (listed.Contents || [])
        .filter((obj) => obj.Key && obj.LastModified && obj.LastModified.getTime() < cutoffMs)
        .map((obj) => ({ Key: obj.Key }));

      if (stale.length > 0) {
        await s3.send(
          new DeleteObjectsCommand({
            Bucket: bucket,
            Delete: { Objects: stale, Quiet: true },
          })
        );
        deleted += stale.length;
      }
    }
    return { ok: true, action: 'cleanup', deleted, ttlDays };
  }

  return {
    ok: true,
    action,
    stage: process.env.STAGE || 'preview',
    aiProvider: 'gemini',
    bedrockEnabled: false,
  };
}
