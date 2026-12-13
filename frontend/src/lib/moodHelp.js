// When someone seems stuck in the studio, what to offer. Pure rules, no React, so they are tested on their own.
// The mood reader (Libraries.dev, see components/mood) only says "frustrated", "confused" or "lost" and how strongly; it never sees
// text, and these rules never keep who it was. A hint is small, never blocks anything, and can be dismissed.

export const REACT_FROM = 0.3; // the kit's own line: below it the reading is calm
export const ALERT = 0.65; // full strength
export const QUIET_AFTER_SHOWN_MS = 2 * 60 * 1000;
export const QUIET_AFTER_DISMISS_MS = 10 * 60 * 1000;
export const MAX_PER_VISIT = 3;
export const SETTING_KEY = "codetrail.mood";

export const isOn = (storage) => storage.getItem(SETTING_KEY) === "on";

/**
 * What the studio can say, by mood. `context` is plain facts about the screen:
 *   { canUndo, hasScene, sceneNeedsDiagram, sceneNeedsRecording, nextStepsOpen }
 * Returns { id, title, text, actions: [{ id, label }] } or null when there is nothing worth saying.
 */
export function hintFor(mood, context = {}) {
  if (mood === "confused") {
    const text = !context.hasScene ? "Add a scene on the left, then choose what it shows." : context.sceneNeedsDiagram ? "This scene has no diagram yet. Pick one or start one on the stage." : context.sceneNeedsRecording ? "Next, record this scene, or give it a script and make an AI voice." : "The Next steps panel lists what this scene is ready for.";
    return { id: "confused", title: "Not sure what comes next?", text, actions: [...(context.nextStepsOpen ? [] : [{ id: "next-steps", label: "Show next steps" }]), { id: "help", label: "Open help" }] };
  }
  if (mood === "frustrated") {
    return { id: "frustrated", title: "Something not working?", text: context.canUndo ? "Your last change can be undone, and a disabled button says why when you point at it." : "A button that looks pressed but does nothing is usually waiting for a step before it. The Next steps panel names it.", actions: [...(context.canUndo ? [{ id: "undo", label: "Undo the last change" }] : []), ...(context.nextStepsOpen ? [] : [{ id: "next-steps", label: "Show next steps" }]), { id: "help", label: "Open help" }] };
  }
  if (mood === "lost") {
    return { id: "lost", title: "Looking for something?", text: "Scenes, the board and the diagram library are in the rail on the left. The timeline is at the bottom, and Publish is at the top right.", actions: [{ id: "scenes", label: "Show the scenes" }, { id: "diagrams", label: "Show the diagrams" }, { id: "board", label: "Open the board" }] };
  }
  return null;
}

/** A fresh memory of what has been shown this visit. */
export const freshMemory = () => ({ shown: 0, lastShownAt: -Infinity, dismissedAt: -Infinity });

/**
 * Whether to show a hint now. `reading` is { mood, reaction }. Nothing shows when someone is calm, away, or has not reached the
 * kit's line; nothing shows twice within two minutes, nothing within ten of a "Not now", and never more than three in a visit.
 */
export function shouldShow(reading, memory, now) {
  if (!reading?.mood || reading.mood === "away") return false;
  if (!(reading.reaction >= REACT_FROM)) return false;
  if (memory.shown >= MAX_PER_VISIT) return false;
  if (now - memory.lastShownAt < QUIET_AFTER_SHOWN_MS) return false;
  if (now - memory.dismissedAt < QUIET_AFTER_DISMISS_MS) return false;
  return true;
}