import { NextRequest, NextResponse } from 'next/server';
import { loginRequired } from '@/lib/access';
import { getCurrentSessionUser } from '@/lib/auth';
import { checkFilmCapacity } from '@/lib/film/config';
import { dispatchFilmJob, isFilmAdmin } from '@/lib/film/guard';
import { createFilmJob, updateFilmJob, type FilmJob } from '@/lib/film/jobs';
import { safeId } from '@/lib/utils';

export const runtime = 'nodejs';

/** Starts the Kiro probe on a worker. Admin only: it spends real credits. */
export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentSessionUser();
    if (!user) return loginRequired();
    if (!isFilmAdmin(user)) {
      return NextResponse.json({ error: 'Only film admins can run the probe.' }, { status: 403 });
    }
    const capacity = await checkFilmCapacity();
    if (!capacity.ok) return NextResponse.json({ error: capacity.reason }, { status: 409 });

    const body = (await req.json().catch(() => ({}))) as { maxCredits?: unknown; burst?: unknown };
    const maxCredits = Math.min(10, Math.max(0.1, Number(body.maxCredits ?? 3) || 3));
    const burst = Math.min(8, Math.max(0, Math.round(Number(body.burst ?? 5) || 0)));

    const now = new Date().toISOString();
    const job: FilmJob = {
      id: safeId('probe'),
      kind: 'probe',
      status: 'queued',
      createdAt: now,
      updatedAt: now,
      ownerId: user.id,
      ownerEmail: user.email,
      input: { maxCredits, burst },
      events: [{ at: now, message: 'Job created.' }],
      usage: [],
    };
    await createFilmJob(job);

    try {
      const taskArn = await dispatchFilmJob(job.id, 'probe');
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
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Could not start the probe.' }, { status: 500 });
  }
}
