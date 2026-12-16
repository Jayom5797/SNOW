// Turning what the pointer does on the editor's stage into what is stored. The stage is the video's 1920 by 1080 picture shown at some
// size on screen, so a pointer move in pixels is scaled by the picture's displayed size. Layers keep their place as tenths of a percent
// of the stage; a diagram keeps its boxes in its own units, which the video fits to the stage with a scale and an offset (it writes them
// on the diagram as `data-diagram-fit="scale tx ty"`, in the 1920 by 1080 space).
export const STAGE_WIDTH = 1920;
export const STAGE_HEIGHT = 1080;

/** A move in pixels across the displayed stage, as tenths of a percent of the stage's width (x, width) or height (y). */
export const pxToTenthsX = (deltaPx, stageWidthPx) => (stageWidthPx > 0 ? (deltaPx / stageWidthPx) * 10000 : 0);
export const pxToTenthsY = (deltaPx, stageHeightPx) => (stageHeightPx > 0 ? (deltaPx / stageHeightPx) * 10000 : 0);

/** "1.4 120 80" as written on the diagram -> { scale, tx, ty }, or null when it is missing or not numbers. */
export function parseFit(text) {
  const parts = String(text ?? "").trim().split(/\s+/).map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n)) || parts[0] <= 0) return null;
  return { scale: parts[0], tx: parts[1], ty: parts[2] };
}

/** A pointer position on screen -> the same point in the video's 1920 by 1080 space. `rect` is the displayed stage. */
export function toStagePoint(clientX, clientY, rect) {
  if (!rect || rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
  return { x: ((clientX - rect.left) / rect.width) * STAGE_WIDTH, y: ((clientY - rect.top) / rect.height) * STAGE_HEIGHT };
}

/** A point in the 1920 by 1080 space -> a point in the diagram's own units. */
export function toDiagramPoint(point, fit) {
  if (!fit) return null;
  return { x: (point.x - fit.tx) / fit.scale, y: (point.y - fit.ty) / fit.scale };
}

/** A pointer move in pixels -> a move in the diagram's own units. */
export function diagramDelta(deltaPx, stageWidthPx, fit) {
  if (!fit || stageWidthPx <= 0) return 0;
  return (deltaPx * (STAGE_WIDTH / stageWidthPx)) / fit.scale;
}

/** The place for a new box: under the lowest existing box, lined up with the left edge; or the origin of an empty diagram. */
export function nextBoxSpot(diagram) {
  const nodes = diagram?.nodes ?? [];
  if (nodes.length === 0) return { x: 0, y: 0 };
  return { x: Math.min(...nodes.map((node) => node.x)), y: Math.max(...nodes.map((node) => node.y)) + 90 };
}

/** A box's rectangle (from getBoundingClientRect) relative to the displayed stage, in pixels. */
export function relativeRect(rect, stage) {
  return { left: rect.left - stage.left, top: rect.top - stage.top, width: rect.width, height: rect.height };
}
