import { getObjectJsonWithEtag, putObjectJsonIfMatch } from '../storage';

export type FilmJobKind = 'probe' | 'collect' | 'kit';

/** What the user tells the film about their product. Optional; never filled in by a model. */
export interface FilmStory {
  origin?: string;
  aha?: string;
  mustSay?: string;
  oneImage?: string;
  missed?: string;
}
export type FilmJobStatus = 'queued' | 'running' | 'completed' | 'failed';

export interface FilmJobEvent {
  at: string;
  message: string;
}

export interface FilmUsage {
  at: string;
  step: string;
  model: string | null;
  credits: number | null;
  seconds: number | null;
}

/** One film job. Stored at films/<id>/job.json and updated only with compare-and-swap writes. */
export interface FilmJob {
  id: string;
  kind: FilmJobKind;
  status: FilmJobStatus;
  createdAt: string;
  updatedAt: string;
  ownerId: string;
  ownerEmail?: string;
  input: {
    maxCredits?: number;
    burst?: number;
    repoUrl?: string;
    liveUrl?: string;
    ref?: string;
    /** Start a kit job automatically when this collect job finishes. */
    autoKit?: boolean;
    /** For a kit job: the collect job it is built from. */
    sourceJobId?: string;
    durationSec?: number;
    story?: FilmStory;
  };
  /** For a collect job: the kit job started from it. */
  kitJobId?: string;
  events: FilmJobEvent[];
  usage: FilmUsage[];
  taskArn?: string;
  /** Upload links handed to the worker so far (a safety bound). */
  uploadLinks?: number;
  result?: unknown;
  error?: string;
}

const ID = /^[A-Za-z0-9_-]{6,64}$/;
export const isFilmJobId = (id: string) => ID.test(id);
const jobKey = (id: string) => `films/${id}/job.json`;

export async function getFilmJob(id: string): Promise<FilmJob | null> {
  if (!isFilmJobId(id)) return null;
  return (await getObjectJsonWithEtag<FilmJob>(jobKey(id)))?.data ?? null;
}

export async function createFilmJob(job: FilmJob): Promise<void> {
  if (!isFilmJobId(job.id)) throw new Error('Invalid film job id.');
  if (!(await putObjectJsonIfMatch(jobKey(job.id), job, null))) {
    throw new Error('A film job with this id already exists.');
  }
}

/** Reads, changes and writes the job again until no other writer got in between. */
export async function updateFilmJob(id: string, change: (job: FilmJob) => void): Promise<FilmJob | null> {
  if (!isFilmJobId(id)) return null;
  for (let attempt = 0; attempt < 8; attempt++) {
    const current = await getObjectJsonWithEtag<FilmJob>(jobKey(id));
    if (!current) return null;
    const next = structuredClone(current.data);
    change(next);
    next.updatedAt = new Date().toISOString();
    next.events = next.events.slice(-200);
    next.usage = next.usage.slice(-200);
    if (await putObjectJsonIfMatch(jobKey(id), next, current.etag || null)) return next;
    await new Promise((resolve) => setTimeout(resolve, 40 + Math.random() * 120));
  }
  throw new Error('Could not update the film job: too many writers at once.');
}

export const totalCredits = (job: FilmJob): number =>
  job.usage.reduce((sum, u) => sum + (u.credits ?? 0), 0);
