'use client';

import { useState } from 'react';
import { ChevronDown, ChevronUp, Save } from 'lucide-react';
import type { SceneLayout, Storyboard, StoryboardScene } from '@/lib/schemas';
import { buildSceneTimings } from '@/lib/scene-renderer';
import { formatTimecode } from '@/lib/utils';

const LAYOUTS: SceneLayout[] = [
  'title-card',
  'key-points',
  'diagram-flow',
  'comparison',
  'code-focus',
  'quote-stat',
  'image-showcase',
  'closing-cta',
];

export function StoryboardBoard({
  storyboard,
  activeSceneIndex,
  onSelectScene,
  onSaveStoryboard,
}: {
  storyboard: Storyboard;
  activeSceneIndex: number;
  onSelectScene: (idx: number, startSec: number) => void;
  onSaveStoryboard: (next: Storyboard) => Promise<void>;
}) {
  const [expanded, setExpanded] = useState<number>(0);
  const [saving, setSaving] = useState(false);
  const timings = buildSceneTimings(storyboard);

  const updateScene = (idx: number, patch: Partial<StoryboardScene>) => {
    const nextScenes = storyboard.scenes.map((s, i) => (i === idx ? { ...s, ...patch } : s));
    const totalDurationSec = nextScenes.reduce((acc, s) => acc + s.durationSec, 0);
    return { ...storyboard, scenes: nextScenes, totalDurationSec: Math.min(90, Math.max(30, totalDurationSec)) };
  };

  const handleFieldSave = async (next: Storyboard) => {
    setSaving(true);
    try {
      await onSaveStoryboard(next);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-sm font-semibold text-[var(--fg)]">
            Editable Storyboard Beats
          </h3>
          <p className="text-xs text-[var(--fg-muted)]">
            Changes sync immediately to the live preview and next MP4 export.
          </p>
        </div>
        {saving && (
          <span className="inline-flex items-center gap-1.5 text-xs text-[var(--accent)]">
            <Save className="h-3.5 w-3.5" /> Saving...
          </span>
        )}
      </div>

      <div className="space-y-2">
        {timings.map((t, idx) => {
          const isOpen = expanded === idx;
          const isActive = activeSceneIndex === idx;
          return (
            <div
              key={t.scene.id}
              className={`rounded-xl border transition-colors ${
                isActive
                  ? 'border-[var(--accent)]/60 bg-[var(--surface)]'
                  : 'border-[var(--border)] bg-[var(--surface)]'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setExpanded(isOpen ? -1 : idx);
                  onSelectScene(idx, t.startSec);
                }}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="rounded bg-[var(--surface-muted)] px-2 py-0.5 font-mono-code text-[11px] font-medium text-[var(--accent)]">
                    {formatTimecode(t.startSec)}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-[var(--fg)]">
                      {t.scene.title}
                    </div>
                    <div className="truncate text-xs text-[var(--fg-muted)]">
                      {t.scene.layout} · {t.scene.durationSec}s · {t.scene.transition}
                    </div>
                  </div>
                </div>
                {isOpen ? (
                  <ChevronUp className="h-4 w-4 shrink-0 text-[var(--fg-muted)]" />
                ) : (
                  <ChevronDown className="h-4 w-4 shrink-0 text-[var(--fg-muted)]" />
                )}
              </button>

              {isOpen && (
                <div className="space-y-3 border-t border-[var(--border)] px-4 py-3.5">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="space-y-1 text-xs">
                      <span className="font-medium text-[var(--fg-muted)]">Headline</span>
                      <input
                        type="text"
                        defaultValue={t.scene.headline}
                        onBlur={(e) => {
                          if (e.target.value !== t.scene.headline) {
                            void handleFieldSave(updateScene(idx, { headline: e.target.value }));
                          }
                        }}
                        className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--fg)]"
                      />
                    </label>
                    <label className="space-y-1 text-xs">
                      <span className="font-medium text-[var(--fg-muted)]">Layout</span>
                      <select
                        value={t.scene.layout}
                        onChange={(e) =>
                          void handleFieldSave(
                            updateScene(idx, { layout: e.target.value as SceneLayout })
                          )
                        }
                        className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--fg)]"
                      >
                        {LAYOUTS.map((l) => (
                          <option key={l} value={l}>
                            {l}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <label className="block space-y-1 text-xs">
                    <span className="font-medium text-[var(--fg-muted)]">Subline</span>
                    <input
                      type="text"
                      defaultValue={t.scene.subline}
                      onBlur={(e) => {
                        if (e.target.value !== t.scene.subline) {
                          void handleFieldSave(updateScene(idx, { subline: e.target.value }));
                        }
                      }}
                      className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--fg)]"
                    />
                  </label>

                  <label className="block space-y-1 text-xs">
                    <span className="font-medium text-[var(--fg-muted)]">
                      Narration & Captions
                    </span>
                    <textarea
                      rows={2}
                      defaultValue={t.scene.narration}
                      onBlur={(e) => {
                        if (e.target.value !== t.scene.narration) {
                          void handleFieldSave(updateScene(idx, { narration: e.target.value }));
                        }
                      }}
                      className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--fg)]"
                    />
                  </label>

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--surface-muted)]/60 px-3 py-2 text-[11px] text-[var(--fg-muted)]">
                    <span>Snow cue: {t.scene.snowCueAction}</span>
                    <span className="font-mono-code">camera: {t.scene.cameraMove}</span>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
