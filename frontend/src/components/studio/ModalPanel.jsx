import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

/**
 * A window drawn above the whole page (not inside a scrolling area), with a dimmed backdrop.
 * Escape and a click on the backdrop close it, focus moves in when it opens and goes back to
 * where it was when it closes, and Tab stays inside it.
 */
export default function ModalPanel({ label, onClose, wide = false, children }) {
  const panel = useRef(null);
  const closer = useRef(onClose);
  closer.current = onClose;

  useEffect(() => {
    const before = document.activeElement;
    panel.current?.focus();
    function onKey(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closer.current?.();
        return;
      }
      if (event.key !== "Tab" || !panel.current) return;
      const items = [...panel.current.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')];
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      if (before instanceof HTMLElement && document.contains(before)) before.focus();
    };
  }, []);

  return createPortal(
    <div className="modal" data-testid="modal" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose?.(); }}>
      <div ref={panel} className={`modal__panel${wide ? " modal__panel--wide" : ""}`} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}>
        {children}
      </div>
    </div>,
    document.body,
  );
}
