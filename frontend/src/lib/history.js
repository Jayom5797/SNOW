// Undo and redo for an editor whose document is one plain object. The document is replaced, never
// changed in place, so keeping the earlier objects is enough. Edits made in quick succession
// with the same `group` (typing in one box) count as one step.

export function createHistory({ limit = 100, coalesceMs = 1500, now = () => Date.now() } = {}) {
  let past = [];
  let future = [];
  let last = null;
  return {
    /** Call with the document as it was before an edit is applied. */
    record(previous, group = null) {
      const time = now();
      if (group && last && last.group === group && time - last.at < coalesceMs) {
        last.at = time;
        future = [];
        return;
      }
      past.push(previous);
      if (past.length > limit) past.shift();
      future = [];
      last = { group, at: time };
    },
    /** Returns the document to go back to, or null. `current` becomes the redo step. */
    undo(current) {
      if (past.length === 0) return null;
      future.push(current);
      last = null;
      return past.pop();
    },
    redo(current) {
      if (future.length === 0) return null;
      past.push(current);
      last = null;
      return future.pop();
    },
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    clear() {
      past = [];
      future = [];
      last = null;
    },
  };
}

/**
 * The tour to show after going back to `target`. A recording is a file that was uploaded or
 * deleted for real, so undo must not bring back a reference to something that no longer exists:
 * a scene that is still in the tour keeps its CURRENT recording, trim and highlights whenever the
 * recording differs from the one in `target`. Everything else comes from `target`.
 */
export function restoreTour(target, current) {
  const now = new Map((current?.scenes ?? []).map((scene) => [scene.key, scene]));
  return {
    ...target,
    scenes: target.scenes.map((scene) => {
      const existing = now.get(scene.key);
      if (!existing || (existing.recording?.id ?? null) === (scene.recording?.id ?? null)) return scene;
      const { trim: _drop, cuts: _cuts, ...rest } = scene;
      return { ...rest, recording: existing.recording, ...(existing.trim ? { trim: existing.trim } : {}), ...(existing.cuts ? { cuts: existing.cuts } : {}), highlights: existing.highlights ?? [] };
    }),
  };
}

/** True for a key event that should be left to the browser's own text undo. */
export function isTextTarget(target) {
  return Boolean(target && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable));
}