'use client';

import { useEffect, useRef, useState } from 'react';
import { WorkspaceBar } from '@/components/layout/workspace-bar';
import { defaultChoice, shotRoom } from '@/lib/film/choice';

const field = 'w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm';
const label = 'block text-sm font-medium text-[var(--fg)]';
const hint = 'mt-1 text-xs text-[var(--fg-muted)]';
const primary = 'inline-flex items-center justify-center rounded-lg bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-fg)] disabled:opacity-50';

interface JobView {
  id: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  events: Array<{ at: string; message: string }>;
  error?: string;
  kitJobId?: string;
  filmJobId?: string;
}
interface FilmLinks {
  videoUrl: string;
  sheetUrl: string | null;
}
interface KitComponent {
  id: string;
  kind: string;
  title: string;
  why?: string;
  score: number;
  status: 'ready' | 'failed';
  by: 'kiro' | 'code';
  error?: string;
  warning?: string;
  emptyState?: boolean;
  previewUrl: string | null;
  source?: { file: string; line?: number } | null;
  stats?: { count?: number | null } | null;
}
interface KitView {
  summary: { name: string | null; oneLine: string | null; features: Array<{ text: string; source: { file: string; line: number } }> };
  components: KitComponent[];
  warnings: string[];
  credits: number;
}

const NOTES_HINT =
  'Anything that helps Snow tell your story: how the product started, the problem it solves and for whom, the moment it clicked, what makes it different, results you can point to, the event or competition it is for, and the one shot you would love to see. Put anything that must be said word for word in double quotes, for example "Kiroween 2026". Snow uses your words as written and never invents story details.';

