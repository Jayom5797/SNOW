import { NextRequest, NextResponse } from 'next/server';
import { getProviderStatus, synthesizeWithPolly } from '@/lib/ai-providers';
import { generateStoryboardNarration } from '@/lib/gemini-video';
import { getJobAsync, updateJobAsync } from '@/lib/job-store';

export const runtime = 'nodejs';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const job = await getJobAsync(id);
  if (!job) {
    return NextResponse.json({ error: 'Job not found' }, { status: 404 });
  }

  try {
    const body = await req.json().catch(() => ({}));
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
      return NextResponse.json({ job: updated, audioUrl: polly.audioUrl, provider: 'polly' });
    }

    await updateJobAsync(id, {
      status: 'voicing',
      stageMessage: `Generating Free Tier narration with Gemini TTS (${voice})...`,
      progress: 35,
      error: undefined,
    });

    const { wavPath, publicUrl } = await generateStoryboardNarration({
      jobId: id,
      storyboard: job.storyboard,
      voice,
    });

    const updated = await updateJobAsync(id, {
      status: 'planned',
      stageMessage: 'Voiceover generated and synced.',
      progress: 100,
      ttsVoice: voice,
      narrationAudioPath: wavPath,
      narrationAudioUrl: publicUrl,
      error: undefined,
    });

    return NextResponse.json({ job: updated, audioUrl: publicUrl, provider: 'gemini' });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'TTS narration failed.';
    const updated = await updateJobAsync(id, {
      status: 'planned',
      stageMessage: `Voiceover skipped: ${msg}`,
      error: msg,
    });
    return NextResponse.json({ error: msg, job: updated }, { status: 500 });
  }
}
