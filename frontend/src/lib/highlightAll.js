import { TOUR_LIMITS } from "../../../shared/tour-schema.js";
import { addHighlight } from "./playback.js";
import { playWindow } from "./timeline.js";

// "Highlight everything": the boxes of a diagram lit one after another across the length of a scene, then the whole picture
// lit at the end. It is the same highlight list a creator would make by hand (see lib/playback.js), so it can be edited or
// removed afterwards, and Undo takes it back as one step.

const LEAD_MS = 400; // a moment of the whole diagram before the first box is lit
const TAIL_MS = 400;
const MIN_SLOT_MS = 200;

/** The boxes in reading order: left to right, then top to bottom. */
export function readingOrder(diagram) {
  return [...(diagram?.nodes ?? [])].sort((a, b) => a.x - b.x || a.y - b.y);
}

/**
 * Highlights for every box of `diagram`, spread over `lengthMs` starting at `startMs`. Each step lights one box and the line that
 * leads into it from the box before. The last step lights the whole diagram. Returns [] for a diagram with no boxes.
 */
export function highlightAllFor(diagram, { startMs = 0, lengthMs }) {
  const nodes = readingOrder(diagram);
  if (nodes.length === 0) return [];
  const steps = nodes.length + 1; // one per box, then everything
  const usable = Math.max(lengthMs - LEAD_MS - TAIL_MS, MIN_SLOT_MS * steps);
  const slot = Math.max(Math.floor(usable / steps / 100) * 100, MIN_SLOT_MS);
  const edges = diagram.edges ?? [];
  const list = nodes.map((node, i) => {
    const before = i > 0 ? nodes[i - 1].key : null;
    return {
      at_ms: startMs + LEAD_MS + i * slot,
      nodes: [node.key],
      edges: before ? edges.filter((edge) => edge.from === before && edge.to === node.key).map((edge) => edge.key) : [],
    };
  });
  list.push({ at_ms: startMs + LEAD_MS + nodes.length * slot, nodes: nodes.map((node) => node.key), edges: edges.map((edge) => edge.key) });
  return list.slice(0, TOUR_LIMITS.maxHighlightsPerScene);
}

/** The highlights of a scene replaced by "highlight everything" over the scene's own length. A scene with no diagram is returned as it was. */
export function highlightAllInScene(scene, diagram) {
  const window = playWindow(scene);
  const list = highlightAllFor(diagram, { startMs: window.start, lengthMs: window.length });
  if (list.length === 0) return scene;
  return { ...scene, highlights: list.reduce((all, item) => addHighlight(all, item), []) };
}

/** What a scene's highlights say, as a short sentence for a card or a button. */
export const describeHighlights = (scene) => {
  const count = (scene.highlights ?? []).length;
  return count === 0 ? "No highlights yet." : `${count} ${count === 1 ? "highlight" : "highlights"}.`;
};
