'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Code2,
  Download,
  Film,
  Globe,
  Heart,
  Lock,
  Pause,
  Play,
  Share2,
  ThumbsUp,
} from 'lucide-react';
import { AppHeader } from '@/components/layout/app-header';
import { ThinkingOrb } from '@/components/ui/thinking-orb';
import { buildSceneTimings, renderStoryboardFrame } from '@/lib/scene-renderer';
import type { JobComment, StudioJob } from '@/lib/schemas';
import { formatTimecode } from '@/lib/utils';

interface UpNextItem {
  id: string;
  title: string;
  themeTitle: string;
  ownerName: string;
  durationSec: number;
  views: number;
  palette: { background: string; accentAlt: string };
}

/**
 * YouTube-style Watch & Export page.
 * Plays the exported MP4 when rendered, or streams the live Canvas composition + TTS audio.
 */
export default function ExportWatchPage() {
  const params = useParams<{ id: string }>();
  const jobId = params?.id;

  const [job, setJob] = useState<StudioJob | null>(null);
  const [upNext, setUpNext] = useState<UpNextItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [playing, setPlaying] = useState(false);
  const [activeTime, setActiveTime] = useState(0);
  const [copied, setCopied] = useState(false);
  const [comments, setComments] = useState<JobComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportPct, setExportPct] = useState(0);
  const [exportMsg, setExportMsg] = useState('');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (!jobId) return;
    setLoading(true);
    Promise.all([
      fetch(`/api/jobs/${encodeURIComponent(jobId)}`).then((r) => (r.ok ? r.json() : null)),
      fetch('/api/gallery').then((r) => r.json()),
    ])
      .then(([jobData, galleryData]) => {
        if (jobData?.job) {
          const loaded = jobData.job as StudioJob;
          setJob(loaded);
          setComments(loaded.comments || []);
          // Count view once per load
          void fetch(`/api/jobs/${encodeURIComponent(jobId)}/engage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'view' }),
          }).then(async (vr) => {
            if (vr.ok) {
              const vd = await vr.json();
              setJob((prev) => (prev ? { ...prev, views: vd.views } : prev));
            }
          });
        }
        setUpNext(
          ((galleryData.jobs || []) as UpNextItem[]).filter((item) => item.id !== jobId)
        );
      })
      .finally(() => setLoading(false));
  }, [jobId]);

  const timings = useMemo(
    () => (job ? buildSceneTimings(job.storyboard) : []),
    [job]
  );
  const totalDuration = timings[timings.length - 1]?.endSec || job?.storyboard.totalDurationSec || 45;
  const portrait = job?.storyboard.aspectRatio === '9:16';
  const canvasW = portrait ? 720 : 1280;
  const canvasH = portrait ? 1280 : 720;

  const drawFrame = useCallback(
    (t: number) => {
      const canvas = canvasRef.current;
      if (!canvas || !job) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      renderStoryboardFrame({
        ctx,
        width: canvasW,
        height: canvasH,
        storyboard: job.storyboard,
        currentTimeSec: t,
        showSubtitles: true,
      });
    },
    [job, canvasW, canvasH]
  );

  useEffect(() => {
    if (job && !job.outputVideoUrl) drawFrame(activeTime);
  }, [activeTime, drawFrame, job]);

  useEffect(() => {
    if (!playing || !job || job.outputVideoUrl) {
      audioRef.current?.pause();
      return;
    }
    const audio = audioRef.current;
    if (audio && job.narrationAudioUrl) {
      audio.currentTime = Math.min(activeTime, audio.duration || activeTime);
      void audio.play().catch(() => undefined);
    }
    let rafId = 0;
    let last = performance.now();
    let cur = activeTime;
    const tick = (now: number) => {
      cur += (now - last) / 1000;
      last = now;
      if (cur >= totalDuration) {
        setActiveTime(totalDuration);
        drawFrame(totalDuration);
        setPlaying(false);
        return;
      }
      setActiveTime(cur);
      drawFrame(cur);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, totalDuration, job]);

  const handleLike = async () => {
    if (!job) return;
    const res = await fetch(`/api/jobs/${job.id}/engage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'like' }),
    });
    if (res.ok) {
      const d = await res.json();
      setJob({ ...job, likes: d.likes });
    }
  };

  const handleToggleVisibility = async () => {
    if (!job) return;
    const next = job.isPublic === false;
    const res = await fetch(`/api/jobs/${job.id}/engage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'visibility', isPublic: next }),
    });
    if (res.ok) {
      setJob({ ...job, isPublic: next });
    }
  };

  const handleComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!job || !commentText.trim()) return;
    const res = await fetch(`/api/jobs/${job.id}/engage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'comment', text: commentText.trim() }),
    });
    if (res.ok) {
      const d = await res.json();
      setComments(d.comments || []);
      setCommentText('');
    }
  };

  const handleExportMp4 = async () => {
    if (!job) return;
    setPlaying(false);
    setExporting(true);
    setExportPct(0);
    setExportMsg('Rendering video frames...');
    try {
      const fps = 24;
      const total = Math.max(1, Math.round(totalDuration * fps));
      const off = document.createElement('canvas');
      off.width = canvasW;
      off.height = canvasH;
      const octx = off.getContext('2d');
      if (!octx) throw new Error('Canvas unavailable');

      let batch: Array<{ name: string; blob: Blob }> = [];
      let isFirst = true;
      const flush = async () => {
        if (!batch.length) return;
        const form = new FormData();
        if (isFirst) {
          form.append('reset', 'true');
          isFirst = false;
        }
        batch.forEach((b) => form.append('frames', b.blob, b.name));
        const res = await fetch(`/api/jobs/${job.id}/export`, { method: 'POST', body: form });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.error || 'Frame upload failed.');
        }
        batch = [];
      };

      for (let f = 0; f < total; f++) {
        renderStoryboardFrame({
          ctx: octx,
          width: canvasW,
          height: canvasH,
          storyboard: job.storyboard,
          currentTimeSec: f / fps,
          showSubtitles: true,
        });
        const blob = await new Promise<Blob>((resolve, reject) => {
          off.toBlob((b) => (b ? resolve(b) : reject(new Error('Encode error'))), 'image/jpeg', 0.88);
        });
        batch.push({ name: `frame_${String(f).padStart(5, '0')}.jpg`, blob });
        if (batch.length >= 24) {
          await flush();
          setExportPct(Math.round(((f + 1) / total) * 85));
          setExportMsg(`Rendering frame ${f + 1} / ${total}...`);
        }
      }
      await flush();
      setExportPct(92);
      setExportMsg('Encoding H.264 MP4 via FFmpeg 9.1...');
      const fin = await fetch(`/api/jobs/${job.id}/export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'finalize', fps, totalDurationSec: totalDuration }),
      });
      const data = await fin.json();
      if (!fin.ok) throw new Error(data.error || 'Export failed.');
      setJob(data.job as StudioJob);
      setExportPct(100);
      setExportMsg('MP4 ready!');
    } catch (err) {
      setExportMsg(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExporting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
        <AppHeader />
        <div className="flex h-[70vh] flex-col items-center justify-center gap-3">
          <ThinkingOrb state="analyzing" size={48} />
          <p className="text-sm text-[var(--fg-muted)]">Loading video player...</p>
        </div>
      </div>
    );
  }

  if (!job) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
        <AppHeader />
        <div className="mx-auto max-w-md px-4 py-24 text-center">
          <h1 className="font-display text-xl font-bold">Video not found</h1>
          <Link href="/gallery" className="mt-4 inline-flex text-sm text-[var(--accent)] underline">
            Back to Gallery
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
      <AppHeader />

      <main className="mx-auto grid max-w-[1440px] gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* Main YouTube-style Theater Column */}
        <section className="space-y-4">
          {job.exportReport && (
            <p className="font-mono-code text-xs text-[var(--fg-muted)]">
              <span className={job.exportReport.status === 'pass' ? 'text-[var(--ok)]' : 'text-[var(--danger)]'}>
                Export check: {job.exportReport.status.toUpperCase()}
              </span>{' '}
              · {job.exportReport.width}x{job.exportReport.height} · {job.exportReport.videoCodec}/{job.exportReport.audioCodec} ·{' '}
              {job.exportReport.fps} fps · {job.exportReport.durationSec.toFixed(1)}s ·{' '}
              {(job.exportReport.sizeBytes / 1048576).toFixed(1)} MB
              {job.exportReport.problems.length > 0 && ` · ${job.exportReport.problems.join(', ')}`}
            </p>
          )}
          <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-black">
            {job.outputVideoUrl ? (
              <video
                src={job.outputVideoUrl}
                controls
                playsInline
                className="aspect-video w-full bg-black"
              />
            ) : (
              <div>
                {job.narrationAudioUrl && (
                  <audio ref={audioRef} src={job.narrationAudioUrl} preload="auto" />
                )}
                <canvas
                  ref={canvasRef}
                  width={canvasW}
                  height={canvasH}
                  onClick={() => setPlaying((p) => !p)}
                  className={portrait ? 'mx-auto h-[520px] w-auto cursor-pointer' : 'aspect-video w-full cursor-pointer'}
                />
                <div className="flex items-center gap-3 border-t border-[#1D2736] bg-[#0B1018] px-4 py-2.5 text-white">
                  <button
                    type="button"
                    onClick={() => {
                      if (!playing && activeTime >= totalDuration - 0.2) setActiveTime(0);
                      setPlaying((p) => !p);
                    }}
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-fg)]"
                  >
                    {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={totalDuration}
                    step={0.05}
                    value={activeTime}
                    onChange={(e) => setActiveTime(Number(e.target.value))}
                    className="studio-slider flex-1"
                  />
                  <span className="font-mono-code text-xs text-[#A5B9CE]">
                    {formatTimecode(activeTime)} / {formatTimecode(totalDuration)}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Title & Action Bar (YouTube layout) */}
          <div className="space-y-3">
            <h1 className="font-display text-xl font-bold tracking-tight sm:text-2xl">
              {job.storyboard.projectTitle}
            </h1>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--accent-soft)] font-display text-base font-bold text-[var(--accent)]">
                  {(job.ownerName || 'S').charAt(0).toUpperCase()}
                </div>
                <div>
                  <div className="text-sm font-semibold">{job.ownerName || 'Snow Creator'}</div>
                  <div className="text-xs text-[var(--fg-muted)]">
                    {job.storyboard.selectedThemeTitle} · {job.views || 0} views
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleLike()}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold hover:bg-[var(--surface-muted)]"
                >
                  <ThumbsUp className="h-3.5 w-3.5 text-[var(--accent)]" /> {job.likes || 0}
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(window.location.href);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1600);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-xs font-medium hover:bg-[var(--surface-muted)]"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-[var(--ok)]" /> : <Share2 className="h-3.5 w-3.5" />}
                  {copied ? 'Link copied' : 'Share'}
                </button>

                <button
                  type="button"
                  onClick={() => void handleToggleVisibility()}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-medium ${
                    job.isPublic !== false
                      ? 'border-[var(--ok)]/40 bg-[var(--ok-soft)] text-[var(--ok)]'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--fg-muted)]'
                  }`}
                >
                  {job.isPublic !== false ? <Globe className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                  {job.isPublic !== false ? 'Public' : 'Private'}
                </button>

                <Link
                  href={`/snow-studio?job=${encodeURIComponent(job.id)}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold hover:bg-[var(--surface-muted)]"
                >
                  <Code2 className="h-3.5 w-3.5 text-[var(--accent)]" /> Edit in Snow Studio
                </Link>

                {job.outputVideoUrl ? (
                  <a
                    href={`${job.outputVideoUrl}?download=1`}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-fg)]"
                  >
                    <Download className="h-3.5 w-3.5" /> Download MP4
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => void handleExportMp4()}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-fg)] disabled:opacity-50"
                  >
                    <Film className="h-3.5 w-3.5" />
                    {exporting ? `Exporting ${exportPct}%` : 'Export MP4'}
                  </button>
                )}
              </div>
            </div>

            {exporting && (
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-xs">
                <div className="mb-1 flex justify-between">
                  <span>{exportMsg}</span>
                  <span className="font-mono-code text-[var(--accent)]">{exportPct}%</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-[var(--surface-muted)]">
                  <div className="h-full bg-[var(--accent)]" style={{ width: `${exportPct}%` }} />
                </div>
              </div>
            )}
          </div>

          {/* Description & Chapters Card */}
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm">
            <div className="mb-2 flex flex-wrap items-center gap-2 font-mono-code text-xs text-[var(--fg-muted)]">
              <span>{job.views || 0} views</span>
              <span>·</span>
              <span>{formatTimecode(totalDuration)}</span>
              <span>·</span>
              <span>{job.storyboard.selectedType}</span>
              <span>·</span>
              <span className="text-[var(--accent)]">{job.storyboard.selectedThemeId}</span>
            </div>
            <p className="text-sm text-[var(--fg)]">{job.prompt}</p>

            <div className="mt-4 border-t border-[var(--border)] pt-3">
              <div className="mb-2 font-mono-code text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-muted)]">
                Chapters
              </div>
              <div className="flex flex-wrap gap-2">
                {timings.map((t) => (
                  <button
                    key={t.scene.id}
                    type="button"
                    onClick={() => {
                      if (!job.outputVideoUrl) setActiveTime(t.startSec);
                    }}
                    className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-xs hover:border-[var(--accent)]"
                  >
                    <span className="font-mono-code text-[var(--accent)]">
                      {formatTimecode(t.startSec)}
                    </span>{' '}
                    {t.scene.title}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Comments Section */}
          <div className="space-y-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <h2 className="font-display text-base font-semibold">
              {comments.length} Comments
            </h2>

            <form onSubmit={handleComment} className="flex gap-2">
              <input
                type="text"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="Add a comment..."
                className="flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
              />
              <button
                type="submit"
                disabled={!commentText.trim()}
                className="rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-fg)] disabled:opacity-50"
              >
                Post
              </button>
            </form>

            {comments.length === 0 ? (
              <p className="text-xs text-[var(--fg-muted)]">
                No comments yet. Share feedback on this video!
              </p>
            ) : (
              <div className="space-y-3">
                {comments.map((c) => (
                  <div key={c.id} className="flex gap-3 text-sm">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--surface-muted)] text-xs font-bold">
                      {c.authorName.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <div className="text-xs font-semibold">{c.authorName}</div>
                      <p className="text-xs text-[var(--fg-muted)]">{c.text}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Right Sidebar: Up Next from Public Gallery */}
        <aside className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold">Up next in Gallery</h2>
            <Link href="/gallery" className="text-xs text-[var(--accent)] hover:underline">
              View all
            </Link>
          </div>

          {upNext.length === 0 ? (
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-xs text-[var(--fg-muted)]">
              More public videos will appear here as creators publish them.
            </div>
          ) : (
            <div className="space-y-2.5">
              {upNext.map((item) => (
                <Link
                  key={item.id}
                  href={`/export/${encodeURIComponent(item.id)}`}
                  className="flex gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2 transition-colors hover:border-[var(--accent)]/60"
                >
                  <div
                    className="relative flex h-20 w-32 shrink-0 items-end justify-end rounded-lg p-1.5"
                    style={{
                      background: `radial-gradient(circle at 80% 25%, ${item.palette.accentAlt}50, transparent 58%), linear-gradient(135deg, ${item.palette.background}, #08121E)`,
                    }}
                  >
                    <span className="rounded bg-black/80 px-1.5 py-0.5 font-mono-code text-[10px] text-white">
                      {formatTimecode(item.durationSec)}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1 py-0.5">
                    <div className="line-clamp-2 text-xs font-semibold">{item.title}</div>
                    <div className="mt-1 text-[11px] text-[var(--fg-muted)]">
                      {item.ownerName}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 font-mono-code text-[10px] text-[var(--fg-muted)]">
                      <span>{item.views} views</span>
                      <span>·</span>
                      <span className="inline-flex items-center gap-0.5">
                        <Heart className="h-2.5 w-2.5" /> {item.themeTitle}
                      </span>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </aside>
      </main>
    </div>
  );
}
