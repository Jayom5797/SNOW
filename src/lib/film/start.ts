import { safeId } from '../utils';
import { checkFilmCapacity } from './config';
import { dispatchFilmJob } from './guard';
import { createFilmJob, updateFilmJob, type FilmJob } from './jobs';

/** Creates a job and starts its worker task. A start that fails leaves the job marked failed with the reason. */
export async function createAndDispatch(job: FilmJob): Promise<{ ok: true; id: string } | { ok: false; id: string; error: string }> {
  await createFilmJob(job);
  try {
    const taskArn = await dispatchFilmJob(job.id, job.kind);
    await updateFilmJob(job.id, (j) => {
      j.taskArn = taskArn;
      j.events.push({ at: new Date().toISOString(), message: 'Worker task started.' });
    });
    return { ok: true, id: job.id };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'The worker could not start.';
    await updateFilmJob(job.id, (j) => {
      j.status = 'failed';
      j.error = message;
    });
    return { ok: false, id: job.id, error: message };
  }
}

/** Starts the kit job for a finished collect job. Called by the server when the collect worker reports its result. */
export async function startKitFor(collect: FilmJob): Promise<string | null> {
  if (collect.kitJobId) return collect.kitJobId;
  const capacity = await checkFilmCapacity();
  const now = new Date().toISOString();
  const kit: FilmJob = {
    id: safeId('kit'),
    kind: 'kit',
    status: 'queued',
    createdAt: now,
    updatedAt: now,
    ownerId: collect.ownerId,
    ownerEmail: collect.ownerEmail,
    input: { sourceJobId: collect.id, maxCredits: 2, durationSec: collect.input.durationSec, story: collect.input.story },
    events: [{ at: now, message: `Job created from ${collect.id}.` }],
    usage: [],
  };
  if (!capacity.ok) {
    kit.status = 'failed';
    kit.error = capacity.reason;
    await createFilmJob(kit);
  } else {
    await createAndDispatch(kit);
  }
  await updateFilmJob(collect.id, (j) => {
    j.kitJobId = kit.id;
    j.events.push({ at: new Date().toISOString(), message: `Kit job ${kit.id} started.` });
  });
  return kit.id;
}
