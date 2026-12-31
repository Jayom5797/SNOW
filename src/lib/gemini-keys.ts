/**
 * Rotates between GEMINI_API_KEY, GEMINI_API_KEY1, GEMINI_API_KEY2, ...
 *
 * Google does not report remaining quota, so requests are counted per key and model. A key is
 * used until it reaches 90% of the daily limit, then the next one takes over. A "quota exceeded"
 * reply retires the key at once. Daily quotas reset at midnight Pacific time.
 *
 * Note: Google applies quotas per project, so keys only add capacity when they belong to
 * different projects, and pooling projects to get around limits may breach Google's terms.
 */
import crypto from 'node:crypto';
import { GoogleGenAI, type GoogleGenAIOptions } from '@google/genai';
import { getObjectJson, putObjectJson } from './storage';

const STATE_KEY = 'accounts/gemini-usage.json';
const SWITCH_AT = 0.9;

interface Usage {
  count: number;
  /** Set once the key is out of quota for the day. */
  spent?: boolean;
  /** Daily limit as reported by Google in a quota error. */
  limit?: number;
}

export interface KeyState {
  date: string;
  /** Keyed by "<key fingerprint>|<model>"; model "*" covers every model. */
  usage: Record<string, Usage>;
}

export function geminiKeys(): string[] {
  const keys = Object.entries(process.env)
    .filter(([name, value]) => /^GEMINI_API_KEY\d*$/.test(name) && value?.trim())
    .sort(([a], [b]) => Number(a.slice(14) || 0) - Number(b.slice(14) || 0))
    .map(([, value]) => value!.trim().replace(/^["']|["']$/g, ''))
    .filter((k) => k.length > 10 && !k.startsWith('YOUR_'));
  return [...new Set(keys)];
}

export const fingerprint = (key: string) => crypto.createHash('sha256').update(key).digest('hex').slice(0, 12);
export const quotaDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());

let memory: KeyState | null = null;
const cooling = new Map<string, number>();
let queue: Promise<unknown> = Promise.resolve();

/** Serializes read-modify-write of the usage file within this server instance. */
function update<T>(change: (state: KeyState) => T): Promise<T> {
  const next = queue.then(async () => {
    const today = quotaDate();
    const stored = await getObjectJson<KeyState>(STATE_KEY).catch(() => null);
    const state = stored?.date === today ? stored : memory?.date === today ? memory : { date: today, usage: {} };
    const result = change(state);
    memory = state;
    await putObjectJson(STATE_KEY, state).catch(() => undefined);
    return result;
  });
  queue = next.catch(() => undefined);
  return next;
}

function limitFor(usage: Usage | undefined) {
  return usage?.limit ?? (Number(process.env.GEMINI_DAILY_LIMIT) || 20);
}

/** Picks the first key below the threshold and reserves one request on it. */
function reserve(model: string, skip: Set<string>): Promise<string | null> {
  return update((state) => {
    for (const key of geminiKeys()) {
      const id = fingerprint(key);
      const entry = `${id}|${model}`;
      if (skip.has(key) || (cooling.get(entry) ?? 0) > Date.now()) continue;
      const usage = state.usage[entry];
      if (state.usage[`${id}|*`]?.spent || usage?.spent) continue;
      if ((usage?.count ?? 0) >= Math.floor(limitFor(usage) * SWITCH_AT)) continue;
      state.usage[entry] = { ...usage, count: (usage?.count ?? 0) + 1 };
      return key;
    }
    return null;
  });
}

function quotaError() {
  return Object.assign(new Error('All Gemini API keys are out of quota for today.'), { status: 429 });
}

/** Runs one Gemini request, moving to the next key when a key is out of quota or rejected. */
export async function withGemini<T>(
  model: string,
  request: (ai: GoogleGenAI) => Promise<T>,
  options: Omit<GoogleGenAIOptions, 'apiKey'> = {}
): Promise<T> {
  const skip = new Set<string>();
  for (;;) {
    const key = await reserve(model, skip);
    if (!key) throw quotaError();
    try {
      return await request(new GoogleGenAI({ ...options, apiKey: key }));
    } catch (err) {
      const e = err as { status?: number; statusCode?: number };
      const status = e.status ?? e.statusCode;
      const message = err instanceof Error ? err.message : '';
      const badKey = status === 401 || status === 403 || /API key not valid/i.test(message);
      if (status !== 429 && !badKey) throw err;
      skip.add(key);
      const entry = `${fingerprint(key)}|${model}`;
      if (status === 429 && /PerMinute/i.test(message) && !/PerDay/i.test(message)) {
        cooling.set(entry, Date.now() + 60_000);
      } else {
        const limit = Number(/limit: (\d+)/.exec(message)?.[1]) || undefined;
        await update((state) => {
          state.usage[entry] = { count: state.usage[entry]?.count ?? 0, limit, spent: true };
        });
      }
      console.error(`Gemini key ${fingerprint(key)} skipped for ${model} (${status}).`);
      if (skip.size >= geminiKeys().length) throw quotaError();
    }
  }
}
