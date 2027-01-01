import { getObjectJsonWithEtag, putObjectJsonIfMatch } from '../storage';
import { DispatchError, dispatchFilmJob } from './guard';
import { getFilmJob, updateFilmJob, type FilmJobKind } from './jobs';

/**
 * Jobs waiting for a free worker slot. The dispatcher refuses a start with 429 when every slot is taken;
 * such a job is queued here instead of failing. The queue is drained when a task reports its end
 * (its slot is about to free up) and every minute by the watchdog.
 */
interface QueueItem {
  jobId: string;
  kind: FilmJobKind;
  at: string;
}
const KEY = 'films/queue.json';
const MAX_ITEMS = 500;

async function changeQueue(change: (items: QueueItem[]) => QueueItem[]): Promise<QueueItem[]> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const current = await getObjectJsonWithEtag<{ items: QueueItem[] }>(KEY);
    const next = change(structuredClone(current?.data.items ?? [])).slice(0, MAX_ITEMS);
    if (await putObjectJsonIfMatch(KEY, { items: next }, current ? current.etag || null : null)) return next;
    await new Promise((r) => setTimeout(r, 40 + Math.random() * 120));
  }
  throw new Error('Could not update the film queue.');
}

export async function enqueueFilmJob(jobId: string, kind: FilmJobKind): Promise<void> {
  await changeQueue((items) => (items.some((i) => i.jobId === jobId) ? items : [...items, { jobId, kind, at: new Date().toISOString() }]));
}

/**
 * Starts queued jobs, oldest first, until the dispatcher says the slots are full.
 * `freeing` is the job whose task has just reported its end; its slot may be used once.
 */
export async function drainFilmQueue(
  freeing?: string,
  onFailed: (jobId: string, kind: FilmJobKind) => Promise<void> = async () => undefined
): Promise<{ started: number; waiting: number }> {
  const items = (await getObjectJsonWithEtag<{ items: QueueItem[] }>(KEY))?.data.items ?? [];
  let started = 0;
  let free = freeing;
  for (const item of items) {
    const job = await getFilmJob(item.jobId);
    if (!job || job.status !== 'queued') {
      await changeQueue((list) => list.filter((i) => i.jobId !== item.jobId));
      continue;
    }
    try {
      const taskArn = await dispatchFilmJob(item.jobId, item.kind, free);
      free = undefined;
      started++;
      await changeQueue((list) => list.filter((i) => i.jobId !== item.jobId));
      await updateFilmJob(item.jobId, (j) => {
        j.taskArn = taskArn;
        j.events.push({ at: new Date().toISOString(), message: 'Worker task started (from the queue).' });
      });
    } catch (err) {
      if (err instanceof DispatchError && err.status === 429) break;
      const message = err instanceof Error ? err.message : 'The worker could not start.';
      await changeQueue((list) => list.filter((i) => i.jobId !== item.jobId));
      await updateFilmJob(item.jobId, (j) => {
        j.status = 'failed';
        j.error = message;
      });
      await onFailed(item.jobId, item.kind).catch(() => undefined);
    }
  }
  const waiting = ((await getObjectJsonWithEtag<{ items: QueueItem[] }>(KEY))?.data.items ?? []).length;
  return { started, waiting };
}
