import { NextRequest, NextResponse } from 'next/server';
import { loginRequired } from '@/lib/access';
import { getCurrentSessionUser } from '@/lib/auth';
import { isFilmAdmin } from '@/lib/film/guard';
import { getFilmJob } from '@/lib/film/jobs';
import { presignGetUrl } from '@/lib/storage';

export const runtime = 'nodejs';

export async function GET(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentSessionUser();
  if (!user) return loginRequired();
  const { id } = await context.params;
  const job = await getFilmJob(id);
  if (!job || !(isFilmAdmin(user) || job.ownerId === user.id)) {
    return NextResponse.json({ error: 'Job not found' }, { status: 404 });
  }
  // a finished film comes with short-lived links to the video and its contact sheet
  const links = job.video
    ? {
        videoUrl: await presignGetUrl(job.video.key, 3600),
        sheetUrl: job.video.sheet ? await presignGetUrl(job.video.sheet, 3600) : null,
      }
    : null;
  return NextResponse.json({ job, links }, { headers: { 'Cache-Control': 'no-store' } });
}
