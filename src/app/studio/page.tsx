'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Loader2, Sparkles, X } from 'lucide-react';
import { AuthGate } from '@/components/layout/auth-gate';
import { WorkspaceBar } from '@/components/layout/workspace-bar';
import { ColorField } from '@/components/snow-studio/color-field';
import type { Suggestion } from '@/lib/brief';
import { designVideo } from '@/lib/design-client';
import { generationLabel } from '@/lib/generation-label';
import type { ResourceItem, StudioJob, StudioPalette } from '@/lib/schemas';

type Step = 'brief' | 'review' | 'generate';

const field = 'w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm';
const primary = 'inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-fg)] disabled:opacity-50';
const secondary = 'rounded-lg border border-[var(--border)] px-4 py-2 text-sm';

async function api<T>(path: string, body: unknown, method = 'POST'): Promise<T> {
  const res = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: 'The request was cut off. Try again.' }));
  if (!res.ok || data.error) throw new Error(data.error || 'Request failed.');
  return data as T;
}

async function upload(files: File[]): Promise<ResourceItem[]> {
  const form = new FormData();
  files.forEach((f) => form.append('files', f));
  const res = await fetch('/api/upload', { method: 'POST', body: form });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Upload failed.');
  return data.resources;
}

/** Takes still frames from a reference video in the browser, so the video itself is never uploaded. */
async function videoFrames(file: File, count = 6): Promise<File[]> {
  const video = document.createElement('video');
  video.muted = true;
  video.src = URL.createObjectURL(file);
  const once = (event: string) =>
    new Promise<void>((resolve, reject) => {
      video.addEventListener(event, () => resolve(), { once: true });
      video.addEventListener('error', () => reject(new Error(`Could not read ${file.name}.`)), { once: true });
    });
  try {
    await once('loadeddata');
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = Math.round((640 * video.videoHeight) / Math.max(1, video.videoWidth));
    const frames: File[] = [];
    for (let i = 0; i < count; i++) {
      const seeked = once('seeked');
      video.currentTime = ((i + 0.5) / count) * video.duration;
      await seeked;
      canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), 'image/jpeg', 0.8));
      frames.push(new File([blob], `video-frame-${i + 1}.jpg`, { type: 'image/jpeg' }));
    }
    return frames;
  } finally {
    URL.revokeObjectURL(video.src);
  }
}

/** An attached file with a thumbnail for images and video. */
function FileChip({ file, onRemove }: { file: File; onRemove: () => void }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!/^(image|video)\//.test(file.type)) return;
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return (
    <li className="w-32 overflow-hidden rounded-lg border border-[var(--border)]">
      {url && file.type.startsWith('image/') && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={file.name} className="h-20 w-full object-cover" />
      )}
      {url && file.type.startsWith('video/') && <video src={url} muted className="h-20 w-full object-cover" />}
      <div className="flex items-center justify-between gap-1 px-2 py-1">
        <span className="truncate" title={file.name}>{file.name}</span>
        <button type="button" aria-label={`Remove ${file.name}`} onClick={onRemove}>
          <X className="h-3 w-3" />
        </button>
      </div>
    </li>
  );
}

