import { useEffect, useRef } from "react";
import { MIN_SIZE, clampRect, stepIndex } from "../../lib/inspector.js";
import { CodeViewer } from "../../pages/RepositoryPage.jsx";

const NUDGE = 16;

/**
 * Shows the real code behind a diagram node, while the narration keeps playing.
 *
 *   docked     sits beside the player, in the page
 *   floating   a window you can drag and resize, over the page
 *   maximized  nearly the whole screen
 *   sheet      on a phone: a panel from the bottom edge (it can grow taller)
 *
 * Everything done with the mouse has a keyboard route: the title bar moves a floating window with
 * the arrow keys (Shift with the arrows resizes it), Escape closes the panel, and every mode has
 * a button. The code itself is read-only and comes from the imported commit.
 */
export default function CodeInspector({ references, index, onIndex, mode, rect, onMode, onRect, onClose, snapshotId, files, publicFilesUrl = null, compact, expanded, onExpand }) {
  const panel = useRef(null);
  const reference = references[Math.min(index, references.length - 1)] ?? null;
  const file = reference ? files.get(`${snapshotId}:${reference.path}`) : null;
  const viewport = () => ({ width: window.innerWidth, height: window.innerHeight });

  // Move keyboard focus into the panel when it opens, and again when its mode changes (the
  // button that was pressed is gone by then, which would leave focus on the page body).
  useEffect(() => {
    panel.current?.focus();
  }, [mode, compact]);

  // Escape closes the panel wherever the focus is, as long as it is open.
  useEffect(() => {
    const onEscape = (event) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onEscape);
    return () => document.removeEventListener("keydown", onEscape);
  }, [onClose]);

  // Dragging by the title bar (floating only) and resizing by the corner.
  function startDrag(event, kind) {
    if (mode !== "floating" || compact || event.button > 0 || !rect) return;
    if (kind === "move" && event.target.closest("button")) return;
    event.preventDefault();
    const start = { x: event.clientX, y: event.clientY, rect };
    // React clears event.currentTarget when the handler returns, so keep the element itself.
    // Using it later (as the first version did) left the move listener attached for good, and
    // the window then followed the mouse across the title bar whenever a button was clicked.
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    const move = (moveEvent) => {
      const dx = moveEvent.clientX - start.x;
      const dy = moveEvent.clientY - start.y;
      const next = kind === "move" ? { ...start.rect, x: start.rect.x + dx, y: start.rect.y + dy } : { ...start.rect, width: Math.max(start.rect.width + dx, MIN_SIZE.width), height: Math.max(start.rect.height + dy, MIN_SIZE.height) };
      onRect(clampRect(next, viewport()));
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  }

  function onTitleKeys(event) {
    if (mode !== "floating" || compact || !rect) return;
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const step = arrows[event.key];
    if (!step) return;
    event.preventDefault();
    const next = event.shiftKey ? { ...rect, width: rect.width + step[0] * NUDGE, height: rect.height + step[1] * NUDGE } : { ...rect, x: rect.x + step[0] * NUDGE, y: rect.y + step[1] * NUDGE };
    onRect(clampRect(next, viewport()));
  }

  const className = compact ? `inspector inspector--sheet${expanded ? " inspector--tall" : ""}` : `inspector inspector--${mode}`;
  const style = !compact && mode === "floating" && rect ? { left: rect.x, top: rect.y, width: rect.width, height: rect.height } : undefined;
  const title = reference ? `${reference.path}, lines ${reference.start_line} to ${reference.end_line}` : "No code";

  return (
    <section ref={panel} className={className} style={style} role="dialog" aria-modal="false" aria-label={`Code inspector: ${title}`} tabIndex={-1} data-mode={compact ? "sheet" : mode} data-testid="inspector">
      <header className="inspector__bar" onPointerDown={(event) => startDrag(event, "move")}>
        <h3
          tabIndex={mode === "floating" && !compact ? 0 : undefined}
          onKeyDown={onTitleKeys}
          aria-describedby={mode === "floating" && !compact ? "inspector-move-help" : undefined}
          title={title}
        >
          {reference ? (
            <>
              <span className="inspector__node">{reference.nodeLabel}</span> {reference.path}
            </>
          ) : (
            "Code"
          )}
        </h3>
        <div className="inspector__buttons">
          {compact ? (
            <button type="button" className="auth-button auth-button--ghost" onClick={onExpand} aria-pressed={expanded}>
              {expanded ? "Smaller" : "Taller"}
            </button>
          ) : (
            <>
              {mode !== "docked" ? (
                <button type="button" className="auth-button auth-button--ghost" onClick={() => onMode("docked")}>
                  Dock
                </button>
              ) : null}
              {mode !== "floating" ? (
                <button type="button" className="auth-button auth-button--ghost" onClick={() => onMode("floating")}>
                  Float
                </button>
              ) : null}
              {mode !== "maximized" ? (
                <button type="button" className="auth-button auth-button--ghost" onClick={() => onMode("maximized")}>
                  Maximize
                </button>
              ) : null}
            </>
          )}
          <button type="button" className="auth-button auth-button--ghost" onClick={onClose} aria-label="Close the code inspector">
            Close
          </button>
        </div>
      </header>
      {mode === "floating" && !compact ? (
        <p id="inspector-move-help" className="visually-hidden">
          Use the arrow keys to move this window, and Shift with the arrow keys to resize it.
        </p>
      ) : null}

      {references.length > 1 ? (
        <div className="inspector__tabs">
          <button type="button" className="auth-button auth-button--ghost" onClick={() => onIndex(stepIndex(index, references.length, -1))} aria-label="Previous code reference">
            Previous
          </button>
          <span role="status" data-testid="inspector-position">
            {Math.min(index, references.length - 1) + 1} of {references.length}
          </span>
          <button type="button" className="auth-button auth-button--ghost" onClick={() => onIndex(stepIndex(index, references.length, 1))} aria-label="Next code reference">
            Next
          </button>
        </div>
      ) : null}
      {reference ? (
        <p className="inspector__where">
          Lines {reference.start_line} to {reference.end_line}
          {reference.symbol ? `, ${reference.symbol}` : ""}
        </p>
      ) : null}

      <div className="inspector__code">
        {!reference ? (
          <p className="acct-note">This node doesn't point at any code.</p>
        ) : !file ? (
          <p className="auth-message auth-message--error" role="alert">
            {reference.path} isn't in the imported commit this diagram was drawn on, so its code can't be shown.
          </p>
        ) : (
          <CodeViewer snapshotId={snapshotId} file={file} publicFilesUrl={publicFilesUrl} range={{ start: reference.start_line, end: reference.end_line }} />
        )}
      </div>
      {mode === "floating" && !compact ? <div className="inspector__grip" onPointerDown={(event) => startDrag(event, "resize")} aria-hidden="true" /> : null}
    </section>
  );
}
