'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Storyboard } from '@/lib/schemas';
import { buildSceneTimings, renderStoryboardFrame } from '@/lib/scene-renderer';
import { parseWav, peaks } from '@/lib/studio/audio';
import { repairScene, runQa } from '@/lib/studio/qa';
import { RECIPES, shotTransform } from '@/lib/studio/shot-recipes';
import {
  BLEND_MODES,
  EASINGS,
  FX_DEFAULTS,
  NEUTRAL_KEYFRAME,
  resolveFx,
  resolveSfx,
  resolveStylePack,
  STYLE_PACKS,
  type FxSettings,
  type RecipeId,
  type StudioSettings,
} from '@/lib/studio/settings';
import { ColorField } from './color-field';

const selectClass = 'w-full rounded border border-[#243245] bg-[#0F1722] px-2 py-1 text-xs text-white';
const buttonClass = 'rounded-md border border-[#243245] bg-[#121A26] px-2.5 py-1.5 text-xs text-[#C7D6E6] hover:bg-[#1B2637]';

const SLIDERS: Array<{ group: string; key: keyof FxSettings; label: string; min: number; max: number; step: number }> = [
  { group: 'Glow', key: 'glow', label: 'Intensity', min: 0, max: 1, step: 0.05 },
  { group: 'Glow', key: 'glowRadius', label: 'Radius', min: 2, max: 40, step: 1 },
  { group: 'Glow', key: 'glowThreshold', label: 'Threshold', min: 0, max: 1, step: 0.05 },
  { group: 'Color grade', key: 'exposure', label: 'Exposure', min: 0.5, max: 1.5, step: 0.02 },
  { group: 'Color grade', key: 'contrast', label: 'Contrast', min: 0.5, max: 1.6, step: 0.02 },
  { group: 'Color grade', key: 'saturation', label: 'Saturation', min: 0, max: 2, step: 0.05 },
  { group: 'Color grade', key: 'temperature', label: 'Temperature', min: -1, max: 1, step: 0.05 },
  { group: 'Color grade', key: 'tint', label: 'Tint', min: -1, max: 1, step: 0.05 },
  { group: 'Color grade', key: 'hue', label: 'Hue rotate', min: -180, max: 180, step: 5 },
  { group: 'RGB split', key: 'rgbSplit', label: 'Amount (px)', min: 0, max: 12, step: 0.5 },
  { group: 'RGB split', key: 'rgbAngle', label: 'Angle', min: 0, max: 360, step: 5 },
  { group: 'Light sweep', key: 'sweep', label: 'Strength', min: 0, max: 1, step: 0.05 },
  { group: 'Light sweep', key: 'sweepPosition', label: 'Position', min: 0, max: 1, step: 0.05 },
  { group: 'Camera', key: 'shake', label: 'Shake (px)', min: 0, max: 30, step: 1 },
  { group: 'Camera', key: 'shakeSpeed', label: 'Shake speed', min: 1, max: 30, step: 1 },
  { group: 'Camera', key: 'motionBlur', label: 'Motion trail', min: 0, max: 1, step: 0.05 },
  { group: 'Film', key: 'grain', label: 'Grain', min: 0, max: 1, step: 0.05 },
  { group: 'Film', key: 'grainSize', label: 'Grain size', min: 1, max: 4, step: 0.5 },
  { group: 'Film', key: 'vignette', label: 'Vignette', min: 0, max: 1, step: 0.05 },
  { group: 'Film', key: 'vignetteSoftness', label: 'Softness', min: 0, max: 1, step: 0.05 },
];

type Change = (update: (s: Storyboard) => Storyboard) => void;
const patchStudio = (storyboard: Storyboard, patch: Partial<StudioSettings>): Storyboard => ({
  ...storyboard,
  studio: { ...storyboard.studio, ...patch },
});

/** A tiny looping box that shows what a shot recipe does. */
function RecipePreview({ recipe, hover }: { recipe: RecipeId; hover: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!hover || !el) return;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = shotTransform(recipe, ((now - start) / 1000) % 2, 2, 'ease-out');
      el.style.transform = `translate(${t.x / 12}px, ${t.y / 12}px) rotate(${t.rotate}rad) scale(${t.scale})`;
      el.style.filter = t.blur ? `blur(${t.blur / 4}px)` : 'none';
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      el.style.transform = '';
      el.style.filter = '';
    };
  }, [hover, recipe]);
  return (
    <div
      className="h-8 w-14 shrink-0 overflow-hidden rounded bg-[#0A1018]"
    >
      <div ref={ref} className="flex h-full items-center justify-center">
        <div className="h-3.5 w-7 rounded-sm bg-gradient-to-r from-[#29B6FF] to-[#FF7A1A]" />
      </div>
    </div>
  );
}

