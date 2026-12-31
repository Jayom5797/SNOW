import fs from 'node:fs';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { ensureDir, getEnv } from '@/lib/env';
import { encodeFramesToMp4 } from '@/lib/ffmpeg';
import { getJobAsync, updateJobAsync } from '@/lib/job-store';
import { getObjectBuffer, isS3Enabled, putObjectBuffer } from '@/lib/storage';

export const runtime = 'nodejs';

/**
 * Chunked deterministic frame upload + FFmpeg H.264 MP4 muxer.
 * Actions:
 *   - POST with formData action="chunk": uploads JPEG frames (frame_00000.jpg ...)
 *   - POST with JSON action="finalize": encodes all uploaded frames + optional Gemini TTS WAV -> MP4
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const job = await getJobAsync(id);
  if (!job) {
    return NextResponse.json({ error: 'Job not found' }, { status: 404 });
  }

  const env = getEnv();
  const framesDir = path.join(env.clipsDir, `frames-${id}`);
  const contentType = req.headers.get('content-type') || '';

  try {
    if (contentType.includes('multipart/form-data')) {
      const form = await req.formData();
      const reset = form.get('reset') === 'true';
      if (reset && fs.existsSync(framesDir)) {
        fs.rmSync(framesDir, { recursive: true, force: true });
      }
      ensureDir(framesDir);

      const frames = form.getAll('frames');
      let savedCount = 0;
      for (const entry of frames) {
        if (!(entry instanceof File)) continue;
        const rawName = path.basename(entry.name);
        if (!/^frame_\d{5}\.jpg$/.test(rawName)) continue;
        const buf = Buffer.from(await entry.arrayBuffer());
        fs.writeFileSync(path.join(framesDir, rawName), buf);
        savedCount += 1;
      }

      return NextResponse.json({ ok: true, savedCount });
    }

    const body = await req.json();
    if (body.action === 'finalize') {
      const fps = Math.max(12, Math.min(30, Number(body.fps) || 24));
      const totalDurationSec = Number(body.totalDurationSec) || job.storyboard.totalDurationSec;

      if (!fs.existsSync(framesDir)) {
        return NextResponse.json(
          { error: 'No rendered frames found for export.' },
          { status: 400 }
        );
      }

      await updateJobAsync(id, {
        status: 'muxing',
        stageMessage: 'Encoding H.264 MP4 with local FFmpeg 9.1...',
        progress: 90,
        error: undefined,
      });

      let audioPath: string | undefined;
      if (job.includeNarration && job.narrationAudioUrl) {
        if (job.narrationAudioPath && fs.existsSync(job.narrationAudioPath)) {
          audioPath = job.narrationAudioPath;
        } else if (isS3Enabled()) {
          const audioName = path.basename(job.narrationAudioUrl);
          const buf = await getObjectBuffer(`audio/${audioName}`);
          if (buf) {
            ensureDir(env.audioDir);
            const localWav = path.join(env.audioDir, audioName);
            fs.writeFileSync(localWav, buf);
            audioPath = localWav;
          }
        }
      }

      ensureDir(env.outputsDir);
      const outFilename = `${id}.mp4`;
      const outputPath = path.join(env.outputsDir, outFilename);

      await encodeFramesToMp4({
        framesDir,
        fps,
        audioPath,
        outputPath,
        totalDurationSec,
      });

      if (isS3Enabled() && fs.existsSync(outputPath)) {
        await putObjectBuffer(`outputs/${outFilename}`, fs.readFileSync(outputPath), 'video/mp4');
      }

      // Clean up temporary JPEG frame sequence to save disk space
      try {
        fs.rmSync(framesDir, { recursive: true, force: true });
      } catch {
        // ignore cleanup error
      }

      const videoUrl = `/api/media/outputs/${outFilename}`;
      const updated = await updateJobAsync(id, {
        status: 'completed',
        stageMessage: 'MP4 export ready to watch and download.',
        progress: 100,
        outputVideoPath: outputPath,
        outputVideoUrl: videoUrl,
        error: undefined,
      });

      return NextResponse.json({ ok: true, videoUrl, job: updated });
    }

    return NextResponse.json({ error: 'Unknown export action.' }, { status: 400 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'MP4 export failed.';
    await updateJobAsync(id, {
      status: 'failed',
      stageMessage: msg,
      error: msg,
    });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
