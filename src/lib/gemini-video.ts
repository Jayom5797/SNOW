import fs from 'node:fs';
import path from 'node:path';
import { ensureDir, getEnv } from './env';
import { withGemini } from './gemini-keys';
import { concatWavFiles, extractLastFramePng } from './ffmpeg';
import { putObjectBuffer } from './storage';
import type { AspectRatio, Storyboard } from './schemas';

function wrapPcmAsWav(pcm: Buffer, sampleRate = 24000, channels = 1, bitsPerSample = 16): Buffer {
  // If already a RIFF WAV file, return directly
  if (pcm.length > 12 && pcm.subarray(0, 4).toString('ascii') === 'RIFF') {
    return pcm;
  }
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

export async function generateVoiceoverWavForScript(options: {
  jobId: string;
  scriptText: string;
  voice?: string;
}): Promise<{ wavPath: string; publicUrl: string; keyNumber: number }> {
  const env = getEnv();
  if (!env.hasApiKey) {
    throw new Error('GEMINI_API_KEY is not configured in video-studio/.env.local');
  }

  ensureDir(env.audioDir);
  let keyNumber = 0;
  const voice = options.voice || env.ttsVoice || 'Kore';

  const interaction = await withGemini(env.ttsModel, (ai) => (ai as unknown as {
    interactions: {
      create: (args: Record<string, unknown>, options?: Record<string, unknown>) => Promise<{
        output_audio?: { data?: string; mime_type?: string };
        outputs?: Array<{ type?: string; data?: string }>;
        steps?: Array<{ type?: string; content?: Array<{ type?: string; data?: string }> }>;
      }>;
    };
  }).interactions.create({
    model: env.ttsModel,
    input: [
      {
        type: 'user_input',
        content: [
          {
            type: 'text',
            text: options.scriptText,
            annotations: [
              {
                type: 'speech_metadata',
                style: 'clear cinematic narrator with steady pacing',
              },
            ],
          },
        ],
      },
    ],
    response_format: {
      type: 'audio',
    },
    generation_config: {
      speech_config: [{ voice }],
    },
  }, { retries: { strategy: 'none' } }), { httpOptions: { apiVersion: 'v1beta' } }, { onKey: (n) => (keyNumber = n) });

  const stepAudio = interaction.steps
    ?.filter((s) => s.type === 'model_output')
    .flatMap((s) => s.content ?? [])
    .filter((c) => c.type === 'audio' && c.data)
    .pop()?.data;

  const audioBase64 =
    interaction.output_audio?.data ||
    interaction.outputs?.find((o) => o.type === 'audio' && o.data)?.data ||
    stepAudio ||
    '';

  if (!audioBase64) {
    throw new Error('Gemini TTS returned no audio data.');
  }

  const rawBuf = Buffer.from(audioBase64, 'base64');
  const wavBuf = wrapPcmAsWav(rawBuf, 24000, 1, 16);
  const filename = `${options.jobId}-narration.wav`;
  const wavPath = path.join(env.audioDir, filename);
  fs.writeFileSync(wavPath, wavBuf);
  await putObjectBuffer(`audio/${filename}`, wavBuf, 'audio/wav');

  return {
    wavPath,
    publicUrl: `/api/media/audio/${filename}`,
    keyNumber,
  };
}

export async function generateStoryboardNarration(options: {
  jobId: string;
  storyboard: Storyboard;
  voice?: string;
}): Promise<{ wavPath: string; publicUrl: string; keyNumber: number }> {
  const fullScript = options.storyboard.scenes
    .map((s) => s.narration.trim())
    .filter(Boolean)
    .join('\n\n');

  if (!fullScript) {
    throw new Error('No narration script found in storyboard scenes.');
  }

  // Generate single cohesive voiceover track (uses only 1 Free Tier TTS call!)
  try {
    return await generateVoiceoverWavForScript({
      jobId: options.jobId,
      scriptText: fullScript,
      voice: options.voice,
    });
  } catch (err) {
    if ((err as { status?: number }).status === 429) throw err;
    // If single call hits length limit on 90s scripts, fall back to concatenating halves
    if (options.storyboard.scenes.length >= 4) {
      const mid = Math.ceil(options.storyboard.scenes.length / 2);
      const env = getEnv();
      const firstHalf = options.storyboard.scenes
        .slice(0, mid)
        .map((s) => s.narration)
        .join('\n\n');
      const secondHalf = options.storyboard.scenes
        .slice(mid)
        .map((s) => s.narration)
        .join('\n\n');
      const partA = await generateVoiceoverWavForScript({
        jobId: `${options.jobId}-a`,
        scriptText: firstHalf,
        voice: options.voice,
      });
      const partB = await generateVoiceoverWavForScript({
        jobId: `${options.jobId}-b`,
        scriptText: secondHalf,
        voice: options.voice,
      });
      const merged = path.join(env.audioDir, `${options.jobId}-narration.wav`);
      await concatWavFiles(
        [partA.wavPath, partB.wavPath],
        merged,
        path.join(env.audioDir, `tmp-${options.jobId}`)
      );
      await putObjectBuffer(
        `audio/${path.basename(merged)}`,
        fs.readFileSync(merged),
        'audio/wav'
      );
      return {
        wavPath: merged,
        publicUrl: `/api/media/audio/${path.basename(merged)}`,
        keyNumber: partB.keyNumber,
      };
    }
    throw err;
  }
}

export async function generateOmniClipSegment(options: {
  prompt: string;
  durationSec: number;
  aspectRatio: AspectRatio;
  outputPath: string;
  referenceImagePath?: string;
}): Promise<string> {
  const env = getEnv();
  if (!env.hasApiKey) {
    throw new Error('GEMINI_API_KEY is not configured in video-studio/.env.local');
  }

  ensureDir(path.dirname(options.outputPath));
  const clampedDuration = Math.max(3, Math.min(15, Math.round(options.durationSec)));
  const input: unknown =
    options.referenceImagePath && fs.existsSync(options.referenceImagePath)
      ? [
          {
            type: 'image',
            data: fs.readFileSync(options.referenceImagePath).toString('base64'),
            mime_type: 'image/png',
          },
          { type: 'text', text: options.prompt },
        ]
      : options.prompt;

  const interaction = await withGemini(env.videoModel, (ai) => (ai as unknown as {
    interactions: {
      create: (args: Record<string, unknown>, options?: Record<string, unknown>) => Promise<{
        output_video?: { data?: string };
      }>;
    };
  }).interactions.create({
    model: env.videoModel,
    input,
    response_format: {
      type: 'video',
      duration: `${clampedDuration}s`,
      aspect_ratio: options.aspectRatio,
    },
  }, { retries: { strategy: 'none' } }));

  const data = interaction.output_video?.data;
  if (!data) {
    throw new Error(
      `No video returned from ${env.videoModel}. Remember gemini-omni-1.2-flash requires a Paid Tier billing account.`
    );
  }

  fs.writeFileSync(options.outputPath, Buffer.from(data, 'base64'));
  return options.outputPath;
}

export async function extractContinuityFrame(
  clipPath: string,
  framePath: string
): Promise<string> {
  await extractLastFramePng(clipPath, framePath);
  return framePath;
}