export function FxPanel({ storyboard, sceneId, onChange }: { storyboard: Storyboard; sceneId: string; onChange: Change }) {
  const [allScenes, setAllScenes] = useState(true);
  const [hovered, setHovered] = useState<RecipeId | null>(null);
  const fx = resolveFx(storyboard, sceneId);
  const sfx = resolveSfx(storyboard);
  const recipe = storyboard.studio?.recipes?.[sceneId];
  const captions = (storyboard.studio?.layers?.captions || {}) as Record<string, string | undefined>;

  const setFx = (patch: FxSettings) =>
    onChange((s) => {
      if (!allScenes) {
        const sceneFx = { ...s.studio?.sceneFx, [sceneId]: { ...s.studio?.sceneFx?.[sceneId], ...patch } };
        return patchStudio(s, { sceneFx });
      }
      // An "all scenes" change wins over earlier per-scene values for the same setting.
      const sceneFx = Object.fromEntries(
        Object.entries(s.studio?.sceneFx || {}).map(([id, value]) => [
          id,
          Object.fromEntries(Object.entries(value).filter(([key]) => !(key in patch))),
        ])
      );
      return patchStudio(s, { fx: { ...s.studio?.fx, ...patch }, sceneFx });
    });

  const setRecipe = (id: RecipeId | null, everywhere: boolean) =>
    onChange((s) => {
      const recipes = { ...s.studio?.recipes };
      for (const scene of everywhere ? s.scenes : s.scenes.filter((x) => x.id === sceneId)) {
        if (id) recipes[scene.id] = id;
        else delete recipes[scene.id];
      }
      return patchStudio(s, { recipes });
    });

  const groups = [...new Set(SLIDERS.map((x) => x.group))];

  return (
    <div className="space-y-4 text-xs">
      <label className="block space-y-1">
        <span className="text-[#8EA3BA]">Visual style pack</span>
        <select
          className={selectClass}
          value={storyboard.studio?.stylePack ?? 'auto'}
          onChange={(e) => onChange((s) => patchStudio(s, { stylePack: e.target.value as StudioSettings['stylePack'] }))}
        >
          {STYLE_PACKS.map((id) => (
            <option key={id} value={id}>
              {id === 'auto' ? `auto (now: ${resolveStylePack({ ...storyboard, studio: {} })})` : id}
            </option>
          ))}
        </select>
      </label>

      <div className="space-y-1.5">
        <div className="text-[#8EA3BA]">Shot recipe for this scene</div>
        {RECIPES.map((r) => (
          <button
            key={r.id}
            type="button"
            onMouseEnter={() => setHovered(r.id)}
            onMouseLeave={() => setHovered(null)}
            onClick={() => setRecipe(recipe === r.id ? null : r.id, false)}
            className={`flex w-full items-center gap-2 rounded-lg border p-1.5 text-left ${
              recipe === r.id ? 'border-[#3AB7C0] bg-[#122230]' : 'border-[#1D2736]'
            }`}
          >
            <RecipePreview recipe={r.id} hover={hovered === r.id} />
            <span>
              <span className="block font-medium text-white">{r.label}</span>
              <span className="block text-[10px] text-[#8EA3BA]">{r.note}</span>
            </span>
          </button>
        ))}
        <button type="button" disabled={!recipe} onClick={() => setRecipe(recipe ?? null, true)} className={`${buttonClass} w-full disabled:opacity-40`}>
          Apply recipe to all scenes
        </button>
      </div>

      <div className="space-y-2 border-t border-[#1D2736] pt-3">
        <label className="flex items-center gap-2 text-[#9FB3C8]">
          <input type="checkbox" checked={allScenes} onChange={(e) => setAllScenes(e.target.checked)} />
          Apply effect changes to all scenes
        </label>
        {groups.map((group) => (
          <details key={group} className="rounded-lg border border-[#1D2736] p-2">
            <summary className="cursor-pointer font-medium text-white">{group}</summary>
            <div className="mt-2 space-y-1.5">
              {SLIDERS.filter((x) => x.group === group).map((x) => (
                <label key={x.key} className="flex items-center gap-2 text-[11px] text-[#9FB3C8]">
                  <span className="w-20 shrink-0">{x.label}</span>
                  <input
                    type="range"
                    min={x.min}
                    max={x.max}
                    step={x.step}
                    value={fx[x.key] as number}
                    onChange={(e) => setFx({ [x.key]: Number(e.target.value) })}
                    className="min-w-0 flex-1"
                  />
                  <span className="w-9 text-right font-mono-code">{fx[x.key] as number}</span>
                </label>
              ))}
              {group === 'Light sweep' && (
                <ColorField label="Sweep color" value={fx.sweepColor} fallback={FX_DEFAULTS.sweepColor} onChange={(v) => setFx({ sweepColor: v ?? FX_DEFAULTS.sweepColor })} />
              )}
              {group === 'Film' && (
                <ColorField label="Vignette color" value={fx.vignetteColor} fallback="#000000" onChange={(v) => setFx({ vignetteColor: v ?? '#000000' })} />
              )}
            </div>
          </details>
        ))}

        {(
          [
            ['letterbox', 'Letterbox', ['off', '2.35', '16:9']],
            ['easing', 'Easing curve', EASINGS],
            ['blend', 'Overlay blend mode', BLEND_MODES],
          ] as const
        ).map(([key, label, options]) => (
          <label key={key} className="flex items-center gap-2 text-[11px] text-[#9FB3C8]">
            <span className="w-28 shrink-0">{label}</span>
            <select className={selectClass} value={fx[key]} onChange={(e) => setFx({ [key]: e.target.value } as FxSettings)}>
              {options.map((o) => (
                <option key={o} value={o}>
                  {o === 'source-over' ? 'normal' : o}
                </option>
              ))}
            </select>
          </label>
        ))}

        <details className="rounded-lg border border-[#1D2736] p-2">
          <summary className="cursor-pointer font-medium text-white">Keyframes (scene start to end)</summary>
          {(['kfStart', 'kfEnd'] as const).map((key) => (
            <div key={key} className="mt-2 grid grid-cols-5 gap-1">
              <span className="col-span-5 text-[#8EA3BA]">{key === 'kfStart' ? 'Start' : 'End'}</span>
              {(
                [
                  ['opacity', 0, 1, 0.1],
                  ['scale', 0.5, 2, 0.05],
                  ['x', -400, 400, 10],
                  ['y', -400, 400, 10],
                  ['rotate', -30, 30, 1],
                ] as const
              ).map(([prop, min, max, step]) => (
                <label key={prop} className="text-[10px] text-[#8EA3BA]">
                  {prop}
                  <input
                    type="number"
                    min={min}
                    max={max}
                    step={step}
                    value={(fx[key] ?? NEUTRAL_KEYFRAME)[prop]}
                    onChange={(e) =>
                      setFx({
                        [key]: { ...(fx[key] ?? NEUTRAL_KEYFRAME), [prop]: Math.max(min, Math.min(max, Number(e.target.value) || 0)) },
                      })
                    }
                    className="w-full rounded border border-[#243245] bg-[#0F1722] px-1 py-0.5 text-white"
                  />
                </label>
              ))}
            </div>
          ))}
        </details>
      </div>

      <div className="space-y-2 border-t border-[#1D2736] pt-3">
        <div className="text-[#8EA3BA]">Sound effects (added to the exported MP4)</div>
        {(['whoosh', 'chime'] as const).map((key) => (
          <label key={key} className="flex items-center gap-2 text-[#9FB3C8]">
            <input type="checkbox" checked={sfx[key]} onChange={(e) => onChange((s) => patchStudio(s, { sfx: { ...sfx, [key]: e.target.checked } }))} />
            {key === 'whoosh' ? 'Transition whoosh' : 'Diagram node chime'}
          </label>
        ))}
        <select className={selectClass} value={sfx.bed} onChange={(e) => onChange((s) => patchStudio(s, { sfx: { ...sfx, bed: e.target.value as typeof sfx.bed } }))}>
          <option value="none">No ambient bed</option>
          <option value="surf">Ocean surf</option>
          <option value="pad">Warm synth pad</option>
          <option value="arena">Arena beat and bass</option>
        </select>
      </div>

      <div className="space-y-1.5 border-t border-[#1D2736] pt-3">
        <label className="flex items-center gap-2 text-[#9FB3C8]">
          <input type="checkbox" checked={storyboard.studio?.karaoke !== false} onChange={(e) => onChange((s) => patchStudio(s, { karaoke: e.target.checked }))} />
          Word-synced captions (needs a voiceover)
        </label>
        {(
          [
            ['activeColor', 'Active word', '#E9AD52'],
            ['textColor', 'Caption text', '#F7FAFC'],
          ] as const
        ).map(([key, label, fallback]) => (
          <ColorField
            key={key}
            label={label}
            value={captions[key]}
            fallback={fallback}
            onChange={(v) => onChange((s) => patchStudio(s, { layers: { ...s.studio?.layers, captions: { ...captions, [key]: v } } }))}
          />
        ))}
      </div>
    </div>
  );
}

