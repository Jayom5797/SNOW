/**
 * Round-robin pool of API keys.
 *
 * - Calls take keys in turn.
 * - A quota error (429 / RESOURCE_EXHAUSTED) or rejected key (400 API_KEY_INVALID, 401, 403)
 *   sets that key aside and retries the same call on the next one.
 * - Temporary errors (500, 503, 504, timeouts) are retried with growing delays on the same key.
 * - Anything else passes through without rotating.
 *
 * Keys are only ever referred to by position ("No 1", "No 2"); their text is never logged.
 * Error shapes: https://aistudio.google.com/docs/api-errors
 */
import crypto from 'node:crypto';
import type { GeminiLimits } from './gemini-limits';

export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

/** Shares cooldowns between server instances. Maps "<key hash>|<model or *>" to a timestamp. */
export interface CooldownStore {
  load(): Promise<Record<string, number>>;
  save(cooldowns: Record<string, number>): Promise<void>;
}

export interface RunOptions {
  /** Do not start a retry after this time. */
  deadline?: number;
  /** Retries for temporary errors. */
  retries?: number;
  /** 1-based position of the key to try first, so one video stays on one key. */
  preferred?: number;
  /** Told the 1-based position of the key that answered. */
  onKey?: (keyNumber: number) => void;
}

export type ErrorKind =
  | { kind: 'daily' }
  | { kind: 'minute'; retryMs?: number }
  | { kind: 'rejected' }
  | { kind: 'transient' }
  | { kind: 'other' };

export function classifyError(err: unknown): ErrorKind {
  const e = (err ?? {}) as { status?: number; statusCode?: number; name?: string; message?: string; body?: unknown; error?: unknown };
  const status = typeof e.status === 'number' ? e.status : e.statusCode;
  const text = `${e.message ?? ''} ${typeof e.body === 'string' ? e.body : ''} ${e.error ? JSON.stringify(e.error) : ''}`;

  if (status === 429 || /RESOURCE_EXHAUSTED/.test(text)) {
    // generateContent names the daily quota "...PerDay..."; Interactions uses "quota_exceeded".
    if (/PerDay|quota_exceeded|per day/i.test(text)) return { kind: 'daily' };
    const delay = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(text)?.[1];
    return { kind: 'minute', retryMs: delay ? Math.ceil(Number(delay) * 1000) : undefined };
  }
  if (status === 401 || status === 403 || (status === 400 && /API_KEY_INVALID|API key not valid/i.test(text))) {
    return { kind: 'rejected' };
  }
  if (status === 500 || status === 503 || status === 504) return { kind: 'transient' };
  if (!status && (e.name === 'AbortError' || e.name === 'TimeoutError' || /timed? ?out|fetch failed|ECONNRESET/i.test(text))) {
    return { kind: 'transient' };
  }
  return { kind: 'other' };
}

export class AllKeysSpentError extends Error {
  /** Lets callers that already treat 429 as "no quota" keep doing so. */
  readonly status = 429;
  constructor(
    readonly total: number,
    readonly earliest: number
  ) {
    super(`All ${total} Gemini keys are used up, earliest back at ${new Date(earliest).toISOString().slice(11, 16)} UTC.`);
    this.name = 'AllKeysSpentError';
  }
}

/** Daily quotas reset at midnight Pacific time. */
export function nextPacificMidnight(now: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(now));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return now - (now % 1000) + (86_400 - (get('hour') * 3600 + get('minute') * 60 + get('second'))) * 1000;
}

export const keyId = (key: string) => crypto.createHash('sha256').update(key).digest('hex').slice(0, 12);

export class KeyPool<Client> {
  private cursor = 0;
  private cooldowns: Record<string, number> = {};
  private readonly starts = new Map<string, number[]>();
  private readonly active = new Map<number, number>();

  constructor(
    private readonly options: {
      keys: () => string[];
      createClient: (key: string) => Client;
      limits: () => GeminiLimits;
      clock: Clock;
      store?: CooldownStore;
      log?: (message: string) => void;
      random?: () => number;
    }
  ) {}

  /** When this key can next be used for this model (0 = now). */
  private blockedUntil(key: string, model: string, now: number): number {
    const id = keyId(key);
    const until = Math.max(this.cooldowns[`${id}|${model}`] ?? 0, this.cooldowns[`${id}|*`] ?? 0);
    return until > now ? until : 0;
  }

