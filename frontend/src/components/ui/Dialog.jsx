import ModalPanel from "../studio/ModalPanel.jsx";

/**
 * A popup for one decision: a title, a short explanation, and buttons. Escape or the Close button closes it, focus moves in and
 * comes back, and Tab stays inside (ModalPanel does that). `actions` are the buttons, the main one last.
 */
export default function Dialog({ title, onClose, children, actions = null, testid = "dialog", wide = false }) {
  return (
    <ModalPanel label={title} onClose={onClose} wide={wide}>
      <div className="dialog" data-testid={testid}>
        <header className="dialog__head">
          <h2>{title}</h2>
          <button type="button" className="dialog__close" onClick={onClose} aria-label="Close">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </header>
        <div className="dialog__body">{children}</div>
        {actions ? <footer className="dialog__actions">{actions}</footer> : null}
      </div>
    </ModalPanel>
  );
}