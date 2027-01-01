import { NextRequest, NextResponse } from 'next/server';
import { loginRequired } from '@/lib/access';
import { getCurrentSessionUser } from '@/lib/auth';
import { checkFilmCapacity } from '@/lib/film/config';
import { dispatchFilmJob, isFilmAdmin } from '@/lib/film/guard';
import { createFilmJob, updateFilmJob, type FilmJob } from '@/lib/film/jobs';
import { safeId } from '@/lib/utils';

export const runtime = 'nodejs';

const GITHUB_URL = /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?(?:\.git)?\/?$/;

/**
 * Starts a collect job: read a public GitHub repository and capture a live site.
 * Admin only for now. The worker checks both addresses again (public hosts only) before visiting them.
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentSessionUser();
    if (!user) return loginRequired();
    if (!isFilmAdmin(user)) return NextResponse.json({ error: 'Only film admins can start this for now.' }, { status: 403 });
    const capacity = await checkFilmCapacity();
    if (!capacity.ok) return NextResponse.json({ error: capacity.reason }, { status: 409 });

    const body = (await req.json().catch(() => ({}))) as { repoUrl?: unknown; liveUrl?: unknown; ref?: unknown };
    const repoUrl = typeof body.repoUrl === 'string' ? body.repoUrl.trim() : '';
    const liveUrl = typeof body.liveUrl === 'string' ? body.liveUrl.trim() : '';
    const ref = typeof body.ref === 'string' ? body.ref.trim() : '';
    if (ref && (!/^[A-Za-z0-9._/-]{1,120}$/.test(ref) || ref.includes('..'))) {
      return NextResponse.json({ error: 'The branch name is not valid.' }, { status: 400 });
    }
    if (!repoUrl && !liveUrl) return NextResponse.json({ error: 'Give a repository address, a live address, or both.' }, { status: 400 });
    if (repoUrl && !GITHUB_URL.test(repoUrl)) {
      return NextResponse.json({ error: 'Only public https://github.com/<owner>/<repo> addresses are supported.' }, { status: 400 });
    }
    if (liveUrl && !/^https?:\/\/[^\s/]+/i.test(liveUrl)) {
      return NextResponse.json({ error: 'The live address must start with http:// or https://.' }, { status: 400 });
    }

    const now = new Date().toISOString();
    const job: FilmJob = {
      id: safeId('collect'),
      kind: 'collect',
      status: 'queued',
      createdAt: now,
      updatedAt: now,
      ownerId: user.id,
      ownerEmail: user.email,
      input: { ...(repoUrl ? { repoUrl } : {}), ...(liveUrl ? { liveUrl } : {}), ...(repoUrl && ref ? { ref } : {}) },
      events: [{ at: now, message: 'Job created.' }],
      usage: [],
    };
    await createFilmJob(job);
    try {
      const taskArn = await dispatchFilmJob(job.id, 'collect');
      await updateFilmJob(job.id, (j) => {
        j.taskArn = taskArn;
        j.events.push({ at: new Date().toISOString(), message: 'Worker task started.' });
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'The worker could not start.';
      await updateFilmJob(job.id, (j) => {
        j.status = 'failed';
        j.error = message;
      });
      return NextResponse.json({ error: message, id: job.id }, { status: 502 });
    }
    return NextResponse.json({ id: job.id });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Could not start the job.' }, { status: 500 });
  }
}
