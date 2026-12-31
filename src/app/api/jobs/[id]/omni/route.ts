import fs from 'node:fs';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { ensureDir, getEnv } from '@/lib/env';
import { concatVideoClips } from '@/lib/ffmpeg';
import { extractContinuityFrame, generateOmniClipSegment } from '@/lib/gemini-video';
import { getJobAsync, updateJobAsync } from '@/lib/job-store';
import { isS3Enabled, putObjectBuffer } from '@/lib/storage';

export const runtime = 'nodejs';

/**
 * Optional Paid Tier endpoint using gemini-omni-1.2-flash.
 * Chains 10-15s clips with last-frame reference continuity and stitches with FFmpeg.
 */
export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const job = await getJobAsync(id);
  if (!job) {
    return NextResponse.json({ error: 'Job not found' }, { status: 404 });
  }

  const env = getEnv();
  if (!env.hasApiKey) {
    return NextResponse.json(
      { error: 'Add GEMINI_API_KEY in video-studio/.env.local first.' },
      { status: 400 }
    );
  }

  try {
    const clipDir = path.join(env.clipsDir, `omni-${id}`);
    ensureDir(clipDir);

    const scenes = job.storyboard.scenes;
    const clipPaths: string[] = [];
    let prevFramePath: string | undefined;

    for (let i = 0; i < scenes.length; i++) {
      const scene = scenes[i];
      await updateJobAsync(id, {
        status: 'rendering',
        stageMessage: `Generating Omni clip ${i + 1} of ${scenes.length}: ${scene.title}...`,
        progress: Math.round(((i + 0.5) / scenes.length) * 85),
      });

      const clipPath = path.join(clipDir, `scene_${String(i).padStart(2, '0')}.mp4`);
      const styledPrompt = [
        `Visual theme: ${job.storyboard.selectedThemeTitle} (${job.storyboard.selectedLook} pacing).`,
        `Color palette: background ${job.storyboard.palette.background}, text ${job.storyboard.palette.text}, accent ${job.storyboard.palette.accent}.`,
        `Scene ${i + 1}/${scenes.length}: ${scene.visualPrompt}`,
        `Headline visual context: ${scene.headline}. ${scene.subline}`,
        `Camera movement: ${scene.cameraMove}. Direction cue: ${scene.snowCueAction}.`,
        prevFramePath
          ? 'Maintain seamless visual, lighting, and palette continuity from the reference image.'
          : '',
      ]
        .filter(Boolean)
        .join(' ');

      await generateOmniClipSegment({
        prompt: styledPrompt,
        durationSec: Math.min(15, Math.max(5, Math.round(scene.durationSec))),
        aspectRatio: job.storyboard.aspectRatio,
        outputPath: clipPath,
        referenceImagePath: prevFramePath,
      });

      clipPaths.push(clipPath);
      if (i < scenes.length - 1) {
        const frameOut = path.join(clipDir, `frame_${String(i).padStart(2, '0')}.png`);
        prevFramePath = await extractContinuityFrame(clipPath, frameOut);
      }
    }

    await updateJobAsync(id, {
      status: 'muxing',
      stageMessage: 'Stitching Omni clips with FFmpeg 9.1...',
      progress: 92,
    });

    ensureDir(env.outputsDir);
    const outName = `${id}-omni.mp4`;
    const outputPath = path.join(env.outputsDir, outName);

    await concatVideoClips({
      clipPaths,
      outputPath,
      audioPath: job.narrationAudioPath,
      tempDir: clipDir,
    });

    if (isS3Enabled() && fs.existsSync(outputPath)) {
      await putObjectBuffer(`outputs/${outName}`, fs.readFileSync(outputPath), 'video/mp4');
    }

    const videoUrl = `/api/media/outputs/${outName}`;
    const updated = await updateJobAsync(id, {
      status: 'completed',
      stageMessage: 'Omni MP4 stitched and ready.',
      progress: 100,
      outputVideoPath: outputPath,
      outputVideoUrl: videoUrl,
    });

    return NextResponse.json({ ok: true, videoUrl, job: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Paid Omni generation failed.';
    await updateJobAsync(id, {
      status: 'failed',
      stageMessage: msg,
      error: msg,
    });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
