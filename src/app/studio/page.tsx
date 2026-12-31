'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Clapperboard,
  FolderOpen,
  Layers,
  SlidersHorizontal,
} from 'lucide-react';
import { WorkspaceBar } from '@/components/layout/workspace-bar';
import { requestSceneDesign } from '@/lib/design-client';
import { AuthGate } from '@/components/layout/auth-gate';
import { VideoStage } from '@/components/player/video-stage';
import { PipelineDiagram } from '@/components/studio/pipeline-diagram';
import { StoryboardBoard } from '@/components/studio/storyboard-board';
import { ThemeDrawer } from '@/components/studio/theme-drawer';
import { DurationSlider } from '@/components/ui/duration-slider';
import { ResourceDropzone } from '@/components/ui/resource-dropzone';
import { ThinkingOrb } from '@/components/ui/thinking-orb';
import { estimateGenerationCost } from '@/lib/cost';
import type {
  AspectRatio,
  RenderEngine,
  Resolution,
  ResourceItem,
  Storyboard,
  StudioJob,
  VideoType,
} from '@/lib/schemas';
import { buildSceneTimings } from '@/lib/scene-renderer';

const VIDEO_TYPES: Array<{ id: VideoType; label: string }> = [
  { id: 'auto', label: 'Auto (Gemini decides)' },
  { id: 'explainer', label: 'Explainer' },
  { id: 'product-launch', label: 'Product Launch' },
  { id: 'architecture-walkthrough', label: 'Architecture / Technical' },
  { id: 'data-story', label: 'Data Story' },
  { id: 'news-brief', label: 'News / Update Brief' },
  { id: 'visual-narrative', label: 'Visual Narrative' },
];

const VOICES = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Aoede'];

