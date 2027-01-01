import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { workerAuthOk } from '@/lib/film/guard';
import { getFilmJob } from '@/lib/film/jobs';
import { getObjectSize, presignGetUrl } from '@/lib/storage';

export const runtime = 'nodejs';

const Body = z.object({
  jobId: z.string().max(64),
  fromJobId: z.string().max(64),
  names: z.array(z.string().max(160)).min(1).max(60),
});
const NAME = /^(?!\.)[A-Za-z0-9._-]+(?:\/(?!\.)[A-Za-z0-9._-]+){0,4}$/;

/**
 * Read links for the worker. A task may read its own job's folder and the folder of the job it was built from,
 * nothing else. Files that do not exist are left out of the answer.
 */
export async function POST(req: NextRequest) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  const { jobId, fromJobId, names } = parsed.data;
  if (!workerAuthOk(req, jobId)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const job = await getFilmJob(jobId);
  if (!job) return NextResponse.json({ error: 'Job not found' }, { status: 404 });
  // readJobs is written by the server when it creates the job (render and mux jobs read their film's folders).
  if (fromJobId !== jobId && fromJobId !== job.input.sourceJobId && !(job.input.readJobs ?? []).includes(fromJobId)) {
    return NextResponse.json({ error: 'This job may not read that folder.' }, { status: 403 });
  }
  if (names.some((n) => !NAME.test(n) || n.includes('..'))) return NextResponse.json({ error: 'Invalid file name.' }, { status: 400 });

  const downloads = (
    await Promise.all(
      names.map(async (name) => {
        const key = `films/${fromJobId}/${name}`;
        if ((await getObjectSize(key)) === null) return null;
        return { name, url: await presignGetUrl(key, 600) };
      })
    )
  ).filter(Boolean);
  return NextResponse.json({ downloads });
}
