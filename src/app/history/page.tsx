'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Download, ExternalLink, Film } from 'lucide-react';
import { AppHeader } from '@/components/layout/app-header';
import type { StudioJob } from '@/lib/schemas';
import { formatTimecode } from '@/lib/utils';

export default function HistoryPage() {
  const [jobs, setJobs] = useState<StudioJob[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/jobs')
      .then((r) => r.json())
      .then((data) => setJobs(data.jobs || []))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
      <AppHeader />

      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 sm:py-8">
        <div className="mb-6 border-b border-[var(--border)] pb-5">
          <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
            Render History
          </h1>
          <p className="mt-1 text-sm text-[var(--fg-muted)]">
            Every storyboard plan and exported MP4 saved locally on this machine.
          </p>
        </div>

        {loading ? (
          <p className="py-12 text-center text-sm text-[var(--fg-muted)]">Loading jobs...</p>
        ) : jobs.length === 0 ? (
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-10 text-center">
            <Film className="mx-auto mb-3 h-8 w-8 text-[var(--accent)]" />
            <h2 className="font-display text-base font-semibold text-[var(--fg)]">
              No projects saved yet
            </h2>
            <p className="mt-1 text-sm text-[var(--fg-muted)]">
              Create your first storyboard in the Studio to see it listed here.
            </p>
            <Link
              href="/"
              className="mt-4 inline-flex rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-fg)]"
            >
              Open Studio
            </Link>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {jobs.map((job) => (
              <article
                key={job.id}
                className="flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="rounded bg-[var(--surface-muted)] px-2 py-0.5 font-mono-code text-[10px] text-[var(--accent)]">
                      {job.status}
                    </span>
                    <span className="font-mono-code text-[11px] text-[var(--fg-muted)]">
                      {formatTimecode(job.storyboard.totalDurationSec)} · {job.storyboard.aspectRatio}
                    </span>
                  </div>
                  <h2 className="mt-2 font-display text-base font-semibold text-[var(--fg)]">
                    {job.storyboard.projectTitle}
                  </h2>
                  <p className="mt-1 line-clamp-2 text-xs text-[var(--fg-muted)]">{job.prompt}</p>
                  <div className="mt-2 text-[11px] text-[var(--fg-muted)]">
                    Theme: {job.storyboard.selectedThemeTitle} · {job.storyboard.scenes.length} scenes
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-3">
                  <Link
                    href={`/?job=${encodeURIComponent(job.id)}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--fg)] hover:bg-[var(--surface-muted)]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> Open in Studio
                  </Link>
                  {job.outputVideoUrl && (
                    <a
                      href={`${job.outputVideoUrl}?download=1`}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--ok-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--ok)]"
                    >
                      <Download className="h-3.5 w-3.5" /> MP4
                    </a>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
