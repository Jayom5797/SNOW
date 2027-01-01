import { NextRequest, NextResponse } from 'next/server';
import { loginRequired } from '@/lib/access';
import { getCurrentSessionUser } from '@/lib/auth';
import { isFilmAdmin } from '@/lib/film/guard';
import { getFilmJob } from '@/lib/film/jobs';

export const runtime = 'nodejs';

export async function GET(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentSessionUser();
  if (!user) return loginRequired();
  const { id } = await context.params;
  const job = await getFilmJob(id);
  if (!job || !(isFilmAdmin(user) || job.ownerId === user.id)) {
    return NextResponse.json({ error: 'Job not found' }, { status: 404 });
  }
  return NextResponse.json({ job }, { headers: { 'Cache-Control': 'no-store' } });
}
