'use client';

import { Eye, EyeOff, Sparkles } from 'lucide-react';
import type { ArtComponent } from '@/lib/studio/scene-art';

/** The AI-written components of the selected scene, plus the buttons that (re)design it. */
export function SceneLayers({
  components,
  selected,
  designing,
  busy,
  onSelect,
  onToggle,
  onDesignScene,
  onDesignAll,
}: {
  components: ArtComponent[] | undefined;
  selected: number;
  designing: string | null;
  busy: boolean;
  onSelect: (index: number) => void;
  onToggle: (index: number, hidden: boolean) => void;
  onDesignScene: () => void;
  onDesignAll: () => void;
}) {
  const button = 'flex-1 rounded-md border border-[#243245] bg-[#121A26] px-2 py-1.5 text-[11px] text-[#C7D6E6] hover:bg-[#1B2637] disabled:opacity-40';
  return (
    <div className="space-y-1.5">
      {components?.map((c, i) => (
        <div
          key={`${c.name}-${i}`}
          className={`flex items-center justify-between rounded-md px-2 py-1.5 ${i === selected ? 'bg-[#1D2C40] text-white' : 'text-[#9EB3C8] hover:bg-[#121B27]'}`}
        >
          <button type="button" onClick={() => onSelect(i)} className="min-w-0 flex-1 truncate text-left font-mono-code text-[11px]">
            {c.name}
          </button>
          <button type="button" onClick={() => onToggle(i, !c.hidden)} aria-label={`${c.hidden ? 'Show' : 'Hide'} ${c.name}`} className="p-1">
            {c.hidden ? <EyeOff className="h-3 w-3 text-[#6F859C]" /> : <Eye className="h-3 w-3" />}
          </button>
        </div>
      ))}
      <div className="flex gap-1.5">
        <button type="button" disabled={busy} onClick={onDesignScene} className={button}>
          <Sparkles className="mr-1 inline h-3 w-3" />
          {components?.length ? 'Redesign scene' : 'Design scene'}
        </button>
        <button type="button" disabled={busy} onClick={onDesignAll} className={button}>
          Design all
        </button>
      </div>
      {designing && <p className="px-1 text-[10px] text-[#E9AD52]">{designing}</p>}
    </div>
  );
}
