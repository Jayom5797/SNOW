import useHistoryKeys from "../../hooks/useHistoryKeys.js";

// Undo and redo buttons for an editor that has `undo`, `redo`, `canUndo` and `canRedo`.
export default function UndoRedo({ history }) {
  useHistoryKeys(history.undo, history.redo);
  return (
    <div className="undo-redo" role="group" aria-label="Undo and redo">
      <button type="button" className="auth-button auth-button--ghost" onClick={history.undo} disabled={!history.canUndo || history.save === "conflict"} aria-keyshortcuts="Control+Z Meta+Z">
        Undo
      </button>
      <button type="button" className="auth-button auth-button--ghost" onClick={history.redo} disabled={!history.canRedo || history.save === "conflict"} aria-keyshortcuts="Control+Shift+Z Control+Y Meta+Shift+Z">
        Redo
      </button>
    </div>
  );
}