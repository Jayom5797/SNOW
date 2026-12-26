// Turns what the Tour Builder proposed into a diagram of the library. A proposal names nodes with
// `id` and has no positions; a library diagram uses `key` and has x and y. The agent's own checks
// already made sure every reference points at real lines. This adds what the editor needs, and the
// result is checked with validateDiagram before it is saved.
import { TOUR_LIMITS, validateDiagram } from "../../../shared/tour-schema.js";

const COLUMN = 280;
const ROW = 140;

// A key the format accepts: lowercase letters, digits, "-" and "_", at most 40, unique.
function keyFor(id, index, used) {
  const base = String(id ?? "").toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^[^a-z0-9]+/, "").slice(0, 36) || `node-${index + 1}`;
  let key = base;
  for (let n = 2; used.has(key); n += 1) key = `${base.slice(0, 36)}-${n}`;
  used.add(key);
  return key;
}

/** Column per step along the connections (a node sits one column after its furthest source). */
function columns(nodeCount, edges) {
  const level = new Array(nodeCount).fill(0);
  // Longest path, with a pass limit so a cycle can't loop forever.
  for (let pass = 0; pass < nodeCount; pass += 1) {
    let changed = false;
    for (const [from, to] of edges) {
      if (level[to] < level[from] + 1 && level[from] + 1 < nodeCount) {
        level[to] = level[from] + 1;
        changed = true;
      }
    }
    if (!changed) break;
  }
  return level;
}

/**
 * @param {{name: string, nodes: {id: string, label: string, references: object[]}[], edges: {from: string, to: string, label?: string}[]}} proposal
 * @returns {{ok: true, name: string, content: {nodes: object[], edges: object[]}} | {ok: false, message: string}}
 */
export function proposalToDiagram(proposal) {
  const source = proposal?.nodes;
  if (!Array.isArray(source) || source.length === 0) return { ok: false, message: "This suggestion has no nodes." };
  const used = new Set();
  const keyById = new Map();
  source.forEach((node, index) => keyById.set(node.id, keyFor(node.id, index, used)));
  const indexOf = new Map(source.map((node, index) => [node.id, index]));
  const links = (proposal.edges ?? []).filter((edge) => indexOf.has(edge.from) && indexOf.has(edge.to) && edge.from !== edge.to);
  const level = columns(source.length, links.map((edge) => [indexOf.get(edge.from), indexOf.get(edge.to)]));
  // A long chain would be one thin strip, far wider than the stage. Past 5 steps it wraps into bands of about 4 columns, so the boxes
  // stay large enough to read. A short diagram keeps one band.
  const steps = Math.max(...level) + 1;
  const bands = steps > 5 ? Math.ceil(steps / 4) : 1;
  const perBand = Math.ceil(steps / bands);
  // Each band is only as tall as its own tallest column, so a row of single boxes does not leave the room of a branching row, and the
  // whole diagram can be drawn larger on the stage.
  const rowsAt = (step) => level.filter((value) => value === step).length;
  const bandTop = [0];
  for (let band = 0; band < bands; band += 1) {
    const tallest = Math.max(1, ...Array.from({ length: perBand }, (_, k) => rowsAt(band * perBand + k)));
    bandTop.push(bandTop[band] + tallest * ROW + 40);
  }
  const rowOf = new Map();
  const nodes = source.map((node, index) => {
    const row = rowOf.get(level[index]) ?? 0;
    rowOf.set(level[index], row + 1);
    return {
      key: keyById.get(node.id),
      label: String(node.label ?? "").trim().slice(0, TOUR_LIMITS.labelLength) || `Node ${index + 1}`,
      // The rows run back and forth: the second row goes right to left, so the arrow between two rows is short and straight down.
      x: (Math.floor(level[index] / perBand) % 2 === 0 ? level[index] % perBand : perBand - 1 - (level[index] % perBand)) * COLUMN,
      y: bandTop[Math.floor(level[index] / perBand)] + row * ROW,
      references: (node.references ?? []).slice(0, TOUR_LIMITS.maxReferencesPerNode).map((ref) => ({ path: ref.path, start_line: ref.start_line, end_line: ref.end_line, ...(ref.symbol ? { symbol: ref.symbol } : {}) })),
    };
  });
  const seen = new Set();
  const edges = [];
  for (const edge of links) {
    const id = `${edge.from}>${edge.to}`;
    if (seen.has(id)) continue;
    seen.add(id);
    edges.push({ key: `edge-${edges.length + 1}`, from: keyById.get(edge.from), to: keyById.get(edge.to), ...(edge.label ? { label: String(edge.label).trim().slice(0, TOUR_LIMITS.labelLength) } : {}) });
  }
  const content = { nodes, edges };
  const check = validateDiagram(content);
  if (!check.ok) return { ok: false, message: `This suggestion can't be turned into a diagram: ${check.errors[0].message}` };
  const name = String(proposal.name ?? "").trim().slice(0, TOUR_LIMITS.diagramNameLength) || "Suggested diagram";
  return { ok: true, name, content };
}