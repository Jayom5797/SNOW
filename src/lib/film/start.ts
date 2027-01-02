import { safeId } from '../utils';
import { checkFilmCapacity } from './config';
import { DispatchError, dispatchFilmJob } from './guard';
import { enqueueFilmJob } from './queue';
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
    // every worker slot is taken: the job waits in the queue and starts when a task finishes
    if (err instanceof DispatchError && err.status === 429) {
      await enqueueFilmJob(job.id, job.kind);
      await updateFilmJob(job.id, (j) => {
        j.events.push({ at: new Date().toISOString(), message: 'Waiting for a free worker.' });
      });
      return { ok: true, id: job.id };
    }
    const message = err instanceof Error ? err.message : 'The worker could not start.';
    await updateFilmJob(job.id, (j) => {
      j.status = 'failed';
      j.error = message;
    });
    return { ok: false, id: job.id, error: message };
  }
}

/**
 * Starts the director for a kit whose choices are saved. The film job then drives its own render and join
 * (see render.ts). Returns the film job id, or an error the user can read.
 */
export async function startFilmFor(kit: FilmJob, options: { durationSec?: number } = {}): Promise<{ ok: true; id: string } | { ok: false; id: string | null; error: string }> {
  const collectId = kit.input.sourceJobId;
  if (kit.kind !== 'kit' || kit.status !== 'completed' || !collectId) return { ok: false, id: null, error: 'The kit is not ready.' };
  const capacity = await checkFilmCapacity();
  if (!capacity.ok) return { ok: false, id: null, error: capacity.reason ?? 'Films are paused.' };
  const now = new Date().toISOString();
  const film: FilmJob = {
    id: safeId('film'),
    kind: 'film',
    status: 'queued',
    stage: 'directing',
    createdAt: now,
    updatedAt: now,
    ownerId: kit.ownerId,
    ownerEmail: kit.ownerEmail,
    input: {
      kitJobId: kit.id,
      sourceJobId: kit.id,
      readJobs: [kit.id, collectId],
      durationSec: Math.min(180, Math.max(30, options.durationSec ?? kit.input.durationSec ?? 90)),
      story: kit.input.story,
      maxCredits: 30,
    },
    events: [{ at: now, message: `Film created from kit ${kit.id}.` }],
    usage: [],
  };
  const started = await createAndDispatch(film);
  // the kit remembers its film, so a page (or Auto) can follow it
  await updateFilmJob(kit.id, (j) => {
    j.filmJobId = film.id;
  }).catch(() => undefined);
  return started.ok ? started : { ok: false, id: film.id, error: started.error };
}

/** Starts the kit job for a finished collect job. Called by the server when the collect worker reports its result. */
export async function startKitFor(collect: FilmJob, options: { waitForCapture?: boolean } = {}): Promise<string | null> {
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
    input: { sourceJobId: collect.id, maxCredits: 12, durationSec: collect.input.durationSec, story: collect.input.story, ...(options.waitForCapture ? { waitForCapture: true } : {}), ...(collect.input.autoFilm ? { autoFilm: true } : {}) },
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
