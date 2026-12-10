// Editing rules for one scene's diagram. Every function is pure: it takes a scene and returns a
// new scene, and never changes the one it was given. The editor calls these inside
// useDraft().edit, and shared/tour-schema.js decides whether the result is valid.
import { TOUR_LIMITS, nextKey } from "../../../shared/tour-schema.js";

const sameRef = (a, b) => a.path === b.path && a.start_line === b.start_line && a.end_line === b.end_line;

function mapDiagram(scene, change) {
  return { ...scene, diagram: change(scene.diagram) };
}

/** Where a new node goes: a staggered spot that doesn't sit on top of the last one. */
function freeSpot(nodes) {
  const n = nodes.length;
  return { x: 60 + (n % 4) * 220, y: 60 + Math.floor(n / 4) * 130 };
}

/** @returns {{scene: object, key: string | null}} key is null when the scene is full */
export function addNode(scene, label = "New node") {
  if (scene.diagram.nodes.length >= TOUR_LIMITS.maxNodesPerScene) return { scene, key: null };
  const key = nextKey("node", scene.diagram.nodes.map((node) => node.key));
  const { x, y } = freeSpot(scene.diagram.nodes);
  return { scene: mapDiagram(scene, (diagram) => ({ ...diagram, nodes: [...diagram.nodes, { key, label, x, y, references: [] }] })), key };
}

export function renameNode(scene, nodeKey, label) {
  return mapDiagram(scene, (diagram) => ({ ...diagram, nodes: diagram.nodes.map((node) => (node.key === nodeKey ? { ...node, label } : node)) }));
}

export function moveNode(scene, nodeKey, x, y) {
  const clamp = (value) => Math.max(-TOUR_LIMITS.coordinate, Math.min(TOUR_LIMITS.coordinate, Math.round(value)));
  return mapDiagram(scene, (diagram) => ({ ...diagram, nodes: diagram.nodes.map((node) => (node.key === nodeKey ? { ...node, x: clamp(x), y: clamp(y) } : node)) }));
}

/** Removes a node, the edges that touch it, and any highlight that named it. */
export function removeNode(scene, nodeKey) {
  const removedEdges = new Set(scene.diagram.edges.filter((edge) => edge.from === nodeKey || edge.to === nodeKey).map((edge) => edge.key));
  return {
    ...mapDiagram(scene, (diagram) => ({
      nodes: diagram.nodes.filter((node) => node.key !== nodeKey),
      edges: diagram.edges.filter((edge) => !removedEdges.has(edge.key)),
    })),
    highlights: (scene.highlights ?? []).map((highlight) => ({
      ...highlight,
      nodes: highlight.nodes.filter((key) => key !== nodeKey),
      edges: highlight.edges.filter((key) => !removedEdges.has(key)),
    })),
  };
}

/**
 * Connects two nodes. Refused (scene returned unchanged, reason given) for a missing node, a
 * node joined to itself, a repeated connection in the same direction, or a full scene.
 * @returns {{scene: object, key: string | null, reason?: string}}
 */
export function addEdge(scene, from, to, label = "") {
  const nodes = new Set(scene.diagram.nodes.map((node) => node.key));
  if (!nodes.has(from) || !nodes.has(to)) return { scene, key: null, reason: "Both ends must be nodes in this scene." };
  if (from === to) return { scene, key: null, reason: "A node can't connect to itself." };
  if (scene.diagram.edges.some((edge) => edge.from === from && edge.to === to)) return { scene, key: null, reason: "Those two nodes are already connected that way." };
  if (scene.diagram.edges.length >= TOUR_LIMITS.maxEdgesPerScene) return { scene, key: null, reason: `A scene can have at most ${TOUR_LIMITS.maxEdgesPerScene} connections.` };
  const key = nextKey("edge", scene.diagram.edges.map((edge) => edge.key));
  const edge = label ? { key, from, to, label } : { key, from, to };
  return { scene: mapDiagram(scene, (diagram) => ({ ...diagram, edges: [...diagram.edges, edge] })), key };
}

