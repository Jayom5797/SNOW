'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight, Clapperboard, Code2, Eye, Globe, Layers, Play } from 'lucide-react';
import { AppHeader } from '@/components/layout/app-header';
import { ThinkingOrb } from '@/components/ui/thinking-orb';
import { formatTimecode } from '@/lib/utils';

interface GalleryItem {
  id: string;
  title: string;
  themeTitle: string;
  videoType: string;
  durationSec: number;
  ownerName: string;
  views: number;
  likes: number;
  palette: { background: string; accent: string; accentAlt: string; text: string };
}

export default function LandingPage() {
  const [featured, setFeatured] = useState<GalleryItem[]>([]);

  useEffect(() => {
    fetch('/api/gallery')
      .then((r) => r.json())
      .then((d) => setFeatured((d.jobs || []).slice(0, 3)))
      .catch(() => undefined);
  }, []);

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
      <AppHeader />

      <main>
        {/* Hero */}
        <section className="feral-stage-bg border-b border-[var(--border)]">
          <div className="mx-auto grid max-w-[1320px] items-center gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[1.1fr_0.9fr] lg:py-24">
            <div className="space-y-6">
              <div className="inline-flex items-center gap-2 rounded-full border border-[var(--accent)]/35 bg-[var(--accent-soft)] px-3 py-1 font-mono-code text-xs text-[var(--accent)]">
                <ThinkingOrb state="planning" size={16} />
                Free Tier Ready · 266 Snow Styles · 295 Production Skills
              </div>

              <h1 className="font-display text-4xl font-bold leading-[1.06] tracking-tight sm:text-5xl lg:text-6xl">
                Turn prompts into editable 30s to 90s videos
              </h1>

              <p className="max-w-xl text-base text-[var(--fg-muted)] sm:text-lg">
                Snow Studio pairs Google AI Studio free models with component-based motion graphics
                so you can inspect, highlight, and edit every layer (ships, waves, diagrams, copy,
                and timelines) before exporting H.264 MP4s locally with FFmpeg.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  href="/studio"
                  className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-[var(--accent)] px-5 py-3 text-sm font-semibold text-[var(--accent-fg)] transition-opacity hover:opacity-90"
                >
                  <Clapperboard className="h-4 w-4" />
                  Create a Video
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/snow-studio"
                  className="inline-flex min-h-[46px] items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-5 py-3 text-sm font-semibold text-[var(--fg)] hover:bg-[var(--surface-muted)]"
                >
                  <Code2 className="h-4 w-4 text-[var(--accent)]" />
                  Try Snow Studio (Sample)
                </Link>
                <Link
                  href="/gallery"
                  className="inline-flex min-h-[46px] items-center gap-2 rounded-xl px-4 py-3 text-sm font-medium text-[var(--fg-muted)] hover:text-[var(--fg)]"
                >
                  <Globe className="h-4 w-4" />
                  Explore Gallery
                </Link>
              </div>
            </div>

            {/* Visual Stage Preview Card */}
            <div className="rounded-2xl border border-[var(--border)] bg-[#060C15] p-4 shadow-2xl">
              <div className="relative flex aspect-video flex-col justify-between overflow-hidden rounded-xl border border-[#223447] bg-gradient-to-br from-[#071526] via-[#0B2237] to-[#040B13] p-6">
                <div className="flex items-center justify-between font-mono-code text-[11px] text-[#E9AD52]">
                  <span>SAMPLE · VISIBLE TO ALL</span>
                  <span className="text-[#9CB7CE]">00:00 / 00:50 · 30 FPS</span>
                </div>

                <div className="relative z-10 max-w-sm">
                  <div className="mb-2 h-1 w-14 rounded bg-[#E9AD52]" />
                  <div className="font-display text-3xl font-bold text-white">
                    Edit Every Layer Live
                  </div>
                  <p className="mt-2 text-xs text-[#9DB7CF]">
                    Click PirateShip, OceanWaves, Moon, Lighthouse, or any diagram node to edit
                    props or React code in real time.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <span className="rounded bg-[#E9AD52]/20 px-2 py-0.5 font-mono-code text-[10px] text-[#E9AD52]">
                    &lt;PirateShip /&gt;
                  </span>
                  <span className="rounded bg-[#57C4D8]/20 px-2 py-0.5 font-mono-code text-[10px] text-[#57C4D8]">
                    &lt;OceanWaves /&gt;
                  </span>
                  <span className="rounded bg-[#5BC092]/20 px-2 py-0.5 font-mono-code text-[10px] text-[#5BC092]">
                    Apply to All Scenes
                  </span>
                </div>

                {/* Decorative moon disc */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-10 right-10 h-20 w-20 rounded-full bg-gradient-to-br from-white via-[#DCEAF4] to-[#6DA4C0] opacity-85 shadow-[0_0_50px_rgba(130,200,230,0.4)]"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Core capabilities */}
        <section className="mx-auto max-w-[1320px] px-4 py-14 sm:px-6">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
              <Layers className="mb-3 h-5 w-5 text-[var(--accent)]" />
              <h2 className="font-display text-base font-semibold">561 Indexed Snow Skills</h2>
              <p className="mt-1.5 text-sm text-[var(--fg-muted)]">
                Gemini automatically matches your prompt and uploaded files to Snow visual styles
                and production cues unless you choose one manually.
              </p>
            </div>
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
              <Code2 className="mb-3 h-5 w-5 text-[var(--accent)]" />
              <h2 className="font-display text-base font-semibold">Component & Timeline Editor</h2>
              <p className="mt-1.5 text-sm text-[var(--fg-muted)]">
                Highlight individual visual layers directly on the canvas, tweak live props or
                custom code, apply settings to all scenes, and export standalone Remotion TSX.
              </p>
            </div>
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
              <Globe className="mb-3 h-5 w-5 text-[var(--accent)]" />
              <h2 className="font-display text-base font-semibold">Public Gallery & Watch Page</h2>
              <p className="mt-1.5 text-sm text-[var(--fg-muted)]">
                Keep videos private in your Dashboard or publish them to the shared Gallery with a
                YouTube-style watch page, chapters, likes, comments, and MP4 download.
              </p>
            </div>
          </div>
        </section>

        {/* Featured public gallery */}
        <section className="mx-auto max-w-[1320px] px-4 pb-16 sm:px-6">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl font-bold tracking-tight">
                From the Public Gallery
              </h2>
              <p className="text-sm text-[var(--fg-muted)]">
                Public videos generated and shared by creators on Snow Studio.
              </p>
            </div>
            <Link
              href="/gallery"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--accent)] hover:underline"
            >
              View all videos <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          {featured.length === 0 ? (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center text-sm text-[var(--fg-muted)]">
              No public videos yet. Create one in{' '}
              <Link href="/studio" className="text-[var(--accent)] underline">
                Create Studio
              </Link>
              .
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {featured.map((item) => (
                <Link
                  key={item.id}
                  href={`/export/${encodeURIComponent(item.id)}`}
                  className="group overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] transition-colors hover:border-[var(--accent)]/60"
                >
                  <div
                    className="relative flex aspect-video items-end justify-between p-4"
                    style={{
                      background: `radial-gradient(circle at 80% 25%, ${item.palette.accentAlt}44, transparent 58%), linear-gradient(135deg, ${item.palette.background}, #08121E)`,
                    }}
                  >
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm transition-transform group-hover:scale-110">
                      <Play className="h-4 w-4 fill-current" />
                    </div>
                    <span className="rounded bg-black/75 px-2 py-0.5 font-mono-code text-[11px] text-white">
                      {formatTimecode(item.durationSec)}
                    </span>
                  </div>
                  <div className="p-4">
                    <h3 className="line-clamp-1 font-display text-base font-semibold text-[var(--fg)]">
                      {item.title}
                    </h3>
                    <div className="mt-1 flex items-center justify-between text-xs text-[var(--fg-muted)]">
                      <span>{item.ownerName} · {item.themeTitle}</span>
                      <span className="inline-flex items-center gap-1 font-mono-code">
                        <Eye className="h-3 w-3" /> {item.views}
                      </span>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
