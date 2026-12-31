/**
 * The app's Gemini key pool. Keys come from GEMINI_API_KEYS=key1,key2,...; without it,
 * GEMINI_API_KEY (and GEMINI_API_KEY1, GEMINI_API_KEY2, ...) are used.
 *
 * Quotas are per Google Cloud project, so keys add capacity only when each one belongs to a
 * different project. Pooling projects to get around limits may breach Google's terms.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { GoogleGenAI, type GoogleGenAIOptions } from '@google/genai';
import { geminiLimits } from './gemini-limits';
import { geminiKeys } from './gemini-list';
import { KeyPool, type RunOptions } from './gemini-pool';
import { getObjectJson, putObjectJson } from './storage';

export { AllKeysSpentError } from './gemini-pool';
export { geminiKeys } from './gemini-list';

const COOLDOWNS = 'accounts/gemini-cooldowns.json';
type ClientOptions = Omit<GoogleGenAIOptions, 'apiKey'>;
/** Builds the client for the chosen key, so each call can set its own API version. */
type Factory = (options?: ClientOptions) => GoogleGenAI;

const pool = new KeyPool<Factory>({
  keys: () => geminiKeys(),
  createClient: (apiKey) => (options) => new GoogleGenAI({ ...options, apiKey }),
  limits: geminiLimits,
  clock: { now: () => Date.now(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) },
  store: {
    load: async () => (await getObjectJson<Record<string, number>>(COOLDOWNS)) ?? {},
    save: (cooldowns) => putObjectJson(COOLDOWNS, cooldowns),
  },
  log: (message) => console.error(message),
});

const videoKey = new AsyncLocalStorage<number>();

/** Every Gemini call inside `work` tries this key first (see gemini-rotation.ts). */
export function withVideoKey<T>(keyNumber: number | undefined, work: () => Promise<T>): Promise<T> {
  return keyNumber ? videoKey.run(keyNumber, work) : work();
}

/** Runs one Gemini call on the video's key, or else the next key in turn. */
export function withGemini<T>(
  model: string,
  request: (ai: GoogleGenAI) => Promise<T>,
  clientOptions?: ClientOptions,
  run?: RunOptions
): Promise<T> {
  return pool.run(model, (client) => request(client(clientOptions)), { preferred: videoKey.getStore(), ...run });
}
