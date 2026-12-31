'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Eye, Heart, Play, Search } from 'lucide-react';
import { AppHeader } from '@/components/layout/app-header';
import { formatTimecode } from '@/lib/utils';

interface GalleryItem {
  id: string;
  title: string;
  summary: string;
  themeTitle: string;
  videoType: string;
  durationSec: number;
  aspectRatio: string;
  ownerName: string;
  views: number;
  likes: number;
  outputVideoUrl: string | null;
  palette: { background: string; accent: string; accentAlt: string };
}

export default function GalleryPage() {
  const [items, setItems] = useState<GalleryItem[]>([]);
  const [q, setQ] = useState('');
  const [themeFilter, setThemeFilter] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    if (themeFilter) params.set('theme', themeFilter);

    fetch(`/api/gallery?${params.toString()}`)
      .then((r) => r.json())
      .then((d) => {
        if (!cancelled) setItems(d.jobs || []);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [q, themeFilter]);

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
      <AppHeader />

      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 sm:py-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border)] pb-5">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
              Public Gallery
            </h1>
            <p className="mt-1 text-sm text-[var(--fg-muted)]">
              Community showcase of public videos created and shared in Snow Studio.
            </p>
          </div>

          <div className="relative w-full max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--fg-muted)]" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search public videos, themes, or creators..."
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] py-2 pr-3 pl-9 text-sm"
            />
          </div>
        </div>

        <div className="mb-5 flex flex-wrap gap-2">
          {['', 'Night Sea', 'Impasto', 'Aurora', 'Isometric', 'Whiteboard'].map((t) => (
            <button
              key={t || 'all'}
              type="button"
              onClick={() => setThemeFilter(t)}
              className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                themeFilter === t
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--fg-muted)] hover:text-[var(--fg)]'
              }`}
            >
              {t || 'All themes'}
            </button>
          ))}
        </div>

        {loading ? (
          <p className="py-12 text-center text-sm text-[var(--fg-muted)]">Loading gallery...</p>
        ) : items.length === 0 ? (
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-12 text-center">
            <h2 className="font-display text-base font-semibold">No matching public videos</h2>
            <p className="mt-1 text-sm text-[var(--fg-muted)]">
              Set any video to Public in your Dashboard or Snow Studio to feature it here.
            </p>
          </div>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((item) => (
              <Link
                key={item.id}
                href={`/export/${encodeURIComponent(item.id)}`}
                className="group overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] transition-colors hover:border-[var(--accent)]/60"
              >
                <div
                  className="relative flex aspect-video items-end justify-between p-4"
                  style={{
                    background: `radial-gradient(circle at 82% 24%, ${item.palette.accentAlt}50, transparent 58%), linear-gradient(135deg, ${item.palette.background}, #08121E)`,
                  }}
                >
                  <div className="flex h-11 w-11 items-center justify-center rounded-full bg-black/60 text-white transition-transform group-hover:scale-110">
                    <Play className="h-4 w-4 fill-current" />
                  </div>
                  <span className="rounded bg-black/80 px-2 py-0.5 font-mono-code text-[11px] text-white">
                    {formatTimecode(item.durationSec)}
                  </span>
                </div>

                <div className="flex gap-3 p-4">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] font-display text-sm font-bold text-[var(--accent)]">
                    {item.ownerName.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="line-clamp-2 font-display text-sm font-semibold text-[var(--fg)]">
                      {item.title}
                    </h2>
                    <div className="mt-1 text-xs text-[var(--fg-muted)]">
                      {item.ownerName} · {item.themeTitle}
                    </div>
                    <div className="mt-1 flex items-center gap-3 font-mono-code text-[11px] text-[var(--fg-muted)]">
                      <span className="inline-flex items-center gap-1">
                        <Eye className="h-3 w-3" /> {item.views}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Heart className="h-3 w-3" /> {item.likes}
                      </span>
                      <span>{item.aspectRatio}</span>
                    </div>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
