/**
 * One key per video, in turn: video 1 uses No 3, the next No 4, ... then back to No 1.
 * The counter is shared through storage. A key that runs out mid-video still fails over to
 * the next one (see gemini-pool.ts).
 */
import { geminiKeys } from './gemini-list';
import { getObjectJson, putObjectJson } from './storage';

const STATE = 'accounts/gemini-rotation.json';
let queue: Promise<unknown> = Promise.resolve();

/** Returns the 1-based key number for a new video and advances the counter. */
export function nextVideoKey(): Promise<number> {
  const turn = queue.then(async () => {
    const total = geminiKeys().length || 1;
    const state = await getObjectJson<{ next: number }>(STATE).catch(() => null);
    const current = (((state?.next ?? 1) - 1) % total) + 1;
    await putObjectJson(STATE, { next: (current % total) + 1 }).catch(() => undefined);
    return current;
  });
  queue = turn.catch(() => undefined);
  return turn;
}
