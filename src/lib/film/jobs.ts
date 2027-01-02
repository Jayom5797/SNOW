import { getObjectJsonWithEtag, putObjectJsonIfMatch } from '../storage';

/**
 * probe: Kiro check. collect: repo and site. kit: components and story questions.
 * film: the director (script, voice, timeline); its record then tracks the render. render: one segment. mux: joins them.
 */
export type FilmJobKind = 'probe' | 'collect' | 'kit' | 'film' | 'render' | 'mux';

export interface FilmSegment {
  index: number;
  /** First frame, inclusive. */
  from: number;
  /** Last frame, exclusive. */
  to: number;
}

export interface FilmRenderPart extends FilmSegment {
  jobId: string;
  status: FilmJobStatus;
  attempts: number;
}

/** What the user tells the film about their product. Optional; never filled in by a model. */
export interface FilmStory {
  origin?: string;
  aha?: string;
  /** Everything the maker wants Snow to know, in one field. Text in double quotes is said word for word. */
  notes?: string;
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
    /** For a kit job started from the scan while the site capture still runs: add the screens when they land. */
    waitForCapture?: boolean;
    /** Auto (collect and kit jobs): the film starts from the default choice as soon as the kit is ready. */
    autoFilm?: boolean;
    /** For a film job: also run the free-form scene artist (slower; off by default since the speed work). */
    heroScenes?: boolean;
    durationSec?: number;
    story?: FilmStory;
    /** Other jobs whose folders this job may read (set by the server, never by the worker). */
    readJobs?: string[];
    /** For render and mux jobs: the film they belong to. */
    parentId?: string;
    segment?: FilmSegment;
    segments?: { index: number; jobId: string }[];
    /** For a film job: the kit it was built from. */
    kitJobId?: string;
  };
  /** For a collect job: the kit job started from it. */
  kitJobId?: string;
  /** For a kit job: the film started from it (Auto, or the Make the film button). */
  filmJobId?: string;
  /** For a film job: where it is. */
  stage?: 'directing' | 'rendering' | 'joining' | 'done';
  renders?: FilmRenderPart[];
  muxJobId?: string;
  /** For a film job: the finished video and its contact sheet, as storage keys under films/. */
  video?: { key: string; sheet?: string; durationSec?: number };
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
