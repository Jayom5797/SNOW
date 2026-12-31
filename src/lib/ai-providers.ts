import {
  PollyClient,
  SynthesizeSpeechCommand,
  type VoiceId,
} from '@aws-sdk/client-polly';
import {
  GetTranscriptionJobCommand,
  StartTranscriptionJobCommand,
  TranscribeClient,
} from '@aws-sdk/client-transcribe';
import { getS3BucketName, getS3Region, isS3Enabled, putObjectBuffer } from './storage';

export type GenerationProvider = 'gemini';
export type TtsProvider = 'gemini' | 'polly';

export interface ProviderStatus {
  generationProvider: GenerationProvider;
  bedrockEnabled: boolean;
  bedrockNote: string;
  ttsProvider: TtsProvider;
  pollyVoiceId: string;
  transcribeEnabled: boolean;
}

export function getProviderStatus(): ProviderStatus {
  const ttsRaw = (process.env.TTS_PROVIDER || 'gemini').trim().toLowerCase();
  const ttsProvider: TtsProvider = ttsRaw === 'polly' ? 'polly' : 'gemini';
  return {
    generationProvider: 'gemini',
    bedrockEnabled: Boolean(process.env.BEDROCK_MODEL_ID?.trim()),
    bedrockNote: process.env.BEDROCK_MODEL_ID?.trim()
      ? 'Amazon Nova selects skills and plans; Google Gemini generates the storyboard, voice and edits.'
      : 'BEDROCK_MODEL_ID is not set, so skills are matched by keywords. Google Gemini handles generation.',
    ttsProvider,
    pollyVoiceId: process.env.POLLY_VOICE_ID?.trim() || 'Matthew',
    transcribeEnabled:
      process.env.TRANSCRIBE_ENABLED?.trim().toLowerCase() === 'true' && isS3Enabled(),
  };
}

let cachedPolly: PollyClient | null = null;
let cachedTranscribe: TranscribeClient | null = null;

function getPollyClient(): PollyClient {
  if (!cachedPolly) {
    cachedPolly = new PollyClient({
      region: process.env.AWS_REGION?.trim() || getS3Region(),
      maxAttempts: 4,
    });
  }
  return cachedPolly;
}

function getTranscribeClient(): TranscribeClient {
  if (!cachedTranscribe) {
    cachedTranscribe = new TranscribeClient({
      region: process.env.AWS_REGION?.trim() || getS3Region(),
      maxAttempts: 4,
    });
  }
  return cachedTranscribe;
}

/**
 * Optional Amazon Polly narration synthesizer.
 * Active only when TTS_PROVIDER=polly or explicitly requested with provider="polly".
 * Saves MP3 to S3 (or local generated/audio/ fallback).
 */
export async function synthesizeWithPolly(options: {
  jobId: string;
  text: string;
  voiceId?: string;
}): Promise<{ audioUrl: string; contentType: string; key: string; voiceId: string }> {
  const voiceId = (options.voiceId?.trim() || process.env.POLLY_VOICE_ID?.trim() || 'Matthew') as VoiceId;
  const trimmed = options.text.trim().slice(0, 3000);
  if (!trimmed) {
    throw new Error('No narration text provided for Amazon Polly.');
  }

  const resp = await getPollyClient().send(
    new SynthesizeSpeechCommand({
      Engine: 'neural',
      OutputFormat: 'mp3',
      VoiceId: voiceId,
      Text: trimmed,
    })
  );

  if (!resp.AudioStream) {
    throw new Error('Amazon Polly returned an empty audio stream.');
  }

  const bytes = await resp.AudioStream.transformToByteArray();
  const buf = Buffer.from(bytes);
  const filename = `${options.jobId}-polly.mp3`;
  const key = `audio/${filename}`;
  await putObjectBuffer(key, buf, 'audio/mpeg');

  return {
    audioUrl: `/api/media/audio/${filename}`,
    contentType: 'audio/mpeg',
    key,
    voiceId,
  };
}

/**
 * Optional Amazon Transcribe starter for recordings already uploaded to S3.
 */
export async function startRecordingTranscription(options: {
  s3Key: string;
  languageCode?: string;
}): Promise<{ jobName: string; status: string }> {
  if (!isS3Enabled()) {
    throw new Error('Amazon Transcribe requires S3 storage (BUCKET_NAME) to be configured.');
  }
  const bucket = getS3BucketName();
  const cleanKey = options.s3Key.replace(/^\/+/, '');
  const jobName = `snow-studio-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const ext = cleanKey.split('.').pop()?.toLowerCase() || 'mp3';
  const mediaFormat =
    ext === 'wav' || ext === 'flac' || ext === 'ogg' || ext === 'mp4' || ext === 'webm'
      ? ext
      : 'mp3';

  const resp = await getTranscribeClient().send(
    new StartTranscriptionJobCommand({
      TranscriptionJobName: jobName,
      LanguageCode: (options.languageCode || 'en-US') as 'en-US',
      MediaFormat: mediaFormat,
      Media: {
        MediaFileUri: `s3://${bucket}/${cleanKey}`,
      },
      OutputBucketName: bucket,
      OutputKey: `transcripts/${jobName}.json`,
    })
  );

  return {
    jobName,
    status: resp.TranscriptionJob?.TranscriptionJobStatus || 'IN_PROGRESS',
  };
}

export async function getRecordingTranscriptionStatus(jobName: string): Promise<{
  jobName: string;
  status: string;
  transcriptFileUri?: string;
  failureReason?: string;
}> {
  const resp = await getTranscribeClient().send(
    new GetTranscriptionJobCommand({
      TranscriptionJobName: jobName,
    })
  );
  const job = resp.TranscriptionJob;
  return {
    jobName,
    status: job?.TranscriptionJobStatus || 'UNKNOWN',
    transcriptFileUri: job?.Transcript?.TranscriptFileUri,
    failureReason: job?.FailureReason,
  };
}
