import { getObjectJsonWithEtag, putObjectJsonIfMatch } from '../storage';

/**
 * The global guard on Kiro credits. Anyone can sign up, so these caps, not the user count,
 * limit total spend. `null` means no cap is set. A cap of 0 blocks everything.
 */
export interface FilmConfig {
  enabled: boolean;
  monthlyCreditCap: number | null;
  dailyCreditCap: number | null;
}

const DEFAULT_CONFIG: FilmConfig = { enabled: true, monthlyCreditCap: null, dailyCreditCap: null };
const CONFIG_KEY = 'films/config.json';

interface Ledger {
  credits: number;
  runs: number;
}

const two = (n: number) => String(n).padStart(2, '0');
export const utcMonth = (d = new Date()) => `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}`;
export const utcDay = (d = new Date()) => `${utcMonth(d)}-${two(d.getUTCDate())}`;
const ledgerKey = (period: string) => `films/usage/${period}.json`;

export async function getFilmConfig(): Promise<FilmConfig> {
  const stored = await getObjectJsonWithEtag<Partial<FilmConfig>>(CONFIG_KEY);
  return { ...DEFAULT_CONFIG, ...(stored?.data ?? {}) };
}

export async function setFilmConfig(patch: Partial<FilmConfig>): Promise<FilmConfig> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const current = await getObjectJsonWithEtag<Partial<FilmConfig>>(CONFIG_KEY);
    const next: FilmConfig = { ...DEFAULT_CONFIG, ...(current?.data ?? {}), ...patch };
    if (await putObjectJsonIfMatch(CONFIG_KEY, next, current ? current.etag || null : null)) return next;
    await new Promise((resolve) => setTimeout(resolve, 40 + Math.random() * 120));
  }
  throw new Error('Could not update the film config.');
}

async function readLedger(period: string): Promise<Ledger> {
  return (await getObjectJsonWithEtag<Ledger>(ledgerKey(period)))?.data ?? { credits: 0, runs: 0 };
}

export async function getFilmUsage(): Promise<{ month: Ledger; day: Ledger }> {
  const [month, day] = await Promise.all([readLedger(utcMonth()), readLedger(utcDay())]);
  return { month, day };
}

async function addToLedger(period: string, credits: number): Promise<void> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const current = await getObjectJsonWithEtag<Ledger>(ledgerKey(period));
    const base = current?.data ?? { credits: 0, runs: 0 };
    const next: Ledger = { credits: Math.round((base.credits + credits) * 1000) / 1000, runs: base.runs + 1 };
    if (await putObjectJsonIfMatch(ledgerKey(period), next, current ? current.etag || null : null)) return;
    await new Promise((resolve) => setTimeout(resolve, 40 + Math.random() * 120));
  }
  throw new Error('Could not record credit usage.');
}

/** Adds credits a worker reported to today's and this month's totals. */
export async function recordCredits(credits: number): Promise<void> {
  if (!(credits > 0)) return;
  await Promise.all([addToLedger(utcMonth(), credits), addToLedger(utcDay(), credits)]);
}

/** Can a new job start, or should running jobs stop? Used by the start route and by every worker report. */
export async function checkFilmCapacity(): Promise<{ ok: true } | { ok: false; reason: string }> {
  const config = await getFilmConfig();
  if (!config.enabled) return { ok: false, reason: 'Film generation is switched off.' };
  const usage = await getFilmUsage();
  if (config.monthlyCreditCap !== null && usage.month.credits >= config.monthlyCreditCap) {
    return { ok: false, reason: 'The monthly credit cap is reached.' };
  }
  if (config.dailyCreditCap !== null && usage.day.credits >= config.dailyCreditCap) {
    return { ok: false, reason: 'The daily credit cap is reached.' };
  }
  return { ok: true };
}
