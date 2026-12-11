import { useEffect, useState } from "react";

/**
 * A number of seconds typed into a box, kept in milliseconds by the caller. The change is applied
 * when the person leaves the box or presses Enter, so typing "1." on the way to "1.5" never
 * sends a half-written number. An empty box means "none" (onCommit receives null).
 */
export default function SecondsInput({ value, onCommit, min = 0, max = 300, step = 1, placeholder = "", label, disabled = false }) {
  const shown = value === undefined || value === null ? "" : String(Math.round(value / 100) / 10);
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);

  function commit() {
    const trimmed = text.trim();
    if (trimmed === "") return shown === "" ? undefined : onCommit(null);
    const number = Number(trimmed.replace(",", "."));
    if (!Number.isFinite(number)) return setText(shown);
    const clamped = Math.min(Math.max(number, min), max);
    setText(String(clamped));
    if (String(clamped) !== shown) onCommit(clamped);
    return undefined;
  }

  return (
    <input
      className="seconds-input"
      type="number"
      inputMode="decimal"
      min={min}
      max={max}
      step={step}
      value={text}
      placeholder={placeholder}
      aria-label={label}
      disabled={disabled}
      onChange={(event) => setText(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          commit();
        }
      }}
    />
  );
}
