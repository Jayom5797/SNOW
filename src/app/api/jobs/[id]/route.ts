import { NextRequest, NextResponse } from 'next/server';
import { canViewJob, jobNotFound, requireOwnedJob, toViewerJob } from '@/lib/access';
import { getCurrentSessionUser } from '@/lib/auth';
import { deleteJobAsync, getJobAsync, saveJobAsync } from '@/lib/job-store';
import { StoryboardSchema } from '@/lib/schemas';

export const runtime = 'nodejs';

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
    return NextResponse.json({ error: 'Invalid job ID' }, { status: 400 });
  }
  const { denied } = await requireOwnedJob(id);
  if (denied) return denied;
  await deleteJobAsync(id);
  return NextResponse.json({ ok: true });
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const job = await getJobAsync(id);
  const user = await getCurrentSessionUser();
  if (!job || !canViewJob(job, user)) return jobNotFound();
  return NextResponse.json({ job: toViewerJob(job, user) });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const { job, denied } = await requireOwnedJob(id);
  if (denied) return denied;

  try {
    const body = await req.json();
    if (body.storyboard) {
      const parsed = StoryboardSchema.safeParse(body.storyboard);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message || 'Invalid storyboard data' },
          { status: 400 }
        );
      }
      job.storyboard = parsed.data;
    }
    if (typeof body.includeNarration === 'boolean') {
      job.includeNarration = body.includeNarration;
    }
    if (typeof body.ttsVoice === 'string' && body.ttsVoice.trim()) {
      job.ttsVoice = body.ttsVoice.trim();
    }
    await saveJobAsync(job);
    return NextResponse.json({ job });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to update job' },
      { status: 500 }
    );
  }
}
