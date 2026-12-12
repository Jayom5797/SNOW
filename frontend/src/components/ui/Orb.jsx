import { ThinkingOrb } from "thinking-orbs";

/**
 * The loading mark used wherever the app waits on something that takes seconds or more: reading a
 * repository, planning scenes, writing a transcript, saving a recording.
 * thinking-orbs (MIT, Jakub Antalik, libraries.dev/orbs) draws it on a plain canvas. With the
 * browser's "reduce motion" setting it shows one still frame. `size` is 64 (a block) or 20 (inline).
 * The page around it should say in words what is happening; the orb only shows that something is.
 */
export default function Orb({ state = "working", size = 64, label = "Working", className = "", decorative = false }) {
  return (
    <span className={`orb orb--${size}${className ? ` ${className}` : ""}`} data-testid="orb" data-state={state} aria-hidden={decorative ? "true" : undefined}>
      <ThinkingOrb state={state} size={size} theme="dark" aria-label={label} />
    </span>
  );
}
