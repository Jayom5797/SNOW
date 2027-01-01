'use client';

import { useEffect, useRef, useState } from 'react';
import { WorkspaceBar } from '@/components/layout/workspace-bar';

interface JobView {
  id: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  events: Array<{ at: string; message: string }>;
  usage: Array<{ at: string; step: string; model: string | null; credits: number | null; seconds: number | null }>;
  result?: unknown;
  error?: string;
}

const button = 'inline-flex items-center justify-center rounded-lg bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-fg)] disabled:opacity-50';

/** Admin page: runs the Kiro probe on a worker and shows what it measured. */
export default function FilmProbePage() {
  const [job, setJob] = useState<JobView | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const stop = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);

  const poll = (id: string) => {
    stop();
    timer.current = setInterval(async () => {
      try {
        const res = await fetch(`/api/film/jobs/${id}`, { cache: 'no-store' });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not read the job.');
        setJob(data.job as JobView);
        if (data.job.status === 'completed' || data.job.status === 'failed') {
          stop();
          setBusy(false);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not read the job.');
        stop();
        setBusy(false);
      }
    }, 3000);
  };

  const start = async () => {
    setBusy(true);
    setError('');
    setJob(null);
    try {
      const res = await fetch('/api/film/probe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not start the probe.');
      poll(data.id as string);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start the probe.');
      setBusy(false);
    }
  };

  const credits = job ? job.usage.reduce((sum, u) => sum + (u.credits ?? 0), 0) : 0;

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
      <WorkspaceBar title="Film engine probe" />
      <main className="mx-auto max-w-3xl space-y-5 px-5 py-8">
        <p className="text-sm text-[var(--fg-muted)]">
          Starts a worker task that runs Kiro CLI a few times and reports credits, time, image reading and burst behavior.
          It spends real Kiro credits (limit 3 for this run). Film admins only.
        </p>
        <button type="button" className={button} disabled={busy} onClick={() => void start()}>
          {busy ? 'Running...' : 'Run the Kiro probe'}
        </button>
        {error && <p className="rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger)]">{error}</p>}
        {job && (
          <section className="space-y-3 text-sm">
            <p>
              Status: <strong>{job.status}</strong> · credits used: <strong>{credits.toFixed(3)}</strong>
              {job.error ? ` · error: ${job.error}` : ''}
            </p>
            <ul className="space-y-1 font-mono text-xs text-[var(--fg-muted)]">
              {job.events.map((e, i) => (
                <li key={i}>
                  {e.at.slice(11, 19)} {e.message}
                </li>
              ))}
            </ul>
            {job.result !== undefined && (
              <pre className="max-h-[32rem] overflow-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 text-xs">
                {JSON.stringify(job.result, null, 2)}
              </pre>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