async function readJson<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status}).`);
  return data;
}

export default function NewFilmPage() {
  const [repoUrl, setRepoUrl] = useState('');
  const [ref, setRef] = useState('');
  const [liveUrl, setLiveUrl] = useState('');
  const [durationSec, setDurationSec] = useState(60);
  const [story, setStory] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [collect, setCollect] = useState<JobView | null>(null);
  const [kitJob, setKitJob] = useState<JobView | null>(null);
  const [kit, setKit] = useState<KitView | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [missed, setMissed] = useState('');
  const [saved, setSaved] = useState('');
  const [film, setFilm] = useState<JobView | null>(null);
  const [auto, setAuto] = useState(false);
  const [links, setLinks] = useState<FilmLinks | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const stop = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);

  const poll = (collectId: string) => {
    stop();
    timer.current = setInterval(async () => {
      try {
        const c = (await readJson<{ job: JobView }>(await fetch(`/api/film/jobs/${collectId}`, { cache: 'no-store' }))).job;
        setCollect(c);
        if (c.status === 'failed') return stop();
        if (!c.kitJobId) return;
        const k = (await readJson<{ job: JobView }>(await fetch(`/api/film/jobs/${c.kitJobId}`, { cache: 'no-store' }))).job;
        setKitJob(k);
        if (k.status === 'failed') return stop();
        if (k.status !== 'completed') return;
        // Auto: the server starts the film from the kit; follow it as soon as it exists
        if (auto) {
          if (k.filmJobId) followFilm(k.filmJobId);
          return;
        }
        stop();
        const data = await readJson<{ kit: KitView | null; choices: { chosen: string[] } | null }>(await fetch(`/api/film/kit/${k.id}`, { cache: 'no-store' }));
        if (!data.kit) return;
        setKit(data.kit);
        // Pre-select ready components Kiro rated well; empty screens start unselected. The user decides.
        // the same rule the worker uses: at least one of every kind, then the rest by score, sized to the film length
        setChosen(new Set(data.choices?.chosen ?? defaultChoice(data.kit.components, durationSec)));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not read the progress.');
        stop();
      }
    }, 3000);
  };

  /** Follows a film job until its video is ready or it fails. */
  const followFilm = (filmId: string) => {
    stop();
    timer.current = setInterval(async () => {
      try {
        const r = await readJson<{ job: JobView; links: FilmLinks | null }>(await fetch(`/api/film/jobs/${filmId}`, { cache: 'no-store' }));
        setFilm(r.job);
        if (r.job.status === 'completed') {
          setLinks(r.links);
          stop();
        }
        if (r.job.status === 'failed') stop();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not read the progress.');
        stop();
      }
    }, 4000);
  };
  const start = async () => {
    setError('');
    setFilm(null);
    setLinks(null);
    setCollect(null);
    setKitJob(null);
    setKit(null);
    setSaved('');
    try {
      const data = await readJson<{ id: string }>(
        await fetch('/api/film/new', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ repoUrl, ref: ref || undefined, liveUrl: liveUrl || undefined, durationSec, story, auto }),
        })
      );
      poll(data.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start the film.');
    }
  };

  const save = async () => {
    if (!kitJob) return;
    setSaved('');
    try {
      await readJson(await fetch(`/api/film/kit/${kitJob.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chosen: [...chosen], hidden: [], missed: missed || undefined }) }));
      setSaved('Choices saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the choices.');
    }
  };

  const make = async () => {
    if (!kitJob) return;
    setSaved('');
    setError('');
    setFilm(null);
    setLinks(null);
    try {
      const data = await readJson<{ filmId: string }>(
        await fetch(`/api/film/kit/${kitJob.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chosen: [...chosen], hidden: [], missed: missed || undefined, make: true, durationSec }) })
      );
      followFilm(data.filmId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start the film.');
    }
  };

  // one shot about every 8 s (director.mjs maxChapters)
  const room = shotRoom(durationSec);
  const running = Boolean(collect && !kit && collect.status !== 'failed' && kitJob?.status !== 'failed');
  const making = Boolean(film && film.status !== 'completed' && film.status !== 'failed');
  const events = [...(collect?.events ?? []), ...(kitJob?.events ?? []), ...(film?.events ?? [])];

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
      <WorkspaceBar title="New film" />
      <main className="mx-auto max-w-5xl space-y-8 px-5 py-8">
        <section className="space-y-4">
          <h1 className="text-2xl font-semibold">A video made from your product</h1>
          <p className="text-sm text-[var(--fg-muted)]">
            Snow reads your repository and your live site, finds what can be reused (logos, colours, diagrams, screens, effects, facts) and lets you choose what goes into the video.
          </p>
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className={label} htmlFor="repo">GitHub repository</label>
              <input id="repo" className={field} placeholder="https://github.com/owner/repo" value={repoUrl} onChange={(e) => setRepoUrl(e.target.value)} />
              <p className={hint}>Public repositories only for now.</p>
            </div>
            <div>
              <label className={label} htmlFor="ref">Branch (optional)</label>
              <input id="ref" className={field} placeholder="main" value={ref} onChange={(e) => setRef(e.target.value)} />
            </div>
            <div>
              <label className={label} htmlFor="live">Live site (optional)</label>
              <input id="live" className={field} placeholder="https://your-product.com" value={liveUrl} onChange={(e) => setLiveUrl(e.target.value)} />
              <p className={hint}>Only public pages are visited. Nothing is clicked.</p>
            </div>
            <div>
              <label className={label} htmlFor="len">Length: {durationSec} s</label>
              <input id="len" type="range" min={30} max={180} step={10} value={durationSec} onChange={(e) => setDurationSec(Number(e.target.value))} className="w-full" />
            </div>
          </div>
          <div>
            <label className={label} htmlFor="notes">About your product (optional)</label>
            <textarea id="notes" className={field} rows={6} maxLength={6000} placeholder={NOTES_HINT} value={story.notes ?? ''} onChange={(e) => setStory({ ...story, notes: e.target.value })} />
            <p className={hint}>Use quotes for exact words, for example &quot;Kiroween 2026&quot;. Everything else is optional.</p>
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
            <span>
              <span className="font-medium">Auto: make the film for me</span>
              <span className="block text-xs text-[var(--fg-muted)]">Skip the choice screen. Snow picks a mix of every kind of material it finds (pictures, screens, 3D models, diagrams, facts) sized to the length.</span>
            </span>
          </label>
          <button type="button" className={primary} disabled={!repoUrl || running} onClick={() => void start()}>
            {running || making ? 'Working...' : auto ? 'Make my film' : 'Find my material'}
          </button>
          {error && <p className="rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger)]">{error}</p>}
        </section>

        {events.length > 0 && (
          <section className="space-y-2">
            <h2 className="text-lg font-semibold">Progress</h2>
            <ul className="space-y-1 font-mono text-xs text-[var(--fg-muted)]">
              {events.map((e, i) => (
                <li key={i}>{e.at.slice(11, 19)} {e.message}</li>
              ))}
            </ul>
            {(collect?.status === 'failed' || kitJob?.status === 'failed') && (
              <p className="text-sm text-[var(--danger)]">{collect?.error || kitJob?.error || 'The job failed.'}</p>
            )}
          </section>
        )}

        {kit && (
          <section className="space-y-4">
            <div>
              <h2 className="text-lg font-semibold">Choose what goes into the video</h2>
              <p className="text-sm text-[var(--fg-muted)]">
                {kit.summary.name}{kit.summary.oneLine ? `: ${kit.summary.oneLine}` : ''} · {kit.components.filter((c) => c.status === 'ready').length} items found · {kit.credits} credits used
              </p>
              {kit.warnings.map((w, i) => (
                <p key={i} className="mt-1 text-xs text-[var(--warn,#d7a542)]">{w}</p>
              ))}
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {kit.components.map((c) => {
                const on = chosen.has(c.id);
                const usable = c.status === 'ready';
                return (
                  <button
                    key={c.id}
                    type="button"
                    disabled={!usable}
                    onClick={() => {
                      const next = new Set(chosen);
                      if (on) next.delete(c.id);
                      else next.add(c.id);
                      setChosen(next);
                    }}
                    className={`overflow-hidden rounded-xl border text-left transition ${on ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]' : 'border-[var(--border)]'} ${usable ? '' : 'opacity-50'}`}
                  >
                    <div className="flex h-40 items-center justify-center bg-black">
                      {c.previewUrl ? <img src={c.previewUrl} alt={c.title} className="max-h-40 w-full object-contain" /> : <span className="text-xs text-[var(--fg-muted)]">{c.kind}</span>}
                    </div>
                    <div className="space-y-1 p-3 text-xs">
                      <p className="text-sm font-medium text-[var(--fg)]">{c.title}</p>
                      <p className="text-[var(--fg-muted)]">{c.kind} · score {c.score}{c.emptyState ? ' · empty screen' : ''}{c.stats?.count ? ` · ${c.stats.count.toLocaleString()} points` : ''}</p>
                      {c.why && <p className="text-[var(--fg-muted)]">{c.why}</p>}
                      {c.source?.file && <p className="truncate font-mono text-[10px] text-[var(--fg-muted)]">{c.source.file}</p>}
                      {c.warning && <p className="text-[var(--warn,#d7a542)]">{c.warning}</p>}
                      {c.error && <p className="text-[var(--danger)]">{c.error}</p>}
                    </div>
                  </button>
                );
              })}
            </div>
            {kit.summary.features.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold">Features Snow found in your README</h3>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-[var(--fg-muted)]">
                  {kit.summary.features.map((f, i) => (
                    <li key={i}>{f.text} <span className="font-mono text-[10px]">({f.source.file}:{f.source.line})</span></li>
                  ))}
                </ul>
              </div>
            )}
            <div>
              <label className={label} htmlFor="missed">Something we missed?</label>
              <textarea id="missed" className={field} rows={2} placeholder="A file path, or describe the effect or screen" value={missed} onChange={(e) => setMissed(e.target.value)} />
            </div>
            {chosen.size > room && (
              <p className="text-xs text-[var(--warn,#d7a542)]">
                A {durationSec} s film has room for about {room} shots and you chose {chosen.size}. Snow will use the strongest {room}, and at least one of each kind. Choose fewer, or make the film longer, to decide for yourself.
              </p>
            )}
            <div className="flex flex-wrap gap-3">
              <button type="button" className={primary} disabled={making || chosen.size === 0} onClick={() => void make()}>
                {making ? 'Making the film...' : `Make the film (${chosen.size} parts, ${durationSec} s)`}
              </button>
              <button type="button" className="rounded-lg border border-[var(--border)] px-4 py-2 text-sm" onClick={() => void save()}>Only save my choices</button>
            </div>
            {saved && <p className="text-sm text-[var(--fg-muted)]">{saved}</p>}
            {film?.status === 'failed' && <p className="text-sm text-[var(--danger)]">{film.error || 'The film failed.'}</p>}
          </section>
        )}

        {links?.videoUrl && (
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Your film</h2>
            <video src={links.videoUrl} controls className="w-full rounded-xl border border-[var(--border)] bg-black" />
            <a href={links.videoUrl} download className="text-sm text-[var(--accent)] underline">Download the video</a>
          </section>
        )}
      </main>
    </div>
  );
}
