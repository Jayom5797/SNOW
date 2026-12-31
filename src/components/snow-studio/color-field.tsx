'use client';

import { useState } from 'react';

const HEX = /^#[0-9a-fA-F]{6}$/;

/** Compact swatch + #HEX input + reset. */
export function ColorField({
  label,
  value,
  fallback,
  disabled,
  onChange,
}: {
  label: string;
  value: string | undefined;
  fallback: string;
  disabled?: boolean;
  onChange: (next: string | undefined) => void;
}) {
  const shown = value && HEX.test(value) ? value : fallback;
  const [draft, setDraft] = useState<string | null>(null);

  return (
    <div className="flex items-center gap-2 text-[11px]">
      <input
        type="color"
        aria-label={`${label} color`}
        value={shown}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="h-6 w-7 shrink-0 cursor-pointer rounded border border-[#243245] bg-transparent"
      />
      <span className="min-w-0 flex-1 truncate text-[#9FB3C8]">{label}</span>
      <input
        type="text"
        aria-label={`${label} hex value`}
        value={draft ?? shown.toUpperCase()}
        disabled={disabled}
        maxLength={7}
        onChange={(e) => {
          setDraft(e.target.value);
          if (HEX.test(e.target.value)) onChange(e.target.value);
        }}
        onBlur={() => setDraft(null)}
        className="w-20 rounded border border-[#243245] bg-[#0F1722] px-1.5 py-0.5 font-mono-code text-white"
      />
      <button
        type="button"
        disabled={disabled || value === undefined}
        onClick={() => onChange(undefined)}
        className="rounded px-1.5 py-0.5 text-[10px] text-[#57C4D8] hover:bg-[#182332] disabled:opacity-30"
      >
        Reset
      </button>
    </div>
  );
}