export function QaPanel({
  storyboard,
  onChange,
  onSelect,
  onClose,
}: {
  storyboard: Storyboard;
  onChange: Change;
  onSelect: (index: number) => void;
  onClose: () => void;
}) {
  const results = useMemo(() => runQa(storyboard), [storyboard]);
  const average = Math.round(results.reduce((sum, r) => sum + r.score, 0) / results.length);
  return (
    <div className="fixed right-3 bottom-32 z-40 max-h-[60vh] w-80 overflow-y-auto rounded-xl border border-[#2B3B50] bg-[#0D141F] p-3 text-xs text-[#E5EDF6] shadow-2xl">
      <div className="mb-2 flex items-center justify-between">
        <span className="font-semibold">Scene QA · {average}/100</span>
        <button type="button" onClick={onClose} className="text-[#8EA3BA]">Close</button>
      </div>
      {results.map((r, i) => (
        <div key={r.sceneId} className="mb-2 rounded-lg border border-[#1D2736] p-2">
          <button type="button" onClick={() => onSelect(i)} className="flex w-full items-center justify-between text-left">
            <span className="truncate">{i + 1}. {storyboard.scenes[i].title}</span>
            <span className={r.status === 'pass' ? 'text-[#5BC092]' : r.status === 'warn' ? 'text-[#E9AD52]' : 'text-[#F29B96]'}>
              {r.status} {r.score}
            </span>
          </button>
          {r.issues.map((issue) => (
            <p key={issue.id} className="mt-1 text-[11px] text-[#9FB3C8]">{issue.message}</p>
          ))}
          {r.issues.length > 0 && (
            <button type="button" onClick={() => onChange((s) => repairScene(s, r.sceneId))} className={`${buttonClass} mt-1.5`}>
              Auto-repair scene
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

/** One keyframe per scene, rendered offscreen, for review before a full export. */
export function ContactSheet({ storyboard, onClose }: { storyboard: Storyboard; onClose: () => void }) {
  const frames = useMemo(() => {
    const portrait = storyboard.aspectRatio === '9:16';
    const w = portrait ? 720 : 1280;
    const h = portrait ? 1280 : 720;
    const qa = runQa(storyboard);
    return buildSceneTimings(storyboard).map((timing, i) => {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d')!;
      const time = timing.startSec + timing.durationSec * 0.7;
      renderStoryboardFrame({ ctx, width: w, height: h, storyboard, currentTimeSec: time });
      // Safe-zone guide: keep text and key art inside this box.
      ctx.strokeStyle = 'rgba(87,196,216,0.6)';
      ctx.setLineDash([10, 8]);
      ctx.lineWidth = 2;
      ctx.strokeRect(w * 0.05, h * 0.05, w * 0.9, h * 0.9);
      return { url: canvas.toDataURL('image/jpeg', 0.8), time, title: timing.scene.title, qa: qa[i] };
    });
  }, [storyboard]);

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/85 p-6" role="dialog" aria-label="Contact sheet">
      <div className="mx-auto max-w-6xl">
        <div className="mb-3 flex items-center justify-between text-white">
          <span className="font-semibold">Contact sheet · {frames.length} scenes</span>
          <button type="button" onClick={onClose} className={buttonClass}>Close</button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {frames.map((f, i) => (
            <figure key={i} className="overflow-hidden rounded-lg border border-[#243245] bg-[#0D141F]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={f.url} alt={f.title} className="w-full" />
              <figcaption className="flex justify-between gap-2 px-2 py-1.5 text-[11px] text-[#C7D6E6]">
                <span className="truncate">{f.time.toFixed(1)}s · {f.title}</span>
                <span>{f.qa.issues.some((x) => x.id === 'contrast') ? 'low contrast' : 'contrast ok'} · {f.qa.score}</span>
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
    </div>
  );
}

export function Waveform({ url }: { url: string }) {
  const [data, setData] = useState<{ url: string; bars: number[] } | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch(url)
      .then((r) => r.arrayBuffer())
      .then((b) => !cancelled && setData({ url, bars: peaks(parseWav(new Uint8Array(b))) }))
      .catch(() => !cancelled && setData({ url, bars: [] }));
    return () => {
      cancelled = true;
    };
  }, [url]);
  if (data?.url !== url) return <span className="text-[#647A92]">Reading audio...</span>;
  if (!data.bars.length) return <span className="text-[#647A92]">Waveform unavailable for this audio format</span>;
  return (
    <svg viewBox={`0 0 ${data.bars.length} 20`} preserveAspectRatio="none" className="h-full w-full" aria-label="Narration waveform">
      {data.bars.map((v, i) => (
        <rect key={i} x={i} y={10 - v * 9} width={0.7} height={Math.max(0.6, v * 18)} fill="#5BC092" />
      ))}
    </svg>
  );
}
