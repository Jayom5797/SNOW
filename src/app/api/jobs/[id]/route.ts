import { NextRequest, NextResponse } from 'next/server';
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
  const existing = await getJobAsync(id);
  if (!existing) {
    return NextResponse.json({ error: 'Job not found' }, { status: 404 });
  }
  await deleteJobAsync(id);
  return NextResponse.json({ ok: true });
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const job = await getJobAsync(id);
  if (!job) {
    return NextResponse.json({ error: 'Job not found' }, { status: 404 });
  }
  return NextResponse.json({ job });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const job = await getJobAsync(id);
  if (!job) {
    return NextResponse.json({ error: 'Job not found' }, { status: 404 });
  }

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
