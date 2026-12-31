'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { BookOpen, ExternalLink, Film, Play, Search, X } from 'lucide-react';
import { AppHeader } from '@/components/layout/app-header';
import type { SnowProductionEntry, SnowStyleEntry } from '@/lib/snow-catalog';
import { extractHexColors } from '@/lib/utils';

interface PromptMotionRef {
  slug: string;
  title: string;
  handle: string;
  model: string;
  contentTags: string[];
  poster: string;
  preview: string;
  video: string;
  sourceUrl: string;
  prompts?: string[];
  install?: string | null;
  note?: string | null;
  translation?: string | null;
  originalPost?: string | null;
}

export default function LibraryPage() {
  const [tab, setTab] = useState<'styles' | 'production' | 'refs'>('styles');
  const [q, setQ] = useState('');
  const [refTag, setRefTag] = useState('');
  const [styles, setStyles] = useState<SnowStyleEntry[]>([]);
  const [production, setProduction] = useState<SnowProductionEntry[]>([]);
  const [refs, setRefs] = useState<PromptMotionRef[]>([]);
  const [refTags, setRefTags] = useState<string[]>([]);
  const [refTotal, setRefTotal] = useState(245);
  const [hoveredSlug, setHoveredSlug] = useState<string | null>(null);
  const [counts, setCounts] = useState({ styleCount: 266, productionCount: 295 });
  const [loading, setLoading] = useState(true);

  const [openRef, setOpenRef] = useState<PromptMotionRef | null>(null);
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const copyPrompt = async (item: PromptMotionRef) => {
    await navigator.clipboard.writeText(item.prompts?.length ? item.prompts.join('\n\n') : item.install || '');
    setCopiedSlug(item.slug);
    setTimeout(() => setCopiedSlug(null), 1500);
  };

  // The video references exist only where the feature is switched on.
  const [refsEnabled, setRefsEnabled] = useState(false);
  useEffect(() => {
    fetch('/api/prompt-motion?limit=12')
      .then((r) => r.json())
      .then((d) => {
        setRefsEnabled(d.enabled !== false);
        if (typeof d.total === 'number') setRefTotal(d.total);
      })
      .catch(() => undefined);
  }, []);

  const [guideTitle, setGuideTitle] = useState('');
  const [guideMd, setGuideMd] = useState<string | null>(null);
  const [guideLoading, setGuideLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    if (tab === 'refs') {
      const params = new URLSearchParams({ q, tag: refTag, limit: '60' });
      fetch(`/api/prompt-motion?${params.toString()}`)
        .then((r) => r.json())
        .then((data) => {
          if (cancelled) return;
          setRefs(data.items || []);
          setRefTags(data.tags || []);
          if (typeof data.total === 'number') setRefTotal(data.total);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    } else {
      const params = new URLSearchParams({ q, limit: '90' });
      fetch(`/api/skills?${params.toString()}`)
        .then((r) => r.json())
        .then((data) => {
          if (cancelled) return;
          setStyles(data.styles || []);
          setProduction(data.production || []);
          if (data.stats) setCounts(data.stats);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [q, tab, refTag]);

  const openGuide = async (type: 'style' | 'production', id: string, title: string) => {
    setGuideTitle(title);
    setGuideLoading(true);
    setGuideMd('');
    try {
      const res = await fetch(`/api/skills?type=${type}&guide=${encodeURIComponent(id)}`);
      const data = await res.json();
      setGuideMd(data.markdown || 'SKILL.md guide is available locally in the Snow workspace.');
    } catch {
      setGuideMd('Failed to load SKILL.md guide.');
    } finally {
      setGuideLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
      <AppHeader />

      {openRef && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" role="dialog" aria-label={openRef.title}>
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col gap-3 overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold">{openRef.title}</h2>
                <p className="text-xs text-[var(--fg-muted)]">
                  by @{openRef.handle} · {openRef.model} ·{' '}
                  <a href={openRef.originalPost || openRef.sourceUrl} target="_blank" rel="noreferrer" className="underline">
                    original post
                  </a>
                </p>
              </div>
              <button type="button" onClick={() => setOpenRef(null)} aria-label="Close">
                <X className="h-5 w-5" />
              </button>
            </div>
            {openRef.video && <video src={openRef.video} poster={openRef.poster} controls playsInline className="w-full rounded-lg bg-black" />}
            {(openRef.prompts?.length ? openRef.prompts : [openRef.install || '']).map((text, i) => (
              <pre key={i} className="whitespace-pre-wrap rounded-lg bg-[var(--surface-muted)] p-3 text-xs">{text}</pre>
            ))}
            {openRef.translation && <pre className="whitespace-pre-wrap rounded-lg bg-[var(--surface-muted)] p-3 text-xs">{openRef.translation}</pre>}
            {openRef.note && <p className="text-xs text-[var(--fg-muted)]">{openRef.note}</p>}
            <button type="button" onClick={() => void copyPrompt(openRef)} className="self-start rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-fg)]">
              {copiedSlug === openRef.slug ? 'Copied' : 'Copy prompt'}
            </button>
          </div>
        </div>
      )}

      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 sm:py-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border)] pb-5">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
              Snow Skills & Reference Library
            </h1>
            <p className="mt-1 text-sm text-[var(--fg-muted)]">
              {counts.styleCount} visual styles and {counts.productionCount} production skills
              {refsEnabled ? `, plus ${refTotal} attributed Prompt Motion video references` : ''}.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1">
            <button
              type="button"
              onClick={() => setTab('styles')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                tab === 'styles'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
              }`}
            >
              Visual Styles ({counts.styleCount})
            </button>
            <button
              type="button"
              onClick={() => setTab('production')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                tab === 'production'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
              }`}
            >
              Production ({counts.productionCount})
            </button>
            {refsEnabled && (
              <button
                type="button"
                onClick={() => setTab('refs')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  tab === 'refs' ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
                }`}
              >
                <Film className="h-3.5 w-3.5" /> Video Refs ({refTotal})
              </button>
            )}
          </div>
        </div>

        <div className="mb-5 flex flex-wrap items-center gap-3">
          <div className="relative w-full max-w-md">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--fg-muted)]" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={
                tab === 'refs'
                  ? 'Search video references, creators, or motion styles...'
                  : 'Search by title, technique, category, or brief...'
              }
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] py-2.5 pr-3 pl-9 text-sm text-[var(--fg)] placeholder:text-[var(--fg-muted)]"
            />
          </div>

          {tab === 'refs' && refTags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setRefTag('')}
                className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                  refTag === ''
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--fg-muted)]'
                }`}
              >
                All
              </button>
              {refTags.slice(0, 8).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setRefTag(t)}
                  className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                    refTag === t
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                      : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--fg-muted)] hover:text-[var(--fg)]'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          )}
        </div>

        {tab === 'refs' && (
          <p className="mb-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-xs text-[var(--fg-muted)]">
            Videos and prompts from{' '}
            <a
              href="https://prompt-motion.com"
              target="_blank"
              rel="noreferrer"
              className="font-medium text-[var(--accent)] underline"
            >
              prompt-motion.com
            </a>
            . Each belongs to the creator credited on its card. Hover a card to play.
          </p>
        )}

        {loading ? (
          <p className="py-12 text-center text-sm text-[var(--fg-muted)]">Loading library...</p>
        ) : tab === 'refs' ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {refs.map((item) => {
              const isHovered = hoveredSlug === item.slug;
              return (
                <article
                  key={item.slug}
                  onMouseEnter={() => setHoveredSlug(item.slug)}
                  onMouseLeave={() => setHoveredSlug(null)}
                  className="flex flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] transition-colors hover:border-[var(--accent)]/60"
                >
                  <div className="relative aspect-video w-full overflow-hidden bg-black">
                    {isHovered && item.preview ? (
                      <video
                        src={item.preview}
                        poster={item.poster}
                        autoPlay
                        loop
                        muted
                        playsInline
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <>
                        {item.poster && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={item.poster}
                            alt={item.title}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        )}
                        <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-black/65 text-white">
                            <Play className="h-4 w-4 fill-current" />
                          </span>
                        </div>
                      </>
                    )}
                  </div>

                  <div className="flex flex-1 flex-col justify-between p-4">
                    <div>
                      <h2 className="line-clamp-1 font-display text-sm font-semibold text-[var(--fg)]">
                        {item.title}
                      </h2>
                      <div className="mt-1 text-xs text-[var(--fg-muted)]">
                        @{item.handle} · {item.model}
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1">
                        {item.contentTags.slice(0, 3).map((t) => (
                          <span
                            key={t}
                            className="rounded bg-[var(--surface-muted)] px-1.5 py-0.5 font-mono-code text-[10px] text-[var(--fg-muted)]"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    </div>

                    {(item.prompts?.length || item.install) && (
                      <div className="mt-3 space-y-2">
                        <p className="line-clamp-3 rounded bg-[var(--surface-muted)] px-2 py-1.5 font-mono-code text-[11px] text-[var(--fg-muted)]">
                          {item.prompts?.[0] || item.install}
                        </p>
                        <div className="flex gap-3 text-xs font-medium text-[var(--accent)]">
                          <button type="button" onClick={() => setOpenRef(item)} className="hover:underline">
                            {item.prompts?.length ? 'Full prompt' : 'Install command'}
                          </button>
                          <button type="button" onClick={() => void copyPrompt(item)} className="hover:underline">
                            {copiedSlug === item.slug ? 'Copied' : 'Copy'}
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="mt-4 flex items-center justify-between gap-2 border-t border-[var(--border)] pt-3 text-xs">
                      <a
                        href={item.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-[var(--accent)] hover:underline"
                      >
                        <ExternalLink className="h-3.5 w-3.5" /> Source
                      </a>
                      <Link
                        href={`/studio`}
                        className="text-[var(--fg-muted)] hover:text-[var(--fg)]"
                      >
                        Remix in Studio
                      </Link>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : tab === 'styles' ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {styles.map((s) => {
              const hexes = extractHexColors(s.colors);
              return (
                <article
                  key={s.id}
                  className="flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded bg-[var(--surface-muted)] px-2 py-0.5 font-mono-code text-[10px] text-[var(--fg-muted)]">
                        {s.collection} · {s.look}
                      </span>
                      <span className="font-mono-code text-[10px] text-[var(--accent)]">
                        {s.technique}
                      </span>
                    </div>
                    <h2 className="mt-2 font-display text-base font-semibold text-[var(--fg)]">
                      {s.title}
                    </h2>
                    <p className="mt-1 text-xs text-[var(--fg-muted)]">{s.direction}</p>
                  </div>

                  <div className="mt-4 flex items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
                    <div className="flex items-center gap-1.5">
                      {hexes.slice(0, 3).map((hex) => (
                        <span
                          key={hex}
                          title={hex}
                          className="h-3.5 w-3.5 rounded-full border border-white/20"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => void openGuide('style', s.id, s.title)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent)] hover:underline"
                    >
                      <BookOpen className="h-3.5 w-3.5" /> Read SKILL.md
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {production.map((p) => (
              <article
                key={p.id}
                className="flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded bg-[var(--surface-muted)] px-2 py-0.5 font-mono-code text-[10px] text-[var(--fg-muted)]">
                      {p.category}
                    </span>
                    <span className="font-mono-code text-[10px] text-[var(--accent)]">
                      {p.kind}
                    </span>
                  </div>
                  <h2 className="mt-2 font-display text-base font-semibold text-[var(--fg)]">
                    {p.title}
                  </h2>
                  <p className="mt-1 text-xs text-[var(--fg-muted)]">{p.brief}</p>
                </div>

                <div className="mt-4 flex items-center justify-end border-t border-[var(--border)] pt-3">
                  <button
                    type="button"
                    onClick={() => void openGuide('production', p.id, p.title)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent)] hover:underline"
                  >
                    <BookOpen className="h-3.5 w-3.5" /> Read SKILL.md
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </main>

      {guideMd !== null && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex h-full w-full max-w-2xl flex-col border-l border-[var(--border)] bg-[var(--bg)]">
            <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
              <h2 className="font-display text-lg font-semibold text-[var(--fg)]">{guideTitle}</h2>
              <button
                type="button"
                onClick={() => setGuideMd(null)}
                aria-label="Close guide"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border)] text-[var(--fg)] hover:bg-[var(--surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5">
              {guideLoading ? (
                <p className="text-sm text-[var(--fg-muted)]">Loading guide...</p>
              ) : (
                <pre className="whitespace-pre-wrap font-mono-code text-xs leading-relaxed text-[var(--fg)]">
                  {guideMd}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