export function renameEdge(scene, edgeKey, label) {
  return mapDiagram(scene, (diagram) => ({
    ...diagram,
    edges: diagram.edges.map((edge) => {
      if (edge.key !== edgeKey) return edge;
      const { label: _old, ...rest } = edge;
      return label ? { ...rest, label } : rest;
    }),
  }));
}

export function removeEdge(scene, edgeKey) {
  return {
    ...mapDiagram(scene, (diagram) => ({ ...diagram, edges: diagram.edges.filter((edge) => edge.key !== edgeKey) })),
    highlights: (scene.highlights ?? []).map((highlight) => ({ ...highlight, edges: highlight.edges.filter((key) => key !== edgeKey) })),
  };
}

/**
 * Points a node at code. The range is checked for shape only; the picker checks it against the
 * file. Refused for a repeat of the same range, or a node that already has the most references.
 * @returns {{scene: object, added: boolean, reason?: string}}
 */
export function addReference(scene, nodeKey, reference) {
  const node = scene.diagram.nodes.find((candidate) => candidate.key === nodeKey);
  if (!node) return { scene, added: false, reason: "That node no longer exists." };
  if (node.references.some((existing) => sameRef(existing, reference))) return { scene, added: false, reason: "This node already points at that code." };
  if (node.references.length >= TOUR_LIMITS.maxReferencesPerNode) return { scene, added: false, reason: `A node can have at most ${TOUR_LIMITS.maxReferencesPerNode} code references.` };
  const clean = { path: reference.path, start_line: reference.start_line, end_line: reference.end_line, ...(reference.symbol ? { symbol: reference.symbol } : {}) };
  return {
    scene: mapDiagram(scene, (diagram) => ({ ...diagram, nodes: diagram.nodes.map((candidate) => (candidate.key === nodeKey ? { ...candidate, references: [...candidate.references, clean] } : candidate)) })),
    added: true,
  };
}

export function removeReference(scene, nodeKey, index) {
  return mapDiagram(scene, (diagram) => ({
    ...diagram,
    nodes: diagram.nodes.map((node) => (node.key === nodeKey ? { ...node, references: node.references.filter((_, i) => i !== index) } : node)),
  }));
}

/**
 * Checks a line range typed or picked for a file. Returns an error sentence, or null if fine.
 * @param {{line_count: number, language?: string} | undefined} file
 */
export function checkRange(file, start, end) {
  if (!file) return "Choose a file first.";
  if (file.language === "image") return "An image has no lines to point at.";
  if (!Number.isInteger(start) || !Number.isInteger(end)) return "Lines must be whole numbers.";
  if (start < 1) return "The first line must be 1 or more.";
  if (end < start) return "The last line can't come before the first line.";
  if (end > file.line_count) return `This file has ${file.line_count} lines, so line ${end} doesn't exist.`;
  return null;
}

/** A new node centred near (x, y), moved aside if another node already sits there. */
export function addNodeAt(scene, x, y, label = "New node") {
  if (scene.diagram.nodes.length >= TOUR_LIMITS.maxNodesPerScene) return { scene, key: null };
  const key = nextKey("node", scene.diagram.nodes.map((node) => node.key));
  let at = { x: Math.round(x), y: Math.round(y) };
  while (scene.diagram.nodes.some((node) => Math.abs(node.x - at.x) < 90 && Math.abs(node.y - at.y) < 50)) at = { x: at.x + 40, y: at.y + 40 };
  const clamp = (value) => Math.max(-TOUR_LIMITS.coordinate, Math.min(TOUR_LIMITS.coordinate, value));
  const node = { key, label, x: clamp(at.x), y: clamp(at.y), references: [] };
  return { scene: mapDiagram(scene, (diagram) => ({ ...diagram, nodes: [...diagram.nodes, node] })), key };
}

/** A new node at (x, y), already connected from `fromKey`: what dragging out of a node onto empty space makes. */
export function addNodeFrom(scene, fromKey, x, y, label = "New node") {
  const made = addNodeAt(scene, x, y, label);
  if (!made.key) return { scene, key: null, edgeKey: null };
  const linked = addEdge(made.scene, fromKey, made.key);
  return linked.key ? { scene: linked.scene, key: made.key, edgeKey: linked.key } : { scene: made.scene, key: made.key, edgeKey: null };
}
