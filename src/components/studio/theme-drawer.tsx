'use client';

import { useEffect, useState } from 'react';
import { Check, Search, X } from 'lucide-react';
import type { SnowStyleEntry } from '@/lib/snow-catalog';
import { extractHexColors } from '@/lib/utils';

export function ThemeDrawer({
  open,
  selectedId,
  onClose,
  onSelect,
}: {
  open: boolean;
  selectedId: string;
  onClose: () => void;
  onSelect: (id: string, label: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [collection, setCollection] = useState('');
  const [styles, setStyles] = useState<SnowStyleEntry[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    const params = new URLSearchParams({ q: query, collection, limit: '60' });
    fetch(`/api/skills?${params.toString()}`)
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled) setStyles(data.styles || []);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, query, collection]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Choose Snow visual style"
    >
      <div className="flex h-full w-full max-w-xl flex-col border-l border-[var(--border)] bg-[var(--bg)]">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-[var(--fg)]">
              Snow Visual Themes (266)
            </h2>
            <p className="text-xs text-[var(--fg-muted)]">
              Pick a specific direction or let Gemini choose automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close theme browser"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border)] text-[var(--fg)] hover:bg-[var(--surface-muted)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 border-b border-[var(--border)] px-5 py-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--fg-muted)]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search styles, techniques, or examples..."
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] py-2 pr-3 pl-9 text-sm text-[var(--fg)] placeholder:text-[var(--fg-muted)]"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {['', 'explainer', 'lemo', 'snow', 'mg'].map((col) => (
              <button
                key={col || 'all'}
                type="button"
                onClick={() => setCollection(col)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors ${
                  collection === col
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'bg-[var(--surface-muted)] text-[var(--fg-muted)] hover:text-[var(--fg)]'
                }`}
              >
                {col || 'All'}
              </button>
            ))}

            <button
              type="button"
              onClick={() => {
                onSelect('auto', 'Auto (Gemini picks)');
                onClose();
              }}
              className="ml-auto rounded-md border border-[var(--accent)]/40 px-2.5 py-1 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)]"
            >
              Reset to Auto
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-3">
          {loading ? (
            <p className="py-8 text-center text-sm text-[var(--fg-muted)]">
              Loading Snow styles...
            </p>
          ) : styles.length === 0 ? (
            <p className="py-8 text-center text-sm text-[var(--fg-muted)]">
              No matching Snow styles found.
            </p>
          ) : (
            <div className="space-y-2">
              {styles.map((style) => {
                const hexes = extractHexColors(style.colors);
                const selected = style.id === selectedId;
                return (
                  <button
                    key={style.id}
                    type="button"
                    onClick={() => {
                      onSelect(style.id, style.title);
                      onClose();
                    }}
                    className={`flex w-full items-start justify-between gap-3 rounded-xl border p-3 text-left transition-colors ${
                      selected
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                        : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)]/50'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-display text-sm font-semibold text-[var(--fg)]">
                          {style.title}
                        </span>
                        <span className="rounded bg-[var(--surface-muted)] px-1.5 py-0.5 font-mono-code text-[10px] text-[var(--fg-muted)]">
                          {style.collection} · {style.look}
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs text-[var(--fg-muted)]">
                        {style.direction}
                      </p>
                      {hexes.length > 0 && (
                        <div className="mt-2 flex items-center gap-1.5">
                          {hexes.slice(0, 4).map((hex) => (
                            <span
                              key={hex}
                              title={hex}
                              className="h-3.5 w-3.5 rounded-full border border-white/20"
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                          <span className="font-mono-code text-[10px] text-[var(--fg-muted)]">
                            {style.technique}
                          </span>
                        </div>
                      )}
                    </div>
                    {selected && <Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
