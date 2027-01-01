import crypto from 'node:crypto';
import type { NextRequest } from 'next/server';
import type { PublicUser } from '../auth';
import type { FilmJobKind } from './jobs';

/**
 * The master secret (FILM_WORKER_TOKEN) never reaches a task. The dispatcher derives a token for one job
 * from it, HMAC(master, jobId), and gives only that to the task. A task can therefore only act on its own job.
 */
export function jobTokenFor(jobId: string): string | null {
  const master = process.env.FILM_WORKER_TOKEN?.trim();
  if (!master) return null;
  return crypto.createHmac('sha256', master).update(jobId).digest('hex');
}

/** True when the request carries the job token for exactly this job. */
export function workerAuthOk(req: NextRequest, jobId: string): boolean {
  const want = jobTokenFor(jobId);
  const given = req.headers.get('x-film-job-token') ?? '';
  if (!want || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(want);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Film admins are listed by email in FILM_ADMIN_EMAILS (comma separated). */
export function isFilmAdmin(user: PublicUser | null): boolean {
  if (!user?.email) return false;
  const admins = (process.env.FILM_ADMIN_EMAILS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return admins.includes(user.email.toLowerCase());
}

/** Removes anything shaped like a Kiro key from text that came from the worker. */
export function redactKeys<T>(value: T): T {
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return v.replace(/ksk_[A-Za-z0-9_-]{8,}/g, '[redacted-key]');
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, walk(x)]));
    }
    return v;
  };
  return walk(value) as T;
}

/** A dispatch the dispatcher refused. status 429 means every worker slot is taken: the job can wait in the queue. */
export class DispatchError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** True when the request carries the master worker token (the watchdog uses it). */
export function masterAuthOk(req: NextRequest): boolean {
  const want = process.env.FILM_WORKER_TOKEN?.trim();
  const given = req.headers.get('x-film-token') ?? '';
  if (!want || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(want);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Starts a worker task for a job through the dispatcher Lambda. Returns the task ARN.
 * `freeing` names a job whose task has just finished, so its slot may be reused before the task has exited.
 */
export async function dispatchFilmJob(jobId: string, kind: FilmJobKind, freeing?: string): Promise<string> {
  const url = process.env.FILM_DISPATCH_URL?.trim();
  const token = process.env.FILM_WORKER_TOKEN?.trim();
  const base = process.env.APP_URL?.trim().replace(/\/+$/, '');
  if (!url || !token) throw new Error('The film worker is not configured.');
  if (!base) throw new Error('APP_URL is not set, so the worker cannot call back.');
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-film-token': token, 'user-agent': 'snow-film-app/1' },
    body: JSON.stringify({ jobId, kind, callbackBase: base, ...(freeing ? { freeing } : {}) }),
    signal: AbortSignal.timeout(25_000),
  });
  const text = await res.text();
  let body: { taskArn?: string; error?: string } = {};
  try {
    body = JSON.parse(text) as { taskArn?: string; error?: string };
  } catch {
    // not JSON; fall through to the status check
  }
  if (!res.ok) {
    throw new DispatchError(body.error ? `The worker could not start (${res.status}): ${body.error}` : `The worker could not start (${res.status}).`, res.status);
  }
  if (!body.taskArn) throw new Error('The worker did not return a task.');
  return body.taskArn;
}