export default function StudioPage() {
  const [hasApiKey, setHasApiKey] = useState(false);
  const [ffmpegReady, setFfmpegReady] = useState(false);
  const [catalogCounts, setCatalogCounts] = useState({ styleCount: 266, productionCount: 295 });

  const [prompt, setPrompt] = useState('');
  const [pastedContext, setPastedContext] = useState('');
  const [resources, setResources] = useState<ResourceItem[]>([]);
  const [videoType, setVideoType] = useState<VideoType>('auto');
  const [themeId, setThemeId] = useState('auto');
  const [themeLabel, setThemeLabel] = useState('Auto (Gemini picks)');
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [durationSec, setDurationSec] = useState(45);
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('16:9');
  const [renderEngine, setRenderEngine] = useState<RenderEngine>('free-motion');
  const [resolution, setResolution] = useState<Resolution>('720p');
  const [includeNarration, setIncludeNarration] = useState(true);
  const [ttsVoice, setTtsVoice] = useState('Kore');

  const [planning, setPlanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [job, setJob] = useState<StudioJob | null>(null);
  const [activeTime, setActiveTime] = useState(0);

  useEffect(() => {
    fetch('/api/status')
      .then((r) => r.json())
      .then((data) => {
        setHasApiKey(Boolean(data.hasApiKey));
        setFfmpegReady(Boolean(data.ffmpegReady));
        if (data.catalog) {
          setCatalogCounts({
            styleCount: data.catalog.styleCount,
            productionCount: data.catalog.productionCount,
          });
        }
      })
      .catch(() => undefined);

    const sp = new URLSearchParams(window.location.search);
    const loadJobId = sp.get('job');
    if (loadJobId) {
      fetch(`/api/jobs/${encodeURIComponent(loadJobId)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.job) {
            setJob(data.job as StudioJob);
            setActiveTime(0);
          }
        })
        .catch(() => undefined);
    }
  }, []);

  const cost = useMemo(
    () => estimateGenerationCost(durationSec, renderEngine, resolution),
    [durationSec, renderEngine, resolution]
  );

  const activeSceneIndex = useMemo(() => {
    if (!job) return 0;
    const timings = buildSceneTimings(job.storyboard);
    const found = timings.findIndex((t) => activeTime >= t.startSec && activeTime < t.endSec);
    return found >= 0 ? found : Math.max(0, timings.length - 1);
  }, [job, activeTime]);

  const handlePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (prompt.trim().length < 3) {
      setError('Please describe the video you want to generate.');
      return;
    }

    setPlanning(true);
    setError(null);
    setNotice(null);

    try {
      const res = await fetch('/api/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: prompt.trim(),
          pastedContext: pastedContext.trim() || undefined,
          resources,
          videoType,
          themeId,
          durationSec,
          aspectRatio,
          renderEngine,
          resolution,
          includeNarration,
          ttsVoice,
        }),
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || 'Failed to generate storyboard.');
      let created = data.job as StudioJob;
      setJob(created);
      setActiveTime(0);
      if (data.notice) setNotice(data.notice);

      // Have the AI draw each scene. A scene that fails keeps the standard layout.
      let failed = 0;
      for (const [i, scene] of created.storyboard.scenes.entries()) {
        setNotice(`Designing scene ${i + 1} of ${created.storyboard.scenes.length}...`);
        try {
          const components = await requestSceneDesign(created.id, created.storyboard, scene.id);
          const studio = created.storyboard.studio ?? {};
          created = {
            ...created,
            storyboard: { ...created.storyboard, studio: { ...studio, art: { ...studio.art, [scene.id]: { components } } } },
          };
          setJob(created);
        } catch {
          failed += 1;
        }
      }
      setNotice(failed ? `${failed} scene(s) could not be designed and use the standard layout. Retry them in Snow Studio.` : data.notice || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Planning failed.');
    } finally {
      setPlanning(false);
    }
  };

  const handleSaveStoryboard = async (next: Storyboard) => {
    if (!job) return;
    const res = await fetch(`/api/jobs/${job.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ storyboard: next }),
    });
    const data = await res.json();
    if (res.ok && data.job) {
      setJob(data.job as StudioJob);
    }
  };

  return (
    <AuthGate
      title="Sign in to Create Videos"
      description="Create Studio and AI generation are available after login. Try the public Sample Editor or browse the Gallery anytime."
    >
      <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
      <WorkspaceBar title="Create Studio" />

      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 sm:py-8">
        {/* Intro bar */}
        <section className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border)] pb-5">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
              Direct a 30s to 90s video from your prompt and resources
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm text-[var(--fg-muted)]">
              Uses Google AI Studio free tier (<span className="font-mono-code">gemini-3.8-flash</span>{' '}
              and <span className="font-mono-code">gemini-3.8-flash-tts</span>),{' '}
              {catalogCounts.styleCount} Snow visual styles, {catalogCounts.productionCount}{' '}
              production skills, and local FFmpeg MP4 export.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono-code text-xs">
            <span className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[var(--fg-muted)]">
              FFmpeg: {ffmpegReady ? 'Ready' : 'Not detected'}
            </span>
            <span className="rounded-md border border-[var(--ok)]/30 bg-[var(--ok-soft)] px-2.5 py-1 text-[var(--ok)]">
              Default: Free Tier ($0)
            </span>
          </div>
        </section>

        <div className="grid gap-6 lg:grid-cols-[420px_minmax(0,1fr)]">
          {/* Left Composer */}
          <form
            onSubmit={handlePlan}
            className="h-fit space-y-5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5"
          >
            <div className="space-y-2">
              <label htmlFor="video-prompt" className="text-sm font-medium text-[var(--fg)]">
                Video prompt
              </label>
              <textarea
                id="video-prompt"
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Example: Explain how our REST API routes requests through authentication, caching, and Postgres using a clear diagram walkthrough."
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-[var(--fg)] placeholder:text-[var(--fg-muted)]"
              />
            </div>

            <div className="space-y-2">
              <label htmlFor="pasted-context" className="text-sm font-medium text-[var(--fg)]">
                Optional notes or pasted data
              </label>
              <textarea
                id="pasted-context"
                rows={2}
                value={pastedContext}
                onChange={(e) => setPastedContext(e.target.value)}
                placeholder="Paste specs, bullet points, metrics, or code snippets..."
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2 text-xs text-[var(--fg)] placeholder:text-[var(--fg-muted)]"
              />
            </div>

            <ResourceDropzone
              resources={resources}
              onUploaded={(items) => setResources((prev) => [...prev, ...items])}
              onRemove={(id) => setResources((prev) => prev.filter((r) => r.id !== id))}
              disabled={planning}
            />

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1.5 text-sm">
                <span className="font-medium text-[var(--fg)]">Video type</span>
                <select
                  value={videoType}
                  onChange={(e) => setVideoType(e.target.value as VideoType)}
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-sm text-[var(--fg)]"
                >
                  {VIDEO_TYPES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>

              <div className="space-y-1.5 text-sm">
                <span className="font-medium text-[var(--fg)]">Visual theme</span>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(true)}
                  className="flex min-h-[42px] w-full items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-left text-sm text-[var(--fg)] hover:border-[var(--accent)]"
                >
                  <span className="truncate">{themeLabel}</span>
                  <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                </button>
              </div>
            </div>

            <DurationSlider value={durationSec} onChange={setDurationSec} disabled={planning} />

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <span className="text-sm font-medium text-[var(--fg)]">Aspect ratio</span>
                <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-1">
                  {(['16:9', '9:16'] as AspectRatio[]).map((ratio) => (
                    <button
                      key={ratio}
                      type="button"
                      onClick={() => setAspectRatio(ratio)}
                      className={`rounded-md py-1.5 font-mono-code text-xs font-medium transition-colors ${
                        aspectRatio === ratio
                          ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                          : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
                      }`}
                    >
                      {ratio}
                    </button>
                  ))}
                </div>
              </div>

              <label className="space-y-1.5 text-sm">
                <span className="font-medium text-[var(--fg)]">TTS Voice</span>
                <select
                  value={ttsVoice}
                  onChange={(e) => setTtsVoice(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--fg)]"
                >
                  {VOICES.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {/* Engine selection */}
            <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/45 p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[var(--fg)]">Render engine</span>
                <span className="font-mono-code font-semibold text-[var(--accent)]">
                  {cost.tierLabel}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setRenderEngine('free-motion')}
                  className={`rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
                    renderEngine === 'free-motion'
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--fg)]'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--fg-muted)]'
                  }`}
                >
                  <div className="font-semibold">Free Studio</div>
                  <div className="opacity-80">Snow Motion + FFmpeg</div>
                </button>
                <button
                  type="button"
                  onClick={() => setRenderEngine('paid-omni')}
                  className={`rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
                    renderEngine === 'paid-omni'
                      ? 'border-[var(--warn)] bg-[var(--warn-soft)] text-[var(--fg)]'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--fg-muted)]'
                  }`}
                >
                  <div className="font-semibold">Omni 1.2 Flash</div>
                  <div className="opacity-80">Paid tier video model</div>
                </button>
              </div>

              {renderEngine === 'paid-omni' && (
                <div className="flex items-center justify-between pt-1 text-xs">
                  <select
                    value={resolution}
                    onChange={(e) => setResolution(e.target.value as Resolution)}
                    className="rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs"
                  >
                    <option value="360p">360p Draft ($0.023/s)</option>
                    <option value="720p">720p Standard ($0.07/s)</option>
                    <option value="1080p">1080p HD ($0.104/s)</option>
                  </select>
                  <span className="font-mono-code font-medium text-[var(--warn)]">
                    Est. ${cost.totalUsd.toFixed(2)}
                  </span>
                </div>
              )}

              <label className="flex items-center gap-2 pt-1 text-xs text-[var(--fg-muted)]">
                <input
                  type="checkbox"
                  checked={includeNarration}
                  onChange={(e) => setIncludeNarration(e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                Include narration captions (and Gemini TTS audio when exported)
              </label>
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-lg bg-[var(--danger-soft)] px-3 py-2.5 text-xs text-[var(--danger)]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={planning}
              className="flex min-h-[46px] w-full items-center justify-center gap-2.5 rounded-xl bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-60"
            >
              {planning ? (
                <>
                  <ThinkingOrb state="planning" size={20} />
                  <span>Directing storyboard...</span>
                </>
              ) : (
                <>
                  <Clapperboard className="h-4 w-4" />
                  <span>Generate Storyboard & Preview</span>
                </>
              )}
            </button>
          </form>

          {/* Right Stage */}
          <section className="space-y-5">
            {notice && (
              <div className="rounded-xl border border-[var(--warn)]/35 bg-[var(--warn-soft)] px-4 py-3 text-xs text-[var(--warn)]">
                {notice}
              </div>
            )}

            {planning ? (
              <div className="feral-stage-bg flex min-h-[460px] flex-col items-center justify-center gap-4 rounded-2xl border border-[var(--border)] p-8 text-center">
                <ThinkingOrb state="analyzing" size={64} />
                <div className="space-y-1">
                  <h2 className="font-display text-lg font-semibold text-[var(--fg)]">
                    Analyzing prompt and matching Snow skills
                  </h2>
                  <p className="max-w-md text-sm text-[var(--fg-muted)]">
                    Building a {durationSec}-second storyboard with timed beats, editorial SVG
                    diagrams, camera cues, and narration scripts.
                  </p>
                </div>
              </div>
            ) : !job ? (
              <div className="feral-stage-bg flex min-h-[460px] flex-col items-center justify-center gap-5 rounded-2xl border border-[var(--border)] p-8 text-center">
                <ThinkingOrb state="idle" size={56} />
                <div className="max-w-lg space-y-2">
                  <h2 className="font-display text-xl font-semibold text-[var(--fg)]">
                    Ready to direct your first video
                  </h2>
                  <p className="text-sm text-[var(--fg-muted)]">
                    Describe what you want to explain or showcase on the left, attach optional
                    docs, code, or images, and choose a duration between 30 and 90 seconds.
                  </p>
                </div>
                <div className="grid w-full max-w-xl gap-3 text-left sm:grid-cols-3">
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)]/80 p-3">
                    <Layers className="mb-2 h-4 w-4 text-[var(--accent)]" />
                    <div className="text-xs font-semibold text-[var(--fg)]">Auto Style Match</div>
                    <div className="mt-0.5 text-[11px] text-[var(--fg-muted)]">
                      Matches 1 of {catalogCounts.styleCount} Snow visual themes automatically.
                    </div>
                  </div>
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)]/80 p-3">
                    <FolderOpen className="mb-2 h-4 w-4 text-[var(--accent)]" />
                    <div className="text-xs font-semibold text-[var(--fg)]">Resource-Aware</div>
                    <div className="mt-0.5 text-[11px] text-[var(--fg-muted)]">
                      Pulls real code snippets, diagrams, and images into your scenes.
                    </div>
                  </div>
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)]/80 p-3">
                    <Clapperboard className="mb-2 h-4 w-4 text-[var(--accent)]" />
                    <div className="mt-0.5 text-xs font-semibold text-[var(--fg)]">Free MP4 Export</div>
                    <div className="mt-0.5 text-[11px] text-[var(--fg-muted)]">
                      Renders deterministic frames and encodes H.264 locally via FFmpeg.
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <>
                <VideoStage
                  job={job}
                  activeTime={activeTime}
                  onTimeChange={setActiveTime}
                  onJobUpdated={(updated) => setJob(updated)}
                  hasApiKey={hasApiKey}
                />

                {/* Selection rationale */}
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5">
                    <div className="font-mono-code text-[10px] uppercase tracking-wider text-[var(--accent)]">
                      Selected theme · {job.storyboard.selectedThemeId}
                    </div>
                    <div className="mt-1 font-display text-sm font-semibold text-[var(--fg)]">
                      {job.storyboard.selectedThemeTitle} ({job.storyboard.selectedLook})
                    </div>
                    <p className="mt-1 text-xs text-[var(--fg-muted)]">
                      {job.storyboard.selectedThemeReason}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5">
                    <div className="font-mono-code text-[10px] uppercase tracking-wider text-[var(--accent)]">
                      Format & production skills
                    </div>
                    <div className="mt-1 font-display text-sm font-semibold text-[var(--fg)]">
                      {job.storyboard.selectedType}
                    </div>
                    <p className="mt-1 text-xs text-[var(--fg-muted)]">
                      {job.storyboard.selectedTypeReason}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {job.storyboard.selectedProductionSkillIds.map((sid) => (
                        <span
                          key={sid}
                          className="rounded bg-[var(--surface-muted)] px-2 py-0.5 font-mono-code text-[10px] text-[var(--fg-muted)]"
                        >
                          {sid}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                <PipelineDiagram
                  storyboard={job.storyboard}
                  activeSceneIndex={activeSceneIndex}
                  onSelectScene={(_idx, startSec) => setActiveTime(startSec)}
                />

                <StoryboardBoard
                  storyboard={job.storyboard}
                  activeSceneIndex={activeSceneIndex}
                  onSelectScene={(_idx, startSec) => setActiveTime(startSec)}
                  onSaveStoryboard={handleSaveStoryboard}
                />
              </>
            )}
          </section>
        </div>
      </main>

      <ThemeDrawer
        open={drawerOpen}
        selectedId={themeId}
        onClose={() => setDrawerOpen(false)}
        onSelect={(id, label) => {
          setThemeId(id);
          setThemeLabel(label);
        }}
      />
      </div>
    </AuthGate>
  );
}
