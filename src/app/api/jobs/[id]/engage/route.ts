import { NextRequest, NextResponse } from 'next/server';
import { getCurrentSessionUser } from '@/lib/auth';
import { getJobAsync, saveJobAsync } from '@/lib/job-store';
import { safeId } from '@/lib/utils';

export const runtime = 'nodejs';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const job = await getJobAsync(id);
  if (!job) return NextResponse.json({ error: 'Video not found.' }, { status: 404 });

  try {
    const body = await req.json();
    const action = String(body.action || '');

    if (action === 'view') {
      job.views = (job.views || 0) + 1;
      await saveJobAsync(job);
      return NextResponse.json({ views: job.views });
    }

    if (action === 'like') {
      job.likes = (job.likes || 0) + 1;
      await saveJobAsync(job);
      return NextResponse.json({ likes: job.likes });
    }

    if (action === 'visibility') {
      job.isPublic = Boolean(body.isPublic);
      await saveJobAsync(job);
      return NextResponse.json({ isPublic: job.isPublic });
    }

    if (action === 'comment') {
      const user = await getCurrentSessionUser();
      const text = String(body.text || '').trim().slice(0, 600);
      if (!text) {
        return NextResponse.json({ error: 'Comment cannot be empty.' }, { status: 400 });
      }
      const authorName = user?.name || String(body.authorName || 'Guest Creator').trim().slice(0, 40);
      const comment = {
        id: safeId('cmt'),
        authorName,
        text,
        createdAt: new Date().toISOString(),
      };
      job.comments = [comment, ...(job.comments || [])];
      await saveJobAsync(job);
      return NextResponse.json({ comment, comments: job.comments });
    }

    return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Action failed.' },
      { status: 500 }
    );
  }
}
