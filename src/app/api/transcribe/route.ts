import { NextRequest, NextResponse } from 'next/server';
import { loginRequired } from '@/lib/access';
import { getCurrentSessionUser } from '@/lib/auth';
import {
  getProviderStatus,
  getRecordingTranscriptionStatus,
  startRecordingTranscription,
} from '@/lib/ai-providers';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  if (!(await getCurrentSessionUser())) return loginRequired();
  const jobName = req.nextUrl.searchParams.get('jobName')?.trim();
  if (!jobName) {
    return NextResponse.json({
      enabled: getProviderStatus().transcribeEnabled,
      note: 'Pass ?jobName=<id> to check an Amazon Transcribe job status.',
    });
  }

  try {
    const result = await getRecordingTranscriptionStatus(jobName);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to check transcription status.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    if (!(await getCurrentSessionUser())) return loginRequired();
    const status = getProviderStatus();
    if (!status.transcribeEnabled) {
      return NextResponse.json(
        {
          error:
            'Amazon Transcribe is optional and disabled. Set TRANSCRIBE_ENABLED=true with S3 BUCKET_NAME configured.',
        },
        { status: 400 }
      );
    }

    const body = await req.json();
    const s3Key = String(body.s3Key || '').trim();
    if (!/^uploads\/[a-zA-Z0-9._-]+$/.test(s3Key)) {
      return NextResponse.json(
        { error: 'Provide an s3Key under uploads/ (e.g. uploads/res-123.wav).' },
        { status: 400 }
      );
    }

    const started = await startRecordingTranscription({
      s3Key,
      languageCode: typeof body.languageCode === 'string' ? body.languageCode : 'en-US',
    });
    return NextResponse.json(started);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to start transcription.' },
      { status: 500 }
    );
  }
}
