import fs from 'node:fs';
import { NextRequest } from 'next/server';
import { alignNarration, encodeWav, parseWav } from '@/lib/studio/audio';
import { putObjectBuffer } from '@/lib/storage';
import { getProviderStatus, synthesizeWithPolly } from '@/lib/ai-providers';
import { generateStoryboardNarration } from '@/lib/gemini-video';
import { requireOwnedJob } from '@/lib/access';
import { withVideoKey } from '@/lib/gemini-keys';
import { keepAliveJson } from '@/lib/keep-alive';
import { updateJobAsync } from '@/lib/job-store';

export const runtime = 'nodejs';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const { job, denied } = await requireOwnedJob(id);
  if (denied) return denied;
  const body = await req.json().catch(() => ({}));

  return keepAliveJson(async () => {
  try {
    const requestedProvider = String(body.provider || '').toLowerCase();
    const usePolly =
      requestedProvider === 'polly' ||
      (!requestedProvider && getProviderStatus().ttsProvider === 'polly');
    const voice = typeof body.voice === 'string' ? body.voice : job.ttsVoice || 'Charon';

    if (usePolly) {
      await updateJobAsync(id, {
        status: 'voicing',
        stageMessage: `Generating narration with Amazon Polly (${voice})...`,
        progress: 35,
        error: undefined,
      });

      const fullScript = job.storyboard.scenes
        .map((s) => s.narration.trim())
        .filter(Boolean)
        .join(' ');

      const polly = await synthesizeWithPolly({
        jobId: id,
        text: fullScript,
        voiceId: body.pollyVoiceId || process.env.POLLY_VOICE_ID || 'Matthew',
      });

      const updated = await updateJobAsync(id, {
        status: 'planned',
        stageMessage: `Voiceover generated with Amazon Polly (${polly.voiceId}).`,
        progress: 100,
        ttsVoice: polly.voiceId,
        narrationAudioUrl: polly.audioUrl,
        error: undefined,
      });
      return { job: updated, audioUrl: polly.audioUrl, provider: 'polly' };
    }

    await updateJobAsync(id, {
      status: 'voicing',
      stageMessage: `Generating Free Tier narration with Gemini TTS (${voice})...`,
      progress: 35,
      error: undefined,
    });

    const { wavPath, publicUrl, keyNumber } = await withVideoKey(job.keyNumber, () =>
      generateStoryboardNarration({ jobId: id, storyboard: job.storyboard, voice })
    );

    const aligned = alignNarration(parseWav(fs.readFileSync(wavPath)), job.storyboard.scenes);
    const track = Buffer.from(encodeWav(aligned.pcm));
    fs.writeFileSync(wavPath, track);
    await putObjectBuffer(`audio/${publicUrl.split('/').pop()}`, track, 'audio/wav');

    const updated = await updateJobAsync(id, {
      storyboard: { ...job.storyboard, studio: { ...job.storyboard.studio, words: aligned.words } },
      status: 'planned',
      stageMessage: 'Voiceover generated and synced.',
      progress: 100,
      ttsVoice: voice,
      narrationAudioPath: wavPath,
      narrationAudioUrl: publicUrl,
      error: undefined,
    });

    return { job: updated, audioUrl: publicUrl, provider: 'gemini', keyNumber };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'TTS narration failed.';
    const updated = await updateJobAsync(id, {
      status: 'planned',
      stageMessage: `Voiceover skipped: ${msg}`,
      error: msg,
    });
    return { error: msg, job: updated };
  }
  });
}
