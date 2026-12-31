'use client';

import { ArrowDown, ArrowUp, Copy, Lock, Sparkles, Trash2, Unlock } from 'lucide-react';
import { useState } from 'react';
import { codeColors } from '@/lib/studio/art-edit';
import type { ArtComponent } from '@/lib/studio/scene-art';
import { ColorField } from './color-field';

const button = 'inline-flex items-center justify-center gap-1 rounded-md border border-[#243245] bg-[#121A26] px-2 py-1.5 text-[11px] text-[#C7D6E6] hover:bg-[#1B2637] disabled:opacity-40';

/** Position, size, color and order controls for the selected AI component. */
export function ComponentInspector({
  component,
  index,
  total,
  onChange,
  onMove,
  onDuplicate,
  onDelete,
  chat,
  busy,
  onAsk,
}: {
  component: ArtComponent;
  index: number;
  total: number;
  onChange: (patch: Partial<ArtComponent>) => void;
  onMove: (direction: -1 | 1) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  /** Earlier requests and replies for this component. */
  chat: string[];
  busy: boolean;
  onAsk: (request: string) => void;
}) {
  const [ask, setAsk] = useState('');
  const locked = Boolean(component.locked);
  const sliders = [
    { key: 'x', label: 'Horizontal position', min: -1, max: 1, step: 0.005, fallback: 0 },
    { key: 'y', label: 'Vertical position', min: -1, max: 1, step: 0.005, fallback: 0 },
    { key: 'scale', label: 'Size', min: 0.1, max: 4, step: 0.05, fallback: 1 },
    { key: 'rotate', label: 'Rotation', min: -180, max: 180, step: 1, fallback: 0 },
    { key: 'opacity', label: 'Opacity', min: 0, max: 1, step: 0.05, fallback: 1 },
  ] as const;

  return (
    <div className="space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono-code font-semibold text-[#E9AD52]">&lt;{component.name} /&gt;</span>
        <button type="button" className={button} onClick={() => onChange({ locked: !locked })}>
          {locked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
          {locked ? 'Locked' : 'Lock'}
        </button>
      </div>

      <form
        className="space-y-1.5 rounded-lg border border-[#2B3B50] bg-[#0D141F] p-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ask.trim() || busy || locked) return;
          onAsk(ask.trim());
          setAsk('');
        }}
      >
        <div className="text-[11px] font-semibold text-white">Ask AI to change only this component</div>
        {chat.length > 0 && (
          <ul aria-label="Component chat" className="max-h-24 space-y-1 overflow-y-auto text-[11px] text-[#9FB3C8]">
            {chat.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        )}
        <textarea
          rows={2}
          aria-label="Change request for this component"
          value={ask}
          onChange={(e) => setAsk(e.target.value)}
          placeholder={`Example: make the ${component.name} bigger wings and golden`}
          className="w-full rounded border border-[#243245] bg-[#101824] p-1.5 text-[11px] text-white"
        />
        <button type="submit" className={`${button} w-full`} disabled={busy || locked || !ask.trim()}>
          <Sparkles className="h-3 w-3" /> {busy ? 'Rewriting...' : 'Regenerate this component'}
        </button>
      </form>

      <label className="flex items-center gap-2 text-[#9FB3C8]">
        <input type="checkbox" checked={!component.hidden} disabled={locked} onChange={(e) => onChange({ hidden: !e.target.checked })} />
        Visible
      </label>

      {sliders.map((s) => (
        <label key={s.key} className="block text-[11px] text-[#9FB3C8]">
          <span className="flex justify-between">
            <span>{s.label}</span>
            <span className="font-mono-code">{Number((component[s.key] ?? s.fallback).toFixed(2))}</span>
          </span>
          <input
            type="range"
            aria-label={s.label}
            min={s.min}
            max={s.max}
            step={s.step}
            disabled={locked}
            value={component[s.key] ?? s.fallback}
            onChange={(e) => onChange({ [s.key]: Number(e.target.value) })}
            className="w-full"
          />
        </label>
      ))}

      {codeColors(component.code).length > 0 && (
        <div className="space-y-1.5 rounded-lg border border-[#1D2736] p-2">
          <div className="text-[11px] font-semibold text-white">Colors</div>
          {codeColors(component.code).map((color, i) => (
            <ColorField
              key={color}
              label={`Color ${i + 1}`}
              fallback={color}
              value={component.colors?.[color]}
              disabled={locked}
              onChange={(v) => {
                const colors = { ...component.colors };
                if (v) colors[color] = v;
                else delete colors[color];
                onChange({ colors });
              }}
            />
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 gap-1.5">
        <button type="button" className={button} disabled={locked || index === total - 1} onClick={() => onMove(1)}>
          <ArrowUp className="h-3 w-3" /> Bring forward
        </button>
        <button type="button" className={button} disabled={locked || index === 0} onClick={() => onMove(-1)}>
          <ArrowDown className="h-3 w-3" /> Send back
        </button>
        <button type="button" className={button} disabled={total >= 12} onClick={onDuplicate}>
          <Copy className="h-3 w-3" /> Duplicate
        </button>
        <button type="button" className={button} disabled={locked} onClick={onDelete}>
          <Trash2 className="h-3 w-3" /> Delete
        </button>
        <button
          type="button"
          className={`${button} col-span-2`}
          disabled={locked}
          onClick={() => onChange({ x: undefined, y: undefined, scale: undefined, rotate: undefined, opacity: undefined, colors: undefined })}
        >
          Reset position, size and colors
        </button>
      </div>
    </div>
  );
}
