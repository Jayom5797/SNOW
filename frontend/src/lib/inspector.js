// Pure rules for the code inspector panel: where it may sit, how it is remembered between
// visits, and which code references belong to what the viewer is looking at.

export const MODES = ["docked", "floating", "maximized"];
export const MIN_SIZE = { width: 320, height: 240 };
const STORAGE_KEY = "codetrail.inspector";

/** A starting window for the floating mode: bottom right, about a third of the screen wide. */
export function defaultRect(viewport) {
  const width = Math.min(Math.max(Math.round(viewport.width * 0.36), MIN_SIZE.width), viewport.width - 24);
  const height = Math.min(Math.max(Math.round(viewport.height * 0.6), MIN_SIZE.height), viewport.height - 24);
  return { x: Math.max(viewport.width - width - 24, 0), y: Math.max(viewport.height - height - 24, 0), width, height };
}

/** Keeps a window inside the screen and no smaller than the minimum. */
export function clampRect(rect, viewport) {
  const width = Math.min(Math.max(rect.width, MIN_SIZE.width), Math.max(viewport.width, MIN_SIZE.width));
  const height = Math.min(Math.max(rect.height, MIN_SIZE.height), Math.max(viewport.height, MIN_SIZE.height));
  return {
    width,
    height,
    x: Math.min(Math.max(rect.x, 0), Math.max(viewport.width - width, 0)),
    y: Math.min(Math.max(rect.y, 0), Math.max(viewport.height - height, 0)),
  };
}

/** The references of the given nodes, in node order, each tagged with its node. */
export function referencesFor(diagram, nodeKeys) {
  const wanted = new Set(nodeKeys ?? []);
  return (diagram?.nodes ?? [])
    .filter((node) => wanted.has(node.key))
    .flatMap((node) => (node.references ?? []).map((reference) => ({ ...reference, nodeKey: node.key, nodeLabel: node.label })));
}

/** Nodes that have code to show, with how many references each. */
export function nodesWithCode(diagram) {
  return (diagram?.nodes ?? []).filter((node) => (node.references ?? []).length > 0).map((node) => ({ key: node.key, label: node.label, count: node.references.length }));
}

/** The index to move to, wrapping around the ends. */
export function stepIndex(index, count, direction) {
  if (count <= 0) return 0;
  return (index + direction + count) % count;
}

/** The first line to scroll to so the range sits a little below the top. */
export function scrollTarget(startLine) {
  return Math.max(startLine - 3, 1);
}

/** Reads the remembered inspector state. Anything odd (old, edited, broken) is ignored. */
export function loadInspectorState(storage, tourId) {
  try {
    const all = JSON.parse(storage.getItem(STORAGE_KEY) ?? "{}");
    const mine = all?.[tourId];
    const mode = MODES.includes(mine?.mode) ? mine.mode : "docked";
    const rect = mine?.rect && ["x", "y", "width", "height"].every((key) => Number.isFinite(mine.rect[key])) ? mine.rect : null;
    const last = mine?.last && typeof mine.last.path === "string" && Number.isInteger(mine.last.start_line) ? { path: mine.last.path, start_line: mine.last.start_line, end_line: mine.last.end_line, nodeKey: String(mine.last.nodeKey ?? "") } : null;
    return { mode, rect, last };
  } catch {
    return { mode: "docked", rect: null, last: null };
  }
}

/** Remembers the inspector for one tour. Only this small summary is stored, never the code. */
export function saveInspectorState(storage, tourId, state) {
  try {
    const all = JSON.parse(storage.getItem(STORAGE_KEY) ?? "{}");
    all[tourId] = { mode: state.mode, rect: state.rect ?? null, last: state.last ?? null };
    storage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Remembering is a nicety. Private browsing or a full disk must not break the player.
  }
}
