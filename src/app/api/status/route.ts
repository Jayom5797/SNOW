import { NextResponse } from 'next/server';
import { getProviderStatus } from '@/lib/ai-providers';
import { isAmplifyAuthEnabled } from '@/lib/amplify-auth';
import { detectFfmpegPath, getEnv } from '@/lib/env';
import { getCatalogStats, warmSnowCatalogFromS3 } from '@/lib/snow-catalog';
import { getS3BucketName, isS3Enabled } from '@/lib/storage';

export const runtime = 'nodejs';

export async function GET() {
  await warmSnowCatalogFromS3();
  const env = getEnv();
  const ffmpegPath = detectFfmpegPath();
  const stats = getCatalogStats();
  const providers = getProviderStatus();

  return NextResponse.json({
    hasApiKey: env.hasApiKey,
    textModel: env.textModel,
    ttsModel: env.ttsModel,
    videoModel: env.videoModel,
    ttsVoice: env.ttsVoice,
    ffmpegReady: Boolean(ffmpegPath),
    ffmpegPath: ffmpegPath ? 'detected' : null,
    storageMode: isS3Enabled() ? 's3' : 'local',
    s3BucketConfigured: Boolean(getS3BucketName()),
    authMode: isAmplifyAuthEnabled() ? 'amplify-managed' : 'local',
    sesConfigured: Boolean(process.env.SES_FROM_EMAIL?.trim()),
    githubOAuthConfigured: Boolean(
      process.env.GITHUB_CLIENT_ID?.trim() &&
        (process.env.GITHUB_OAUTH_CLIENT_SECRET?.trim() ||
          process.env.GITHUB_CLIENT_SECRET?.trim())
    ),
    providers,
    catalog: stats,
  });
}
