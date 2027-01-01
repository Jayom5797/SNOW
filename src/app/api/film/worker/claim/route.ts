import { NextRequest, NextResponse } from 'next/server';
import { workerAuthOk } from '@/lib/film/guard';
import { getFilmJob, updateFilmJob } from '@/lib/film/jobs';

export const runtime = 'nodejs';

/** The worker asks for the job it was started for. The token must be the one made for that job. */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { jobId?: unknown } | null;
  const jobId = typeof body?.jobId === 'string' ? body.jobId : '';
  if (!workerAuthOk(req, jobId)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const job = await getFilmJob(jobId);
  if (!job) return NextResponse.json({ error: 'Job not found' }, { status: 404 });
  await updateFilmJob(jobId, (j) => {
    if (j.status === 'queued') j.status = 'running';
    j.events.push({ at: new Date().toISOString(), message: 'Worker claimed the job.' });
  });
  return NextResponse.json({ job: { id: job.id, kind: job.kind, input: job.input } });
}
