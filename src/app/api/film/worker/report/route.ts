import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { checkFilmCapacity, recordCredits } from '@/lib/film/config';
import { redactKeys, workerAuthOk } from '@/lib/film/guard';
import { getFilmJob, totalCredits, updateFilmJob } from '@/lib/film/jobs';
import { startKitFor } from '@/lib/film/start';

export const runtime = 'nodejs';

const Report = z.object({
  jobId: z.string().max(64),
  type: z.enum(['event', 'usage', 'result', 'error']),
  message: z.string().max(600).optional(),
  usage: z
    .object({
      step: z.string().max(80),
      model: z.string().max(120).nullable().optional(),
      credits: z.number().min(0).max(1000).nullable().optional(),
      seconds: z.number().min(0).max(100_000).nullable().optional(),
    })
    .optional(),
  result: z.unknown().optional(),
});

const MAX_RESULT_BYTES = 400_000;

/**
 * The worker reports progress, credits and the result. The answer tells it whether to keep going:
 * it stops when the kill switch, a global cap or this job's own credit limit says so.
 */
export async function POST(req: NextRequest) {
  const parsed = Report.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid report.' }, { status: 400 });
  if (!workerAuthOk(req, parsed.data.jobId)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const report = redactKeys(parsed.data);

  if (!(await getFilmJob(report.jobId))) return NextResponse.json({ error: 'Job not found' }, { status: 404 });
  const at = new Date().toISOString();

  if (report.type === 'usage' && report.usage && (report.usage.credits ?? 0) > 0) {
    await recordCredits(report.usage.credits ?? 0);
  }

  const job = await updateFilmJob(report.jobId, (j) => {
    if (report.type === 'event' && report.message) j.events.push({ at, message: report.message });
    if (report.type === 'usage' && report.usage) {
      j.usage.push({
        at,
        step: report.usage.step,
        model: report.usage.model ?? null,
        credits: report.usage.credits ?? null,
        seconds: report.usage.seconds ?? null,
      });
    }
    if (report.type === 'result') {
      const text = JSON.stringify(report.result ?? null);
      j.result = text.length > MAX_RESULT_BYTES ? { truncated: true, note: 'Result was over 200 KB.' } : report.result;
      j.status = 'completed';
      j.events.push({ at, message: 'Worker finished.' });
    }
    if (report.type === 'error') {
      j.status = 'failed';
      j.error = report.message ?? 'The worker failed.';
      j.events.push({ at, message: `Worker failed: ${j.error}` });
    }
  });

  // A finished collect job that asked for it starts its kit job here, so nothing waits on the browser.
  if (report.type === 'result' && job?.kind === 'collect' && job.input.autoKit && !job.kitJobId) {
    await startKitFor(job).catch((err) => console.error('kit start failed:', err instanceof Error ? err.message : err));
  }

  const capacity = await checkFilmCapacity();
  const overJobLimit = job?.input.maxCredits !== undefined && totalCredits(job) >= job.input.maxCredits;
  return NextResponse.json({ continue: capacity.ok && !overJobLimit });
}
