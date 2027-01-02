'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  Clapperboard,
  Code2,
  Download,
  Eye,
  Film,
  Globe,
  Lock,
  Play,
  Trash2,
} from 'lucide-react';
import { AppHeader } from '@/components/layout/app-header';
import { AuthGate } from '@/components/layout/auth-gate';
import { FILM_MAKER_PATH } from '@/lib/film/routes';
import { formatTimecode } from '@/lib/utils';

interface DashboardJob {
  id: string;
  title: string;
  themeTitle: string;
  videoType: string;
  durationSec: number;
  status: string;
  isPublic: boolean;
  ownerName: string;
  views: number;
  likes: number;
  outputVideoUrl: string | null;
  palette: { background: string; accent: string; accentAlt: string };
}

interface SessionUser {
  id: string;
  name: string;
  email: string;
}

export default function DashboardPage() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [jobs, setJobs] = useState<DashboardJob[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const [meRes, gRes] = await Promise.all([
        fetch('/api/auth/me'),
        fetch('/api/gallery?scope=mine'),
      ]);
      const meData = await meRes.json();
      const gData = await gRes.json();
      setUser(meData.user || null);
      setJobs(gData.jobs || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const togglePublic = async (job: DashboardJob) => {
    const next = !job.isPublic;
    const res = await fetch(`/api/jobs/${job.id}/engage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'visibility', isPublic: next }),
    });
    if (res.ok) {
      setJobs((prev) => prev.map((j) => (j.id === job.id ? { ...j, isPublic: next } : j)));
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this project permanently?')) return;
    const res = await fetch(`/api/jobs/${id}`, { method: 'DELETE' });
    if (res.ok) {
      setJobs((prev) => prev.filter((j) => j.id !== id));
    }
  };

  const publicCount = jobs.filter((j) => j.isPublic).length;
  const exportedCount = jobs.filter((j) => Boolean(j.outputVideoUrl)).length;
  const totalViews = jobs.reduce((a, b) => a + b.views, 0);

  return (
    <AuthGate
      title="Sign in for Your Personal Gallery"
      description="Log in to manage your private drafts, publish videos to the public Gallery, and view your stats."
    >
      <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
      <AppHeader />

      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 sm:py-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border)] pb-5">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
              {user ? `${user.name}'s Dashboard` : 'Creator Dashboard'}
            </h1>
            <p className="mt-1 text-sm text-[var(--fg-muted)]">
              {user
                ? `Signed in as ${user.email}`
                : 'Showing local workspace projects. Sign in or sign up to claim new videos under your creator name.'}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Link
              href="/studio"
              className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-fg)]"
            >
              <Clapperboard className="h-4 w-4" /> New Video
            </Link>
            <Link
              href="/snow-studio"
              className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium"
            >
              <Code2 className="h-4 w-4 text-[var(--accent)]" /> Snow Studio Editor
            </Link>
            <Link
              href={FILM_MAKER_PATH}
              className="inline-flex items-center gap-2 rounded-lg border border-[var(--accent)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold"
            >
              <Film className="h-4 w-4 text-[var(--accent)]" /> Film Maker
            </Link>
          </div>
        </div>

        {/* Real metrics computed from local jobs only */}
        <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ['Total Projects', jobs.length],
            ['Public in Gallery', publicCount],
            ['Exported MP4s', exportedCount],
            ['Total Views', totalViews],
          ].map(([label, value]) => (
            <div
              key={String(label)}
              className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4"
            >
              <div className="text-xs text-[var(--fg-muted)]">{label}</div>
              <div className="mt-1 font-display text-2xl font-bold text-[var(--fg)]">
                {value}
              </div>
            </div>
          ))}
        </div>

        {loading ? (
          <p className="py-12 text-center text-sm text-[var(--fg-muted)]">Loading projects...</p>
        ) : jobs.length === 0 ? (
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-12 text-center">
            <h2 className="font-display text-lg font-semibold">No videos created yet</h2>
            <p className="mt-1 text-sm text-[var(--fg-muted)]">
              Head to Create Studio to generate your first 30s to 90s video.
            </p>
            <Link
              href="/studio"
              className="mt-4 inline-flex rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-fg)]"
            >
              Create First Video
            </Link>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {jobs.map((job) => (
              <article
                key={job.id}
                className="flex flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]"
              >
                <Link
                  href={`/export/${encodeURIComponent(job.id)}`}
                  className="relative flex aspect-video items-end justify-between p-4"
                  style={{
                    background: `radial-gradient(circle at 80% 25%, ${job.palette.accentAlt}44, transparent 60%), linear-gradient(135deg, ${job.palette.background}, #08121E)`,
                  }}
                >
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white">
                    <Play className="h-4 w-4 fill-current" />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="rounded bg-black/75 px-2 py-0.5 font-mono-code text-[10px] text-white">
                      {formatTimecode(job.durationSec)}
                    </span>
                  </div>
                </Link>

                <div className="flex flex-1 flex-col justify-between p-4">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-code text-[10px] text-[var(--accent)]">
                        {job.themeTitle}
                      </span>
                      <button
                        type="button"
                        onClick={() => void togglePublic(job)}
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                          job.isPublic
                            ? 'bg-[var(--ok-soft)] text-[var(--ok)]'
                            : 'bg-[var(--surface-muted)] text-[var(--fg-muted)]'
                        }`}
                      >
                        {job.isPublic ? <Globe className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
                        {job.isPublic ? 'Public' : 'Private'}
                      </button>
                    </div>
                    <h2 className="mt-1.5 line-clamp-1 font-display text-base font-semibold">
                      {job.title}
                    </h2>
                    <div className="mt-1 flex items-center gap-3 text-xs text-[var(--fg-muted)]">
                      <span className="inline-flex items-center gap-1">
                        <Eye className="h-3 w-3" /> {job.views} views
                      </span>
                      <span>{job.likes} likes</span>
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-[var(--border)] pt-3">
                    <Link
                      href={`/snow-studio?job=${encodeURIComponent(job.id)}`}
                      className="rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-xs font-medium hover:bg-[var(--surface-muted)]"
                    >
                      Edit
                    </Link>
                    <Link
                      href={`/export/${encodeURIComponent(job.id)}`}
                      className="rounded-lg bg-[var(--accent-soft)] px-2.5 py-1.5 text-xs font-semibold text-[var(--accent)]"
                    >
                      Watch / Export
                    </Link>
                    {job.outputVideoUrl && (
                      <a
                        href={`${job.outputVideoUrl}?download=1`}
                        className="inline-flex items-center gap-1 rounded-lg bg-[var(--ok-soft)] px-2 py-1.5 text-xs font-semibold text-[var(--ok)]"
                      >
                        <Download className="h-3 w-3" /> MP4
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleDelete(job.id)}
                      aria-label={`Delete ${job.title}`}
                      className="ml-auto rounded-lg p-1.5 text-[var(--fg-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </main>
      </div>
    </AuthGate>
  );
}