  /** Milliseconds until the limiter lets this key start another request. */
  private limiterWait(index: number, key: string, model: string, now: number): number {
    const { requestsPerMinute, concurrency } = this.options.limits();
    const slot = `${keyId(key)}|${model}`;
    const recent = (this.starts.get(slot) ?? []).filter((t) => now - t < 60_000);
    this.starts.set(slot, recent);
    const rateWait = recent.length >= requestsPerMinute ? recent[0] + 60_000 - now : 0;
    const busyWait = (this.active.get(index) ?? 0) >= concurrency ? 250 : 0;
    return Math.max(rateWait, busyWait);
  }

  private async setAside(entry: string, until: number) {
    this.cooldowns[entry] = until;
    const now = this.options.clock.now();
    this.cooldowns = Object.fromEntries(Object.entries(this.cooldowns).filter(([, t]) => t > now));
    await this.options.store?.save(this.cooldowns).catch(() => undefined);
  }

  private async refresh() {
    const stored = await this.options.store?.load().catch(() => null);
    for (const [entry, until] of Object.entries(stored ?? {})) {
      this.cooldowns[entry] = Math.max(this.cooldowns[entry] ?? 0, until);
    }
  }

  async run<T>(model: string, call: (client: Client) => Promise<T>, run: RunOptions = {}): Promise<T> {
    const { clock } = this.options;
    const limits = this.options.limits();
    const maxRetries = run.retries ?? limits.maxTransientRetries;
    let retries = 0;
    let retryOn: number | null = null;
    await this.refresh();

    for (;;) {
      const keys = this.options.keys();
      if (!keys.length) throw new Error('No Gemini API key is configured.');
      const now = clock.now();
      // A temporary error retries on the same key; otherwise keys are taken in turn.
      // A preferred key (one per video) is tried first; the rest follow in turn.
      const first = run.preferred !== undefined ? (run.preferred - 1) % keys.length : this.cursor;
      const order: number[] = retryOn === null ? keys.map((_, i) => (first + i) % keys.length) : [retryOn];
      const usable: number[] = order.filter((i) => !this.blockedUntil(keys[i], model, now));
      if (!usable.length) {
        if (retryOn !== null) {
          retryOn = null;
          continue;
        }
        const earliest = Math.min(...keys.map((k) => this.blockedUntil(k, model, now)));
        throw new AllKeysSpentError(keys.length, earliest);
      }

      const index: number | undefined = usable.find((i) => this.limiterWait(i, keys[i], model, now) === 0);
      if (index === undefined) {
        const wait = Math.min(...usable.map((i) => this.limiterWait(i, keys[i], model, now)));
        if (run.deadline && now + wait >= run.deadline) {
          throw Object.assign(new Error('Gemini request limit reached; no key is free before the deadline.'), { status: 503 });
        }
        await clock.sleep(wait);
        continue;
      }

      const key = keys[index];
      const id = keyId(key);
      if (retryOn === null && run.preferred === undefined) this.cursor = (index + 1) % keys.length;
      this.starts.get(`${id}|${model}`)!.push(now);
      this.active.set(index, (this.active.get(index) ?? 0) + 1);
      try {
        const value = await call(this.options.createClient(key));
        run.onKey?.(index + 1);
        return value;
      } catch (err) {
        const found = classifyError(err);
        if (found.kind === 'daily' || found.kind === 'minute' || found.kind === 'rejected') {
          const at = clock.now();
          const until =
            found.kind === 'daily'
              ? nextPacificMidnight(at)
              : found.kind === 'minute'
                ? at + (found.retryMs ?? limits.minuteCooldownMs)
                : at + limits.rejectedCooldownMs;
          await this.setAside(found.kind === 'rejected' ? `${id}|*` : `${id}|${model}`, until);
          this.options.log?.(`Gemini key No ${index + 1} set aside for ${model} (${found.kind}).`);
          retryOn = null;
          continue;
        }
        if (found.kind === 'transient' && retries < maxRetries) {
          const base = limits.retryBaseMs * 2 ** retries;
          const delay = base + Math.floor(base * 0.25 * (this.options.random ?? Math.random)());
          if (!run.deadline || clock.now() + delay < run.deadline) {
            retries += 1;
            retryOn = index;
            await clock.sleep(delay);
            continue;
          }
        }
        // Passed through as it came, except that a key must never leak through a message.
        if (err instanceof Error && keys.some((k) => err.message.includes(k))) {
          for (const k of keys) err.message = err.message.split(k).join('[key]');
        }
        throw err;
      } finally {
        this.active.set(index, (this.active.get(index) ?? 1) - 1);
      }
    }
  }
}
