import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { checkFilmCapacity, recordCredits } from '@/lib/film/config';
import { redactKeys, workerAuthOk } from '@/lib/film/guard';
import { getFilmJob, totalCredits, updateFilmJob } from '@/lib/film/jobs';
import { drainFilmQueue } from '@/lib/film/queue';
import { onJobStartFailed, onMuxFinished, onRenderFinished, startRenders } from '@/lib/film/render';
import { startFilmFor, startKitFor } from '@/lib/film/start';

export const runtime = 'nodejs';

const Report = z.object({
  jobId: z.string().max(64),
  type: z.enum(['event', 'usage', 'result', 'error', 'stage']),
  stage: z.enum(['scan-ready']).optional(),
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
    if ((report.type === 'event' || report.type === 'stage') && report.message) j.events.push({ at, message: report.message });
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
      j.result = text.length > MAX_RESULT_BYTES ? { truncated: true, note: `Result was over ${MAX_RESULT_BYTES / 1000} KB.` } : report.result;
      // A film job's own task only directs; the film stays running until its segments are rendered and joined.
      if (j.kind === 'film') {
        j.stage = 'rendering';
        j.events.push({ at, message: 'Director finished; the timeline is written.' });
      } else {
        j.status = 'completed';
        j.events.push({ at, message: 'Worker finished.' });
      }
    }
    if (report.type === 'error') {
      j.status = 'failed';
      j.error = report.message ?? 'The worker failed.';
      j.events.push({ at, message: `Worker failed: ${j.error}` });
    }
  });

  // A collect job that asked for it starts its kit job here, so nothing waits on the browser. The kit starts as soon as the
  // scan is ready and adds the site screens when the capture lands (speed work); a collect without a scan starts it at the end.
  const kitNow = (report.type === 'stage' && report.stage === 'scan-ready') || report.type === 'result';
  if (kitNow && job?.kind === 'collect' && job.input.autoKit && !job.kitJobId) {
    const captureRunning = report.type === 'stage' && Boolean(job.input.liveUrl);
    await startKitFor(job, { waitForCapture: captureRunning }).catch((err) => console.error('kit start failed:', err instanceof Error ? err.message : err));
  }
  // Auto: a finished kit starts its film from the default choice (no choice screen)
  if (report.type === 'result' && job?.kind === 'kit' && job.input.autoFilm && !job.filmJobId) {
    await startFilmFor(job, { durationSec: job.input.durationSec }).catch((err) => console.error('auto film start failed:', err instanceof Error ? err.message : err));
  }
  // The film pipeline moves on from here too: director done -> segments; segment done -> join; join done -> film done.
  const finished = report.type === 'result' || report.type === 'error';
  const ok = report.type === 'result';
  const step = async () => {
    if (!finished || !job) return;
    if (job.kind === 'film' && ok) await startRenders(job.id);
    if (job.kind === 'render') await onRenderFinished(job.id, ok);
    if (job.kind === 'mux') await onMuxFinished(job.id, ok);
  };
  await step().catch((err) => console.error('film step failed:', err instanceof Error ? err.message : err));
  // this task is about to exit, so its slot can start a job that is waiting for one
  if (finished && job) {
    await drainFilmQueue(job.id, onJobStartFailed).catch((err) => console.error('queue drain failed:', err instanceof Error ? err.message : err));
  }

  const capacity = await checkFilmCapacity();
  const overJobLimit = job?.input.maxCredits !== undefined && totalCredits(job) >= job.input.maxCredits;
  return NextResponse.json({ continue: capacity.ok && !overJobLimit });
}
