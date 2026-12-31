import { NextRequest, NextResponse } from 'next/server';
import { requireOwnedJob } from '@/lib/access';
import { withVideoKey } from '@/lib/gemini-keys';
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
    const before = job.storyboard.studio?.art?.[scene.id]?.components ?? [];
    const only = typeof body.component === 'string' ? body.component : '';
    if (only && !before.some((c) => c.name === only)) return { error: 'That component is not in this scene. Save the video first.' };
    const { components, model, modelIndex, keyNumber } = await withVideoKey(job.keyNumber, () => designScene({
      only: only || undefined,
      attempt: Number(body.attempt) || 0,
      storyboard: job.storyboard,
      sceneIndex,
      prompt: job.prompt,
      instruction: typeof body.instruction === 'string' ? body.instruction.trim() : undefined,
      current: before,
    }));

    // One component: replace just its code. Whole scene: keep adjustments on names that remain.
    const merge = (saved: typeof before) =>
      only
        ? saved.map((c) => (c.name === only ? { ...c, code: components[0].code } : c))
        : components.map((c) => {
            const old = saved.find((o) => o.name === c.name);
            return old ? { ...old, code: c.code } : c;
          });
    // A whole video saves once at the end, so parallel requests do not overwrite each other.
    if (body.save === false) return { sceneId: scene.id, components: merge(before), model, modelIndex, keyNumber };

    // Re-read so a slow generation does not overwrite changes made meanwhile.
    const latest = (await getJobAsync(id)) ?? job;
    const studio = latest.storyboard.studio ?? {};
    const merged = merge(studio.art?.[scene.id]?.components ?? []);
    await saveJobAsync({
      ...latest,
      outputVideoUrl: undefined,
      storyboard: { ...latest.storyboard, studio: { ...studio, art: { ...studio.art, [scene.id]: { components: merged } } } },
    });
    return { sceneId: scene.id, components: merged, model, modelIndex, keyNumber };
  });
}
