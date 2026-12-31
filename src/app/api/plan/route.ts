import { NextRequest, NextResponse } from 'next/server';
import { loginRequired, sanitizeResources } from '@/lib/access';
import { getCurrentSessionUser } from '@/lib/auth';
import { keepAliveJson } from '@/lib/keep-alive';
import { generateStoryboardWithGemini } from '@/lib/gemini-director';
import { saveJobAsync } from '@/lib/job-store';
import { warmSnowCatalogFromS3 } from '@/lib/snow-catalog';
import { PlanRequestSchema, type StudioJob } from '@/lib/schemas';
import { safeId } from '@/lib/utils';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentSessionUser();
    if (!user) return loginRequired();
    const body = await req.json();
    const parsed = PlanRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid request payload.' },
        { status: 400 }
      );
    }

    const resources = sanitizeResources(parsed.data.resources);
    if (!resources) {
      return NextResponse.json({ error: 'Invalid uploaded resource.' }, { status: 400 });
    }
    const input = { ...parsed.data, resources };

    return keepAliveJson(async () => {
    await warmSnowCatalogFromS3();
    const { storyboard, usedFallbackPlanner, notice } =
      await generateStoryboardWithGemini(input);

    const now = new Date().toISOString();
    const job: StudioJob = {
      id: safeId('job'),
      createdAt: now,
      updatedAt: now,
      status: 'planned',
      stageMessage: usedFallbackPlanner
        ? notice || 'Template storyboard ready.'
        : 'Storyboard directed with Gemini.',
      progress: 100,
      renderEngine: input.renderEngine,
      resolution: input.resolution,
      includeNarration: input.includeNarration,
      ttsVoice: input.ttsVoice,
      prompt: input.prompt,
      resources: input.resources,
      storyboard,
      usedFallbackPlanner,
      isPublic: true,
      ownerId: user.id,
      ownerName: user.name || 'Snow Creator',
      ownerEmail: user.email,
      views: 0,
      likes: 0,
      comments: [],
    };

    await saveJobAsync(job);
    return { job, notice };
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to create storyboard.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
