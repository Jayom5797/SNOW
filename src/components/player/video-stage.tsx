'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Captions,
  Code2,
  Download,
  Film,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { ResourceItem, StudioJob } from '@/lib/schemas';
import {
  buildSceneTimings,
  renderStoryboardFrame,
  resolveAtmosphere,
  type AtmosphereMode,
  type FxIntensity,
  type PalettePreset,
  type SceneFxOptions,
} from '@/lib/scene-renderer';
import { ThinkingOrb } from '@/components/ui/thinking-orb';
import { formatTimecode } from '@/lib/utils';

export function VideoStage({
  job,
  activeTime,
  onTimeChange,
  onJobUpdated,
  hasApiKey,
}: {
  job: StudioJob;
  activeTime: number;
  onTimeChange: (sec: number) => void;
  onJobUpdated: (job: StudioJob) => void;
  hasApiKey: boolean;
}) {
  const { storyboard } = job;
  const portrait = storyboard.aspectRatio === '9:16';
  const canvasW = portrait ? 720 : 1280;
  const canvasH = portrait ? 1280 : 720;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const imagesRef = useRef<Map<string, HTMLImageElement>>(new Map());

  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [showSubtitles, setShowSubtitles] = useState(true);
  const [exportFps, setExportFps] = useState<24 | 30>(24);
  const [fx, setFx] = useState<SceneFxOptions>({
    atmosphere: 'auto',
    palettePreset: 'auto',
    intensity: 'cinematic',
    grain: true,
    vignette: true,
    compassOverlay: true,
    particles: true,
  });
  const resolvedAtmosphere = resolveAtmosphere(storyboard, fx.atmosphere);
  const [exporting, setExporting] = useState(false);
  const [exportPct, setExportPct] = useState(0);
  const [exportMsg, setExportMsg] = useState('');
  const [voicing, setVoicing] = useState(false);
  const [omniRunning, setOmniRunning] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const timings = buildSceneTimings(storyboard);
  const totalDuration = timings[timings.length - 1]?.endSec || storyboard.totalDurationSec;

  // Preload uploaded images once per job
  useEffect(() => {
    const map = new Map<string, HTMLImageElement>();
    for (const res of job.resources as ResourceItem[]) {
      if (res.kind === 'image' && res.publicUrl) {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.src = res.publicUrl;
        img.onload = () => {
          const canvas = canvasRef.current;
          const ctx = canvas?.getContext('2d');
          if (ctx) {
            renderStoryboardFrame({
              ctx,
              width: canvasW,
              height: canvasH,
              storyboard,
              currentTimeSec: activeTime,
              images: map,
              showSubtitles,
            });
          }
        };
        map.set(res.id, img);
      }
    }
    imagesRef.current = map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job.id, job.resources]);

  const drawAt = useCallback(
    (t: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      renderStoryboardFrame({
        ctx,
        width: canvasW,
        height: canvasH,
        storyboard,
        currentTimeSec: t,
        images: imagesRef.current,
        showSubtitles,
        fx,
      });
    },
    [canvasW, canvasH, storyboard, showSubtitles, fx]
  );

  // Redraw when time or storyboard edits change
  useEffect(() => {
    drawAt(activeTime);
  }, [activeTime, drawAt]);

  // Real-time preview playback loop
  useEffect(() => {
    if (!playing) {
      audioRef.current?.pause();
      return;
    }

    const audio = audioRef.current;
    if (audio && job.narrationAudioUrl && !muted) {
      audio.currentTime = Math.min(activeTime, audio.duration || activeTime);
      void audio.play().catch(() => undefined);
    }

    let rafId = 0;
    let lastNow = performance.now();
    let curT = activeTime;

    const tick = (now: number) => {
      const dt = (now - lastNow) / 1000;
      lastNow = now;
      curT += dt;
      if (curT >= totalDuration) {
        curT = totalDuration;
        onTimeChange(curT);
        drawAt(curT);
        setPlaying(false);
        return;
      }
      onTimeChange(curT);
      drawAt(curT);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, totalDuration, muted, job.narrationAudioUrl]);

  const handleTogglePlay = () => {
    if (playing) {
      setPlaying(false);
    } else {
      if (activeTime >= totalDuration - 0.2) onTimeChange(0);
      setPlaying(true);
    }
  };

  const handleGenerateVoice = async () => {
    setVoicing(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/jobs/${job.id}/voice`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ voice: job.ttsVoice || 'Kore' }),
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || 'Voiceover failed.');
      if (data.job) onJobUpdated(data.job as StudioJob);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Voiceover failed.');
    } finally {
      setVoicing(false);
    }
  };

  const handleExportMp4 = async () => {
    setPlaying(false);
    setExporting(true);
    setExportPct(0);
    setActionError(null);
    setExportMsg('Preparing deterministic frames...');

    try {
      const fps = exportFps;
      const totalFrames = Math.max(1, Math.round(totalDuration * fps));
      const offscreen = document.createElement('canvas');
      offscreen.width = canvasW;
      offscreen.height = canvasH;
      const octx = offscreen.getContext('2d');
      if (!octx) throw new Error('Canvas 2D context unavailable.');

      const batchSize = 24;
      let batch: Array<{ name: string; blob: Blob }> = [];
      let isFirstChunk = true;

      const flushBatch = async () => {
        if (!batch.length) return;
        const form = new FormData();
        if (isFirstChunk) {
          form.append('reset', 'true');
          isFirstChunk = false;
        }
        for (const item of batch) {
          form.append('frames', item.blob, item.name);
        }
        const res = await fetch(`/api/jobs/${job.id}/export`, {
          method: 'POST',
          body: form,
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.error || 'Frame upload failed.');
        }
        batch = [];
      };

      for (let f = 0; f < totalFrames; f++) {
        const t = f / fps;
        renderStoryboardFrame({
          ctx: octx,
          width: canvasW,
          height: canvasH,
          storyboard,
          currentTimeSec: t,
          images: imagesRef.current,
          showSubtitles,
          fx,
        });

        const blob = await new Promise<Blob>((resolve, reject) => {
          offscreen.toBlob(
            (b) => (b ? resolve(b) : reject(new Error('Frame encoding failed'))),
            'image/jpeg',
            0.88
          );
        });

        batch.push({
          name: `frame_${String(f).padStart(5, '0')}.jpg`,
          blob,
        });

        if (batch.length >= batchSize) {
          await flushBatch();
          const pct = Math.round(((f + 1) / totalFrames) * 84);
          setExportPct(pct);
          setExportMsg(`Rendering frames ${f + 1} / ${totalFrames}...`);
        }
      }
      await flushBatch();

      setExportPct(90);
      setExportMsg('Encoding H.264 MP4 with local FFmpeg 9.1...');
      const fin = await fetch(`/api/jobs/${job.id}/export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'finalize',
          fps,
          totalDurationSec: totalDuration,
        }),
      });
      const finData = await fin.json();
      if (!fin.ok) {
        // Serverless fallback (e.g., AWS Amplify without FFmpeg): record WebM directly in browser!
        setExportMsg('Recording WebM directly in browser (no server FFmpeg)...');
        const stream = offscreen.captureStream(fps);
        const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp9' });
        const chunks: BlobPart[] = [];
        recorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) chunks.push(ev.data);
        };
        const donePromise = new Promise<Blob>((resolve) => {
          recorder.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' }));
        });
        recorder.start();
        for (let f = 0; f < totalFrames; f++) {
          renderStoryboardFrame({
            ctx: octx,
            width: canvasW,
            height: canvasH,
            storyboard,
            currentTimeSec: f / fps,
            images: imagesRef.current,
            showSubtitles,
            fx,
          });
          setExportPct(Math.round(((f + 1) / totalFrames) * 100));
          await new Promise((r) => setTimeout(r, 1000 / fps));
        }
        recorder.stop();
        const webm = await donePromise;
        const url = URL.createObjectURL(webm);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${job.id}.webm`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        setExportPct(100);
        setExportMsg('Browser WebM downloaded.');
        return;
      }

      setExportPct(100);
      setExportMsg('MP4 ready.');
      if (finData.job) onJobUpdated(finData.job as StudioJob);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'MP4 export failed.');
    } finally {
      setExporting(false);
    }
  };

  const handleOmniRender = async () => {
    setOmniRunning(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/jobs/${job.id}/omni`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Omni render failed.');
      if (data.job) onJobUpdated(data.job as StudioJob);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Omni render failed.');
    } finally {
      setOmniRunning(false);
    }
  };

  return (
    <div className="feral-stage-bg rounded-2xl border border-[var(--border)] p-4 sm:p-5">
      {job.narrationAudioUrl && (
        <audio ref={audioRef} src={job.narrationAudioUrl} muted={muted} preload="auto" />
      )}

      {/* Stage header */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <ThinkingOrb
            state={
              exporting
                ? 'muxing'
                : voicing
                  ? 'voicing'
                  : omniRunning
                    ? 'rendering'
                    : playing
                      ? 'rendering'
                      : job.outputVideoUrl
                        ? 'done'
                        : 'idle'
            }
            size={28}
          />
          <div>
            <h2 className="font-display text-base font-semibold text-[var(--fg)]">
              {storyboard.projectTitle}
            </h2>
            <p className="text-xs text-[var(--fg-muted)]">
              {storyboard.selectedThemeTitle} · FX: {resolvedAtmosphere} ·{' '}
              {storyboard.selectedType} · {storyboard.aspectRatio}
            </p>
          </div>
        </div>

        <span className="rounded-full border border-[var(--ok)]/30 bg-[var(--ok-soft)] px-2.5 py-1 font-mono-code text-[11px] font-medium text-[var(--ok)]">
          {job.renderEngine === 'free-motion' ? 'FREE RENDERER ($0)' : 'OMNI PAID MODE'}
        </span>
      </div>

      {/* Canvas Viewport */}
      <div className="flex justify-center overflow-hidden rounded-xl border border-[var(--border)] bg-[#090d12]">
        <canvas
          ref={canvasRef}
          width={canvasW}
          height={canvasH}
          onClick={handleTogglePlay}
          className={
            portrait
              ? 'h-[520px] w-auto cursor-pointer object-contain'
              : 'aspect-video w-full cursor-pointer'
          }
        />
      </div>

      {/* Transport bar */}
      <div className="mt-3 space-y-2.5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleTogglePlay}
            aria-label={playing ? 'Pause preview' : 'Play preview'}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] transition-opacity hover:opacity-90"
          >
            {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => {
              setPlaying(false);
              onTimeChange(0);
              if (audioRef.current) audioRef.current.currentTime = 0;
            }}
            aria-label="Restart preview"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--fg)] hover:bg-[var(--surface-muted)]"
          >
            <RotateCcw className="h-4 w-4" />
          </button>

          <div className="flex-1">
            <input
              type="range"
              min={0}
              max={totalDuration}
              step={0.05}
              value={activeTime}
              aria-label="Timeline scrubber"
              onChange={(e) => {
                const v = Number(e.target.value);
                onTimeChange(v);
                if (audioRef.current && job.narrationAudioUrl) {
                  audioRef.current.currentTime = Math.min(v, audioRef.current.duration || v);
                }
              }}
              className="studio-slider"
            />
          </div>

          <span className="shrink-0 font-mono-code text-xs text-[var(--fg-muted)]">
            {formatTimecode(activeTime)} / {formatTimecode(totalDuration)}
          </span>

          <button
            type="button"
            onClick={() => setShowSubtitles((v) => !v)}
            aria-label="Toggle captions"
            title="Toggle captions"
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors ${
              showSubtitles
                ? 'border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--fg-muted)]'
            }`}
          >
            <Captions className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--fg)] hover:bg-[var(--surface-muted)]"
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
        </div>

        {/* Live Motion Graphics & FX Controls */}
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)]/80 p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono-code text-[11px] font-semibold uppercase tracking-wider text-[var(--accent)]">
              Motion Graphics & FX Tools
            </span>
            <span className="text-[11px] text-[var(--fg-muted)]">
              Live in preview & baked into MP4 export
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="flex items-center gap-1.5 text-[var(--fg-muted)]">
              <span>Scene FX:</span>
              <select
                value={fx.atmosphere ?? 'auto'}
                onChange={(e) =>
                  setFx((prev) => ({ ...prev, atmosphere: e.target.value as AtmosphereMode }))
                }
                className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs text-[var(--fg)]"
              >
                <option value="auto">Auto match</option>
                <option value="night-sea">Night Sea + Pirate Ship</option>
                <option value="midnight-studio">Midnight Studio Grid</option>
                <option value="particles">Ambient Particles</option>
                <option value="minimal">Minimal Editorial</option>
              </select>
            </label>

            <label className="flex items-center gap-1.5 text-[var(--fg-muted)]">
              <span>Color & Type:</span>
              <select
                value={fx.palettePreset ?? 'auto'}
                onChange={(e) =>
                  setFx((prev) => ({ ...prev, palettePreset: e.target.value as PalettePreset }))
                }
                className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs text-[var(--fg)]"
              >
                <option value="auto">Auto Contrast Lock</option>
                <option value="night-sea">Night Sea (Gold + Teal)</option>
                <option value="crimson-abyss">Crimson Abyss</option>
                <option value="emerald-radar">Emerald Radar</option>
                <option value="warm-parchment">Warm Parchment</option>
              </select>
            </label>

            <label className="flex items-center gap-1.5 text-[var(--fg-muted)]">
              <span>Intensity:</span>
              <select
                value={fx.intensity ?? 'cinematic'}
                onChange={(e) =>
                  setFx((prev) => ({ ...prev, intensity: e.target.value as FxIntensity }))
                }
                className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs text-[var(--fg)]"
              >
                <option value="subtle">Subtle</option>
                <option value="balanced">Balanced</option>
                <option value="cinematic">Cinematic</option>
              </select>
            </label>

            <label className="flex items-center gap-1.5 text-[var(--fg-muted)]">
              <span>FPS:</span>
              <select
                value={exportFps}
                onChange={(e) => setExportFps(Number(e.target.value) as 24 | 30)}
                className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 font-mono-code text-xs text-[var(--fg)]"
              >
                <option value={24}>24 fps</option>
                <option value={30}>30 fps</option>
              </select>
            </label>

            {(
              [
                ['compassOverlay', 'Compass Rose'],
                ['particles', 'Embers / Spray'],
                ['vignette', 'Vignette'],
                ['grain', 'Film Grain'],
              ] as const
            ).map(([key, label]) => {
              const active = fx[key] !== false;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFx((prev) => ({ ...prev, [key]: !active }))}
                  className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? 'border-[var(--accent)]/50 bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border)] bg-[var(--bg)] text-[var(--fg-muted)]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Action controls */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            disabled={exporting || omniRunning}
            onClick={() => void handleExportMp4()}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-55"
          >
            <Film className="h-4 w-4" />
            {exporting ? `Exporting ${exportPct}%` : 'Export MP4 (FFmpeg)'}
          </button>

          <button
            type="button"
            disabled={voicing || !hasApiKey}
            onClick={() => void handleGenerateVoice()}
            title={
              hasApiKey
                ? 'Generate free-tier narration WAV using Gemini 3.8 Flash TTS'
                : 'Add GEMINI_API_KEY in video-studio/.env.local to enable Gemini TTS'
            }
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-medium text-[var(--fg)] transition-colors hover:bg-[var(--surface-muted)] disabled:opacity-50"
          >
            <Volume2 className="h-4 w-4 text-[var(--accent)]" />
            {voicing
              ? 'Generating voice...'
              : job.narrationAudioUrl
                ? 'Regenerate TTS Voice'
                : 'Add Gemini TTS Voice (Free)'}
          </button>

          {job.renderEngine === 'paid-omni' && (
            <button
              type="button"
              disabled={omniRunning || exporting || !hasApiKey}
              onClick={() => void handleOmniRender()}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-[var(--warn)]/40 bg-[var(--warn-soft)] px-3.5 py-2 text-sm font-medium text-[var(--warn)] hover:opacity-90 disabled:opacity-50"
            >
              {omniRunning ? 'Generating Omni clips...' : 'Render via Omni 1.2 Flash (Paid)'}
            </button>
          )}

          <a
            href={`/snow-studio?job=${encodeURIComponent(job.id)}`}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-medium text-[var(--fg)] transition-colors hover:bg-[var(--surface-muted)]"
          >
            <Code2 className="h-4 w-4 text-[var(--accent)]" />
            Edit in Snow Studio
          </a>

          <a
            href={`/export/${encodeURIComponent(job.id)}`}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3.5 py-2 text-sm font-semibold text-[var(--accent)] transition-opacity hover:opacity-90"
          >
            Watch / Export Page
          </a>

          {job.outputVideoUrl && (
            <a
              href={`${job.outputVideoUrl}?download=1`}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-[var(--ok)]/40 bg-[var(--ok-soft)] px-3.5 py-2 text-sm font-semibold text-[var(--ok)] transition-opacity hover:opacity-90"
            >
              <Download className="h-4 w-4" />
              Download MP4
            </a>
          )}
        </div>

        {(exporting || exportMsg) && (
          <div className="space-y-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-medium text-[var(--fg)]">{exportMsg}</span>
              <span className="font-mono-code text-[var(--accent)]">{exportPct}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-muted)]">
              <div
                className="h-full rounded-full bg-[var(--accent)] transition-all duration-200"
                style={{ width: `${exportPct}%` }}
              />
            </div>
          </div>
        )}

        {actionError && (
          <p className="rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]">
            {actionError}
          </p>
        )}
      </div>
    </div>
  );
}
