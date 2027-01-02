'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Eye, Play } from 'lucide-react';
import { AppHeader } from '@/components/layout/app-header';
import { Clouds } from '@/components/snow/clouds';
import { LegacyFooter } from '@/components/snow/legacy-footer';
import { SkyFlight } from '@/components/snow/sky-flight';
import { FILM_MAKER_PATH } from '@/lib/film/routes';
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

function randomGenerator(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const DOCS_INDEX = [
  { id: 'docs-studio', label: 'What Snow Studio is' },
  { id: 'docs-components', label: 'Component-level editing' },
  { id: 'docs-skills', label: '561 visual & production skills' },
  { id: 'docs-aws', label: 'AWS & AI architecture' },
];

export default function LandingPage() {
  const [featured, setFeatured] = useState<GalleryItem[]>([]);

  const stars = useMemo(() => {
    const random = randomGenerator(42);
    return Array.from({ length: 110 }, () => ({
      left: `${random() * 100}%`,
      top: `${random() * 62}%`,
      size: 1 + random() * 1.2,
      opacity: 0.12 + random() * 0.38,
    }));
  }, []);

  useEffect(() => {
    fetch('/api/gallery')
      .then((r) => r.json())
      .then((d) => setFeatured((d.jobs || []).slice(0, 3)))
      .catch(() => undefined);
  }, []);

  return (
    <div className="flex min-h-dvh flex-col bg-[#10100f] text-[var(--color-text)]">
      <AppHeader variant="hero" />

      <div className="flex-1 overflow-x-clip">
        {/* Exact Legacy SNOW Hero Section */}
        <main
          id="main"
          tabIndex={-1}
          data-sky="true"
          className="relative -mt-16 flex min-h-dvh flex-col items-center overflow-hidden bg-[#10100f] pt-16"
        >
          <span hidden />

          {stars.map((star, index) => (
            <span
              key={index}
              aria-hidden="true"
              className="pointer-events-none absolute rounded-full bg-[var(--color-core)]"
              style={{
                left: star.left,
                top: star.top,
                width: `${star.size}px`,
                height: `${star.size}px`,
                opacity: star.opacity,
              }}
            />
          ))}

          <Clouds />

          <h1 className="relative z-10 mt-[18vh] max-w-6xl px-6 text-center text-[min(46px,12vw)] font-medium leading-[1.04] text-[var(--color-text)] md:mt-[15vh] md:text-[88px]">
            You built it.
            <br />
            Now{' '}
            <span className="glow-text" data-glow="tell">
              tell
            </span>{' '}
            the story
          </h1>

          <p className="hero-lead relative z-10 mt-6 max-w-2xl px-6 text-center text-base leading-7 md:text-lg">
            Answer a few questions about what you made, say it in your own voice, and get a short
            video where you are the hero. What it says about your code is checked against your
            code.
          </p>

          <p className="relative z-10 mt-4 text-center text-sm">
            <Link
              href="/snow-studio"
              className="text-[var(--color-flame)] underline underline-offset-4 hover:text-[var(--color-core)]"
            >
              Watch a sample story, no account needed
            </Link>
          </p>

          <nav
            aria-label="Project links"
            className="relative z-10 mt-8 flex flex-wrap items-center justify-center gap-3 px-6"
          >
            <Link href={FILM_MAKER_PATH} className="btn-sm button-cream whitespace-nowrap">
              <span className="relative">Film Maker</span>
            </Link>
            <a
              href="https://github.com/Utsav-Singh-35/SNOW"
              target="_blank"
              rel="noreferrer"
              className="btn-sm button-cream whitespace-nowrap"
            >
              <span className="relative">View the repository</span>
            </a>
            <Link href="/sunken" className="btn-sm button-quiet whitespace-nowrap">
              <span className="relative">See the 404</span>
            </Link>
          </nav>

          <SkyFlight />
        </main>

        {/* Featured Public Gallery */}
        <section
          aria-labelledby="gallery-heading"
          className="relative z-10 border-t border-[var(--color-line)] bg-[#10100f] py-20"
        >
          <div className="mx-auto w-[min(1180px,calc(100%-48px))]">
            <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2
                  id="gallery-heading"
                  className="text-3xl font-medium tracking-[-0.03em] text-[var(--color-text)]"
                >
                  From the Public Gallery
                </h2>
                <p className="mt-2 text-sm text-[var(--color-muted)]">
                  Public videos created and shared by Snow Studio creators.
                </p>
              </div>
              <Link
                href="/gallery"
                className="inline-flex items-center gap-1.5 text-sm text-[var(--color-flame)] hover:text-[var(--color-core)] hover:underline"
              >
                Explore all videos <ArrowRight className="h-4 w-4" />
              </Link>
            </div>

            {featured.length === 0 ? (
              <div className="rounded-2xl border border-[var(--color-line)] bg-[var(--color-panel)] p-10 text-center text-sm text-[var(--color-muted)]">
                No public videos yet. Create your first video in{' '}
                <Link href="/studio" className="text-[var(--color-flame)] underline">
                  Create Studio
                </Link>
                .
              </div>
            ) : (
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {featured.map((item) => (
                  <Link
                    key={item.id}
                    href={`/export/${encodeURIComponent(item.id)}`}
                    className="group overflow-hidden rounded-2xl border border-[var(--color-line)] bg-[var(--color-panel)] transition-colors hover:border-[#ece4d433]"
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
                      <h3 className="line-clamp-1 text-base font-medium text-[var(--color-text)]">
                        {item.title}
                      </h3>
                      <div className="mt-1.5 flex items-center justify-between text-xs text-[var(--color-muted)]">
                        <span>
                          {item.ownerName} · {item.themeTitle}
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono-code">
                          <Eye className="h-3 w-3" /> {item.views}
                        </span>
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Legacy-style Docs Index Section */}
        <section id="docs" className="docs" aria-labelledby="docs-title">
          <div className="docs__inner">
            <aside className="docs__index">
              <h2 id="docs-title">Docs</h2>
              <p>How SNOW builds editable videos, and how the AWS stack fits together.</p>
              <nav aria-label="Docs sections">
                <ol>
                  {DOCS_INDEX.map((entry) => (
                    <li key={entry.id}>
                      <a href={`#${entry.id}`}>{entry.label}</a>
                    </li>
                  ))}
                </ol>
              </nav>
            </aside>

            <div className="docs__body">
              <article id="docs-studio">
                <h3>What Snow Studio is</h3>
                <p>
                  Snow Studio turns a prompt and optional reference files (images, PDFs, Markdown,
                  code, JSON) into a narrated 30s to 90s storyboard video with live canvas playback
                  and MP4 export.
                </p>
                <p>
                  Every project stays editable in the Remotion-style component editor. Publish to
                  the shared Gallery for anyone to watch on a YouTube-style page with chapters,
                  likes, and comments, or keep drafts private in your dashboard.
                </p>
              </article>

              <article id="docs-components">
                <h3>Component-level editing</h3>
                <p>
                  Switch between Preview mode and Edit mode right in the player. In Edit mode,
                  click any visual layer directly on the canvas to highlight it, drag it into
                  position, lock its style, adjust properties, apply edits across all scenes, or
                  right-click for quick actions.
                </p>
              </article>

              <article id="docs-skills">
                <h3>561 visual &amp; production skills</h3>
                <dl className="docs__levels">
                  <div>
                    <dt>266 Visual Styles</dt>
                    <dd>
                      Palettes, camera grammar, typography, and atmosphere presets — from Night Sea
                      and Isometric 2.5D to Swiss Motion and Whiteboard.
                    </dd>
                  </div>
                  <div>
                    <dt>295 Production Skills</dt>
                    <dd>
                      Planning, control, and review cues automatically matched to your brief so
                      every scene feels deliberate instead of templated.
                    </dd>
                  </div>
                  <div>
                    <dt>250 Motion References</dt>
                    <dd>
                      Searchable video previews with attribution in the Skills Library for fast
                      visual inspiration.
                    </dd>
                  </div>
                </dl>
              </article>

              <article id="docs-aws">
                <h3>AWS &amp; AI architecture</h3>
                <p>
                  Hosted on AWS Amplify Gen 3 with encrypted Amazon S3 storage (`snow-studio/`
                  prefix isolation, Range streaming), optional Amazon Polly voices and Amazon
                  Transcribe transcripts, and Google AI Studio Free Tier (`gemini-3.8-flash` +
                  `gemini-3.8-flash-tts`) for generation with no Bedrock required today.
                </p>
              </article>
            </div>
          </div>
        </section>

        <LegacyFooter />
      </div>
    </div>
  );
}
