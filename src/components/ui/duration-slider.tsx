'use client';

import { formatTimecode } from '@/lib/utils';

export function DurationSlider({
  value,
  onChange,
  disabled,
}: {
  value: number;
  onChange: (next: number) => void;
  disabled?: boolean;
}) {
  const ticks = [30, 45, 60, 75, 90];
  const sceneEstimate = Math.max(3, Math.ceil(value / 11));

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor="duration-range" className="text-sm font-medium text-[var(--fg)]">
          Duration
        </label>
        <div className="flex items-center gap-2 font-mono-code text-xs">
          <span className="rounded-md bg-[var(--accent-soft)] px-2 py-0.5 font-semibold text-[var(--accent)]">
            {value}s ({formatTimecode(value)})
          </span>
          <span className="text-[var(--fg-muted)]">~{sceneEstimate} scenes</span>
        </div>
      </div>

      <input
        id="duration-range"
        type="range"
        min={30}
        max={90}
        step={5}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        className="studio-slider disabled:opacity-50"
      />

      <div className="flex items-center justify-between font-mono-code text-[11px] text-[var(--fg-muted)]">
        {ticks.map((tick) => (
          <button
            key={tick}
            type="button"
            disabled={disabled}
            onClick={() => onChange(tick)}
            className={`min-h-[28px] rounded px-1.5 transition-colors hover:text-[var(--fg)] ${
              value === tick ? 'font-semibold text-[var(--accent)]' : ''
            }`}
          >
            {tick}s
          </button>
        ))}
      </div>
    </div>
  );
}
