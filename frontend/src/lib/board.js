// The tour board: scenes as cards on a canvas, in the order they play. Positions come from the order alone, so the
// board adds nothing to the saved tour: moving a card is reordering the scenes.

export const CARD = { width: 250, height: 190, gapX: 60, gapY: 70, columns: 4 };

/** Where the card at each place in the order sits. A row of `columns`, then the next row down. */
export function boardSlots(count, columns = CARD.columns) {
  return Array.from({ length: count }, (_, index) => ({
    x: (index % columns) * (CARD.width + CARD.gapX),
    y: Math.floor(index / columns) * (CARD.height + CARD.gapY),
  }));
}

/** How many cards fit across a canvas of this width at full size, between 2 and 5. */
export function columnsFor(width) {
  return Math.max(2, Math.min(5, Math.floor((width + CARD.gapX) / (CARD.width + CARD.gapX))));
}

/** The place a dropped card belongs in: the slot whose middle is nearest to the card's middle. */
export function nearestSlot(position, slots) {
  if (slots.length === 0) return -1;
  const middle = { x: position.x + CARD.width / 2, y: position.y + CARD.height / 2 };
  let best = 0;
  let bestDistance = Infinity;
  slots.forEach((slot, index) => {
    const distance = (slot.x + CARD.width / 2 - middle.x) ** 2 + (slot.y + CARD.height / 2 - middle.y) ** 2;
    if (distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  });
  return best;
}

const BOX = { width: 120, height: 44 };

/**
 * A diagram drawn small, as plain shapes: boxes and the lines between them, scaled into a viewBox.
 * Returns null for a diagram with nothing in it.
 */
export function miniDiagram(content) {
  const nodes = content?.nodes ?? [];
  if (nodes.length === 0) return null;
  const minX = Math.min(...nodes.map((node) => node.x));
  const minY = Math.min(...nodes.map((node) => node.y));
  const maxX = Math.max(...nodes.map((node) => node.x)) + BOX.width;
  const maxY = Math.max(...nodes.map((node) => node.y)) + BOX.height;
  const pad = 14;
  const at = new Map(nodes.map((node) => [node.key, node]));
  return {
    viewBox: `${minX - pad} ${minY - pad} ${maxX - minX + pad * 2} ${maxY - minY + pad * 2}`,
    boxes: nodes.map((node) => ({ key: node.key, x: node.x, y: node.y, width: BOX.width, height: BOX.height, hasCode: (node.references ?? []).length > 0 })),
    lines: (content.edges ?? [])
      .filter((edge) => at.has(edge.from) && at.has(edge.to))
      .map((edge) => ({
        key: edge.key,
        x1: at.get(edge.from).x + BOX.width,
        y1: at.get(edge.from).y + BOX.height / 2,
        x2: at.get(edge.to).x,
        y2: at.get(edge.to).y + BOX.height / 2,
      })),
  };
}

/** What a card says about the scene's sound: "Recorded, 23 s", "Card, 5 s" or "Not recorded". */
export function cardStatus(scene) {
  if (scene.recording) return `Recorded, ${Math.round((scene.recording.duration_ms ?? 0) / 1000)} s`;
  if (scene.duration_ms) return `Card, ${Math.round(scene.duration_ms / 1000)} s`;
  return "Not recorded";
}

/** The first thing said in a scene, from its transcript lines, cut to a length a card can hold. */
export function firstWords(segments, max = 90) {
  const text = (segments ?? []).map((segment) => segment.text).join(" ").replace(/\s+/g, " ").trim();
  if (!text) return "";
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}
