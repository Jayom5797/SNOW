import fs from 'node:fs';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { ensureDir, getEnv } from '@/lib/env';
import { encodeFramesToMp4 } from '@/lib/ffmpeg';
import { requireOwnedJob } from '@/lib/access';
import { updateJobAsync } from '@/lib/job-store';
import {
  deleteObjectKey,
  getObjectBuffer,
  isS3Enabled,
  listObjectKeys,
  putObjectBuffer,
} from '@/lib/storage';
import { probeExport } from '@/lib/ffprobe';
import { keepAliveJson } from '@/lib/keep-alive';
import { encodeWav, parseWav } from '@/lib/studio/audio';
import { mixSoundtrack } from '@/lib/studio/sfx';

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
  const { job, denied } = await requireOwnedJob(id);
  if (denied) return denied;

  const env = getEnv();
  const framesDir = path.join(env.clipsDir, `frames-${id}`);
  const framePrefix = `clips/frames-${id}/`;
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
      if (reset && isS3Enabled()) {
        await Promise.all((await listObjectKeys(framePrefix)).map(deleteObjectKey));
      }
      const uploads: Array<Promise<void>> = [];
      for (const entry of frames) {
        if (!(entry instanceof File)) continue;
        const rawName = path.basename(entry.name);
        if (!/^frame_\d{5}\.jpg$/.test(rawName)) continue;
        const buf = Buffer.from(await entry.arrayBuffer());
        if (isS3Enabled()) uploads.push(putObjectBuffer(`${framePrefix}${rawName}`, buf, 'image/jpeg'));
        else fs.writeFileSync(path.join(framesDir, rawName), buf);
        savedCount += 1;
      }

      await Promise.all(uploads);
      return NextResponse.json({ ok: true, savedCount });
    }

    const body = await req.json();
    if (body.action === 'finalize') {
      const fps = Math.max(12, Math.min(30, Number(body.fps) || 24));
      const totalDurationSec = Number(body.totalDurationSec) || job.storyboard.totalDurationSec;

      const storedFrames = isS3Enabled() ? await listObjectKeys(framePrefix) : [];
      if (!storedFrames.length && !fs.existsSync(framesDir)) {
        return NextResponse.json(
          { error: 'No rendered frames found for export.' },
          { status: 400 }
        );
      }

      await updateJobAsync(id, {
        status: 'muxing',
        stageMessage: 'Encoding H.264 MP4 with FFmpeg...',
        progress: 90,
        error: undefined,
      });

      return keepAliveJson(async () => {
      try {
      ensureDir(framesDir);
      for (let i = 0; i < storedFrames.length; i += 32) {
        await Promise.all(
          storedFrames.slice(i, i + 32).map(async (key) => {
            const frame = await getObjectBuffer(key);
            if (frame) fs.writeFileSync(path.join(framesDir, path.basename(key)), frame);
          })
        );
      }

      // Narration (if any) plus synthesized effects, rendered to one full-length track.
      let voice = null;
      if (job.includeNarration && job.narrationAudioUrl) {
        const buf = await getObjectBuffer(`audio/${path.basename(job.narrationAudioUrl)}`);
        if (buf && buf.subarray(0, 4).toString('ascii') === 'RIFF') voice = parseWav(buf);
      }
      ensureDir(env.audioDir);
      const audioPath = path.join(env.audioDir, `${id}-mix.wav`);
      fs.writeFileSync(audioPath, encodeWav(mixSoundtrack(job.storyboard, voice)));
      const videoSeconds = job.storyboard.scenes.reduce((sum, s) => sum + Math.max(4, s.durationSec), 0);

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
      const portrait = job.storyboard.aspectRatio === '9:16';
      const exportReport = await probeExport(outputPath, {
        durationSec: videoSeconds,
        width: portrait ? 720 : 1280,
        height: portrait ? 1280 : 720,
        fps,
      });

      if (isS3Enabled() && fs.existsSync(outputPath)) {
        await putObjectBuffer(`outputs/${outFilename}`, fs.readFileSync(outputPath), 'video/mp4');
      }

      // Clean up temporary JPEG frame sequence to save disk space
      await Promise.all(storedFrames.map(deleteObjectKey)).catch(() => undefined);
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
        exportReport: exportReport ?? undefined,
        error: undefined,
      });

      return { ok: true, videoUrl, job: updated, exportReport };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'MP4 export failed.';
        await updateJobAsync(id, { status: 'failed', stageMessage: msg, error: msg });
        return { error: msg };
      }
      });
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
