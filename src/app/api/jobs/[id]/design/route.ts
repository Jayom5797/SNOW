import { NextRequest, NextResponse } from 'next/server';
import { requireOwnedJob } from '@/lib/access';
import { getJobAsync, saveJobAsync } from '@/lib/job-store';
import { keepAliveJson } from '@/lib/keep-alive';
import { designScene } from '@/lib/scene-designer';
import { warmSnowCatalogFromS3 } from '@/lib/snow-catalog';

export const runtime = 'nodejs';

/** Writes (or rewrites, given an instruction) the drawing components of one scene. */
export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const { job, denied } = await requireOwnedJob(id);
  if (denied) return denied;

  const body = await req.json().catch(() => ({}));
  const sceneIndex = job.storyboard.scenes.findIndex((s) => s.id === body.sceneId);
  if (sceneIndex < 0) return NextResponse.json({ error: 'Scene not found. Save the video first.' }, { status: 400 });

  return keepAliveJson(async () => {
    await warmSnowCatalogFromS3();
    const scene = job.storyboard.scenes[sceneIndex];
    const { components, model } = await designScene({
      storyboard: job.storyboard,
      sceneIndex,
      prompt: job.prompt,
      instruction: typeof body.instruction === 'string' ? body.instruction.trim() : undefined,
      current: job.storyboard.studio?.art?.[scene.id]?.components,
    });

    // Re-read so a slow generation does not overwrite changes made meanwhile.
    const latest = (await getJobAsync(id)) ?? job;
    const studio = latest.storyboard.studio ?? {};
    const before = studio.art?.[scene.id]?.components ?? [];
    const merged = components.map((c) => {
      const old = before.find((o) => o.name === c.name);
      return old ? { ...old, code: c.code } : c;
    });
    await saveJobAsync({
      ...latest,
      outputVideoUrl: undefined,
      storyboard: { ...latest.storyboard, studio: { ...studio, art: { ...studio.art, [scene.id]: { components: merged } } } },
    });
    return { sceneId: scene.id, components: merged, model };
  });
}
