import { safeId } from '../utils';
import { getObjectJson } from '../storage';
import { createAndDispatch } from './start';
import { getFilmJob, updateFilmJob, type FilmJob, type FilmJobKind, type FilmRenderPart, type FilmSegment } from './jobs';

/**
 * Rendering a film: the timeline is split into segments that render in separate tasks at the same time,
 * because every frame depends only on its time. When every segment is in, one mux job joins them with the audio.
 * The server drives this from worker reports, so nothing waits on the browser or on a long request.
 */

// 10 s segments, all at once (speed work). 11 render tasks at 2 vCPU plus the film task stay inside the 12-task limit and the 30 vCPU quota.
const SEGMENT_SEC = 10;
const MAX_SEGMENTS = 11;
const MAX_ATTEMPTS = 2;

interface TimelineHead {
  durationSec?: number;
  fps?: number;
}

export function planSegments(durationSec: number, fps: number): FilmSegment[] {
  const frames = Math.max(1, Math.round(durationSec * fps));
  const n = Math.min(MAX_SEGMENTS, Math.max(1, Math.ceil(durationSec / SEGMENT_SEC)));
  const out: FilmSegment[] = [];
  for (let i = 0; i < n; i++) {
    out.push({ index: i, from: Math.round((i * frames) / n), to: Math.round(((i + 1) * frames) / n) });
  }
  return out;
}

function childJob(film: FilmJob, kind: 'render' | 'mux', input: FilmJob['input']): FilmJob {
  const now = new Date().toISOString();
  return {
    id: safeId(kind),
    kind,
    status: 'queued',
    createdAt: now,
    updatedAt: now,
    ownerId: film.ownerId,
    ownerEmail: film.ownerEmail,
    input: { parentId: film.id, ...input },
    events: [{ at: now, message: `Job created for film ${film.id}.` }],
    usage: [],
  };
}

async function startPart(film: FilmJob, segment: FilmSegment, attempts: number): Promise<FilmRenderPart> {
  const job = childJob(film, 'render', { segment, readJobs: [film.id, ...(film.input.readJobs ?? [])] });
  const started = await createAndDispatch(job);
  return { ...segment, jobId: job.id, status: started.ok ? 'running' : 'failed', attempts };
}

/** Called when the director has written films/<id>/timeline.json. Starts every segment at once. */
export async function startRenders(filmId: string): Promise<void> {
  const film = await getFilmJob(filmId);
  if (!film || film.renders?.length) return;
  const timeline = await getObjectJson<TimelineHead>(`films/${filmId}/timeline.json`);
  if (!timeline?.durationSec) {
    await failFilm(filmId, 'The film has no timeline.');
    return;
  }
  const segments = planSegments(Math.min(timeline.durationSec, 600), timeline.fps || 30);
  const parts = await Promise.all(segments.map((s) => startPart(film, s, 1)));
  await updateFilmJob(filmId, (j) => {
    j.stage = 'rendering';
    j.status = 'running';
    j.renders = parts;
    j.events.push({ at: new Date().toISOString(), message: `Rendering ${parts.length} segments at once (${timeline.durationSec} s at ${timeline.fps || 30} fps).` });
  });
  const failed = parts.filter((p) => p.status === 'failed');
  for (const p of failed) await onRenderFinished(p.jobId, false);
}

async function failFilm(filmId: string, message: string): Promise<void> {
  await updateFilmJob(filmId, (j) => {
    j.status = 'failed';
    j.error = message;
    j.events.push({ at: new Date().toISOString(), message: `Film failed: ${message}` });
  });
}

/** A render job reported. Retries a failed segment once; starts the mux when every segment is in. */
export async function onRenderFinished(renderJobId: string, ok: boolean): Promise<void> {
  const render = await getFilmJob(renderJobId);
  const filmId = render?.input.parentId;
  if (!filmId) return;
  const film = await getFilmJob(filmId);
  const part = film?.renders?.find((p) => p.jobId === renderJobId);
  if (!film || !part || film.status === 'failed') return;

  if (!ok) {
    if (part.attempts >= MAX_ATTEMPTS) {
      await failFilm(filmId, `Segment ${part.index} failed twice: ${render?.error ?? 'unknown error'}`);
      return;
    }
    const again = await startPart(film, { index: part.index, from: part.from, to: part.to }, part.attempts + 1);
    await updateFilmJob(filmId, (j) => {
      j.renders = (j.renders ?? []).map((p) => (p.jobId === renderJobId ? again : p));
      j.events.push({ at: new Date().toISOString(), message: `Segment ${part.index} failed; trying again as ${again.jobId}.` });
    });
    if (again.status === 'failed') await onRenderFinished(again.jobId, false);
    return;
  }

  // the compare-and-swap update may run more than once; only the run that is written decides
  const claim = { startMux: false };
  const muxId = safeId('mux');
  const updated = await updateFilmJob(filmId, (j) => {
    const renders: FilmRenderPart[] = (j.renders ?? []).map((p) => (p.jobId === renderJobId ? { ...p, status: 'completed' as const } : p));
    j.renders = renders;
    const done = renders.filter((p) => p.status === 'completed').length;
    j.events.push({ at: new Date().toISOString(), message: `Segment ${part.index} rendered (${done} of ${renders.length}).` });
    claim.startMux = false;
    if (done === renders.length && !j.muxJobId) {
      j.muxJobId = muxId;
      j.stage = 'joining';
      claim.startMux = true;
    }
  });
  if (!claim.startMux || !updated) return;
  const segments = (updated.renders ?? []).slice().sort((a, b) => a.index - b.index).map((p) => ({ index: p.index, jobId: p.jobId }));
  const mux = childJob(updated, 'mux', { segments, readJobs: [updated.id, ...(updated.input.readJobs ?? []), ...segments.map((s) => s.jobId)] });
  mux.id = muxId;
  const started = await createAndDispatch(mux);
  if (!started.ok) await failFilm(filmId, `The join could not start: ${started.error}`);
}

/** A queued job that could not be started at all: the film moves on as if its task had failed. */
export async function onJobStartFailed(jobId: string, kind: FilmJobKind): Promise<void> {
  if (kind === 'render') await onRenderFinished(jobId, false);
  if (kind === 'mux') await onMuxFinished(jobId, false);
}

/** The mux job reported: the film is finished, or it failed. */
export async function onMuxFinished(muxJobId: string, ok: boolean): Promise<void> {
  const mux = await getFilmJob(muxJobId);
  const filmId = mux?.input.parentId;
  if (!mux || !filmId) return;
  if (!ok) {
    await failFilm(filmId, `Joining the segments failed: ${mux.error ?? 'unknown error'}`);
    return;
  }
  const timeline = await getObjectJson<TimelineHead>(`films/${filmId}/timeline.json`);
  await updateFilmJob(filmId, (j) => {
    j.stage = 'done';
    j.status = 'completed';
    j.video = { key: `films/${muxJobId}/final.mp4`, sheet: `films/${muxJobId}/sheet.jpg`, durationSec: timeline?.durationSec };
    j.events.push({ at: new Date().toISOString(), message: 'The film is ready.' });
  });
}