export default function CreatePage() {
  const router = useRouter();
  const [step, setStep] = useState<Step>('brief');
  const [prompt, setPrompt] = useState('');
  const [links, setLinks] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [durationSec, setDurationSec] = useState(45);
  const [aspectRatio, setAspectRatio] = useState<'16:9' | '9:16'>('16:9');
  const [voiceover, setVoiceover] = useState(true);
  const [resources, setResources] = useState<ResourceItem[]>([]);
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [log, setLog] = useState<string[]>([]);
  const [jobId, setJobId] = useState('');

  // Old links to an existing video open it in the editor.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('job');
    if (id) router.replace(`/snow-studio?job=${encodeURIComponent(id)}`);
  }, [router]);

  const direction = suggestion?.direction;
  const edit = (patch: Partial<Suggestion['direction']>) =>
    setSuggestion((s) => (s ? { ...s, direction: { ...s.direction, ...patch } } : s));

  const analyze = async () => {
    setError('');
    try {
      setBusy('Reading your references...');
      const images: File[] = [];
      const others: File[] = [];
      for (const file of files) {
        if (file.type.startsWith('video/')) images.push(...(await videoFrames(file)));
        else others.push(file);
      }
      // Small batches stay under the platform's request size limit.
      const all = [...others, ...images];
      const uploaded: ResourceItem[] = [];
      for (let i = 0; i < all.length; i += 3) uploaded.push(...(await upload(all.slice(i, i + 3))));
      setResources(uploaded);
      setBusy('Analyzing and suggesting a direction...');
      const result = await api<Suggestion>('/api/analyze', {
        prompt: prompt.trim(),
        resources: uploaded,
        links: links.split(/\s+/).filter(Boolean),
        durationSec,
        aspectRatio,
      });
      setSuggestion(result);
      setStep('review');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Analysis failed.');
    } finally {
      setBusy('');
    }
  };

  const generate = async () => {
    if (!suggestion) return;
    setError('');
    setLog([]);
    setStep('generate');
    const say = (line: string) => setLog((prev) => [...prev, line]);
    try {
      setBusy('Writing the storyboard...');
      const planned = await api<{ job: StudioJob; notice?: string; generator?: Parameters<typeof generationLabel>[0] }>('/api/plan', {
        prompt: prompt.trim(),
        pastedContext: suggestion.context || undefined,
        resources,
        videoType: suggestion.direction.videoType,
        themeId: suggestion.direction.themeId,
        durationSec,
        aspectRatio,
        includeNarration: voiceover,
        ttsVoice: 'Charon',
        direction: suggestion.direction,
      });
      let job = planned.job;
      setJobId(job.id);
      say(`Storyboard: ${planned.generator ? generationLabel(planned.generator) : 'template'}`);
      if (planned.notice) say(planned.notice);

      const scenes = job.storyboard.scenes;
      setBusy(`Designing ${scenes.length} scenes...`);
      const { art, missing } = await designVideo(job.id, job.storyboard, scenes.map((s) => s.id), undefined, say);
      if (missing) say('You can redesign those scenes in the editor.');
      const saved = await api<{ job: StudioJob }>(
        `/api/jobs/${job.id}`,
        { storyboard: { ...job.storyboard, studio: { ...job.storyboard.studio, art } } },
        'PATCH'
      );
      job = saved.job;
      if (voiceover) {
        setBusy('Recording the voiceover...');
        try {
          const voiced = await api<{ keyNumber?: number }>(`/api/jobs/${job.id}/voice`, {});
          say(`Voiceover: done${voiced.keyNumber ? ` · key No ${voiced.keyNumber}` : ''}`);
        } catch (err) {
          say(`Voiceover: ${err instanceof Error ? err.message : 'failed'}`);
        }
      }
      router.push(`/snow-studio?job=${encodeURIComponent(job.id)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Generation failed.');
    } finally {
      setBusy('');
    }
  };

  return (
    <AuthGate title="Sign in to Create Videos" description="Creating videos needs an account. You can still try the Sample Editor or browse the Gallery.">
      <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
        <WorkspaceBar title="Create" />
        <main className="mx-auto max-w-3xl space-y-4 px-4 py-6">
          <ol className="flex gap-2 text-xs font-semibold" aria-label="Steps">
            {(['brief', 'review', 'generate'] as const).map((s, i) => (
              <li key={s} aria-current={step === s ? 'step' : undefined} className={`flex-1 rounded-lg border px-3 py-2 ${step === s ? 'border-[var(--accent)] text-[var(--accent)]' : 'border-[var(--border)] text-[var(--fg-muted)]'}`}>
                {i + 1}. {s === 'brief' ? 'Your brief' : s === 'review' ? 'Review direction' : 'Generate'}
              </li>
            ))}
          </ol>
          {error && <p role="alert" className="rounded-lg border border-[var(--danger)] px-3 py-2 text-sm text-[var(--danger)]">{error}</p>}

          {step === 'brief' && (
            <section className="space-y-3">
              <label className="block text-sm font-semibold">
                What should the video be about?
                <textarea className={`${field} mt-1 h-32 font-normal`} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Example: a 45 second launch video for my app, playful and bright" />
              </label>
              <label className="block text-sm font-semibold">
                GitHub links (optional)
                <input className={`${field} mt-1 font-normal`} value={links} onChange={(e) => setLinks(e.target.value)} placeholder="https://github.com/owner/repo" />
              </label>
              <div>
                <span className="block text-sm font-semibold">Reference images, video or files (optional)</span>
                <label className={`${secondary} mt-1 inline-block cursor-pointer`}>
                  Add files
                  <input
                    type="file"
                    multiple
                    accept="image/*,video/*,.pdf,.md,.txt,.json,.ts,.js,.py"
                    className="sr-only"
                    onChange={(e) => {
                      setFiles((prev) => [...prev, ...Array.from(e.target.files ?? [])].slice(0, 6));
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              {files.length > 0 && (
                <ul aria-label="Attached files" className="flex flex-wrap gap-2 text-xs">
                  {files.map((f, i) => (
                    <FileChip key={`${f.name}-${f.size}-${i}`} file={f} onRemove={() => setFiles(files.filter((_, n) => n !== i))} />
                  ))}
                </ul>
              )}
              <p className="text-xs text-[var(--fg-muted)]">Images guide the colors and style; they are not placed in the video. A reference video is sampled into still frames in your browser. Its sound is not analyzed.</p>
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <label>
                  Length{' '}
                  <select className={secondary} value={durationSec} onChange={(e) => setDurationSec(Number(e.target.value))}>
                    {[30, 45, 60, 90].map((n) => (
                      <option key={n} value={n}>{n}s</option>
                    ))}
                  </select>
                </label>
                <label>
                  Shape{' '}
                  <select className={secondary} value={aspectRatio} onChange={(e) => setAspectRatio(e.target.value as '16:9' | '9:16')}>
                    <option value="16:9">16:9</option>
                    <option value="9:16">9:16</option>
                  </select>
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={voiceover} onChange={(e) => setVoiceover(e.target.checked)} /> AI voiceover
                </label>
              </div>
              <button type="button" className={primary} disabled={Boolean(busy) || prompt.trim().length < 3} onClick={() => void analyze()}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                {busy || 'Analyze and suggest'}
              </button>
            </section>
          )}

          {step === 'review' && suggestion && direction && (
            <section className="space-y-4">
              <p className="text-xs text-[var(--fg-muted)]">
                Suggested by {suggestion.analyzedBy}. {direction.reason} Change anything before generating.
              </p>
              {suggestion.notes.map((n) => (
                <p key={n} className="text-xs text-[var(--fg-muted)]">{n}</p>
              ))}
              <label className="block text-sm font-semibold">
                Title
                <input className={`${field} mt-1 font-normal`} value={direction.title} onChange={(e) => edit({ title: e.target.value })} />
              </label>
              <label className="block text-sm font-semibold">
                Theme
                <select className={`${field} mt-1 font-normal`} value={direction.themeId} onChange={(e) => edit({ themeId: e.target.value })}>
                  {suggestion.themes.map((t) => (
                    <option key={t.id} value={t.id}>{t.title}</option>
                  ))}
                </select>
                <span className="mt-1 block text-xs font-normal text-[var(--fg-muted)]">{suggestion.themes.find((t) => t.id === direction.themeId)?.description}</span>
              </label>
              <fieldset>
                <legend className="text-sm font-semibold">Skill guides (up to 4)</legend>
                <div className="mt-1 grid gap-1 sm:grid-cols-2">
                  {suggestion.skills.map((s) => {
                    const on = direction.productionIds.includes(s.id);
                    return (
                      <label key={s.id} className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={on}
                          disabled={!on && direction.productionIds.length >= 4}
                          onChange={() => edit({ productionIds: on ? direction.productionIds.filter((x) => x !== s.id) : [...direction.productionIds, s.id] })}
                        />
                        {s.title}
                      </label>
                    );
                  })}
                </div>
              </fieldset>
              <fieldset className="rounded-lg border border-[var(--border)] bg-[#0D131D] p-3">
                <legend className="px-1 text-sm font-semibold">Colors</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {(Object.keys(direction.palette) as Array<keyof StudioPalette>).map((key) => (
                    <ColorField key={key} label={key} value={direction.palette[key]} fallback={direction.palette[key]} onChange={(v) => v && edit({ palette: { ...direction.palette, [key]: v } })} />
                  ))}
                </div>
              </fieldset>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-sm font-semibold">
                  Tone
                  <input className={`${field} mt-1 font-normal`} value={direction.tone} onChange={(e) => edit({ tone: e.target.value })} />
                </label>
                <label className="block text-sm font-semibold">
                  Audience
                  <input className={`${field} mt-1 font-normal`} value={direction.audience} onChange={(e) => edit({ audience: e.target.value })} />
                </label>
              </div>
              <fieldset className="space-y-2">
                <legend className="text-sm font-semibold">Scene outline</legend>
                {direction.outline.map((o, i) => (
                  <div key={i} className="grid gap-2 sm:grid-cols-[200px_1fr]">
                    <input aria-label={`Scene ${i + 1} title`} className={field} value={o.title} onChange={(e) => edit({ outline: direction.outline.map((x, n) => (n === i ? { ...x, title: e.target.value } : x)) })} />
                    <input aria-label={`Scene ${i + 1} visual idea`} className={field} value={o.idea} placeholder="What should be shown" onChange={(e) => edit({ outline: direction.outline.map((x, n) => (n === i ? { ...x, idea: e.target.value } : x)) })} />
                  </div>
                ))}
              </fieldset>
              <div className="flex gap-2">
                <button type="button" className={secondary} onClick={() => setStep('brief')}>Back</button>
                <button type="button" className={primary} onClick={() => void generate()}>
                  <Sparkles className="h-4 w-4" /> Confirm and generate
                </button>
              </div>
            </section>
          )}

          {step === 'generate' && (
            <section className="space-y-3">
              {busy && (
                <p className="flex items-center gap-2 text-sm font-semibold">
                  <Loader2 className="h-4 w-4 animate-spin" /> {busy}
                </p>
              )}
              <ul aria-label="Generation log" className="space-y-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 font-mono-code text-xs text-[var(--fg-muted)]">
                {log.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
              {!busy && (
                <div className="flex gap-2">
                  <button type="button" className={secondary} onClick={() => setStep('review')}>Back to direction</button>
                  {jobId && (
                    <button type="button" className={primary} onClick={() => router.push(`/snow-studio?job=${encodeURIComponent(jobId)}`)}>Open in editor</button>
                  )}
                </div>
              )}
              <p className="text-xs text-[var(--fg-muted)]">Keep this page open. The editor opens when everything is ready.</p>
            </section>
          )}
        </main>
      </div>
    </AuthGate>
  );
}
