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

/**
 * Lays a diagram out left to right: a node sits one column right of the nodes that feed it. Order inside a column
 * follows where the nodes were (top to bottom), so tidying keeps the shape you drew. A connection that would loop back
 * to a node already on the path is ignored for placement (it still draws). Returns a new diagram; nothing else changes.
 */
export function tidyDiagram(diagram) {
  const nodes = diagram.nodes;
  if (nodes.length === 0) return diagram;
  const keys = new Set(nodes.map((node) => node.key));
  const out = new Map(nodes.map((node) => [node.key, []]));
  const hasIncoming = new Set();
  for (const edge of diagram.edges) {
    if (keys.has(edge.from) && keys.has(edge.to) && edge.from !== edge.to) {
      out.get(edge.from).push(edge.to);
      hasIncoming.add(edge.to);
    }
  }
  // Depth first, dropping edges that point back at a node still on the path, so a loop cannot push columns forever.
  const forward = new Map(nodes.map((node) => [node.key, []]));
  const state = new Map(); // 1 = on the path, 2 = finished
  const visit = (key) => {
    state.set(key, 1);
    for (const to of out.get(key)) {
      if (state.get(to) === 1) continue;
      forward.get(key).push(to);
      if (!state.has(to)) visit(to);
    }
    state.set(key, 2);
  };
  const byPosition = [...nodes].sort((a, b) => a.y - b.y || a.x - b.x || a.label.localeCompare(b.label));
  for (const node of byPosition) if (!hasIncoming.has(node.key) && !state.has(node.key)) visit(node.key);
  for (const node of byPosition) if (!state.has(node.key)) visit(node.key);

  const rank = new Map(nodes.map((node) => [node.key, 0]));
  for (let pass = 0; pass < nodes.length; pass += 1) {
    let changed = false;
    for (const [from, targets] of forward) {
      for (const to of targets) {
        if (rank.get(to) < rank.get(from) + 1) {
          rank.set(to, rank.get(from) + 1);
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
  const columns = new Map();
  for (const node of byPosition) {
    const column = rank.get(node.key);
    if (!columns.has(column)) columns.set(column, []);
    columns.get(column).push(node.key);
  }
  const tallest = Math.max(...[...columns.values()].map((list) => list.length));
  const clamp = (value) => Math.max(-TOUR_LIMITS.coordinate, Math.min(TOUR_LIMITS.coordinate, Math.round(value)));
  const place = new Map();
  for (const [column, list] of columns) {
    list.forEach((key, row) => place.set(key, { x: clamp(40 + column * 300), y: clamp(40 + row * 120 + ((tallest - list.length) * 120) / 2) }));
  }
  return { ...diagram, nodes: nodes.map((node) => ({ ...node, ...place.get(node.key) })) };
}
// Where an arrow leaves a box and where it arrives. Most arrows run from the right side of a box to the left side of the next one. A long
// chain wraps into rows that run back and forth (the second row runs right to left), so an arrow to a box in the next column of the
// same row runs sideways in either direction, and an arrow to another row leaves the bottom and arrives at the top (or the other way
// round when the target is above). A curve from a right side to a left side across the diagram would loop over everything.
export const SIDE_REACH = 200; // how far apart (left edge to left edge) two boxes have to be for an arrow to run sideways
const SAME_ROW = 120; // how much higher or lower a box may be and still count as in the same row

/** "right", "left", "down" or "up": the way the arrow from a box at (x, y) to another at (x, y) runs. Positions are top left corners. */
export function routeOf(from, to, reach = SIDE_REACH) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (dx >= reach) return "right";
  if (dx <= -reach && Math.abs(dy) < SAME_ROW) return "left";
  return dy >= 0 ? "down" : "up";
}

/** True when the arrow runs to the right (kept for callers that only ask that). */
export const runsSideways = (from, to, reach = SIDE_REACH) => routeOf(from, to, reach) === "right";

const HANDLES = {
  right: {},
  left: { sourceHandle: "out-left", targetHandle: "in-right" },
  down: { sourceHandle: "out-bottom", targetHandle: "in-top" },
  up: { sourceHandle: "out-top", targetHandle: "in-bottom" },
};
/** The handle ids of a React Flow edge between two nodes. An arrow to the right uses the default handles (no ids). */
export const edgeHandles = (from, to) => HANDLES[routeOf(from, to)];

export const ELBOW_RADIUS = 8;
/**
 * A path through the given points with right angles, each corner rounded by up to `radius` (never more than half of either side, so two
 * corners close together do not cross). Connectors that bend at right angles read as wiring between parts; diagonals and curves read as
 * decoration (diagram-design, MIT: "orthogonal connectors, rounded elbows, no diagonals").
 */
export function elbowPath(points, radius = ELBOW_RADIUS) {
  const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  const toward = (a, b, by) => {
    const length = dist(a, b);
    return length === 0 ? a : { x: a.x + ((b.x - a.x) / length) * by, y: a.y + ((b.y - a.y) / length) * by };
  };
  const round = (n) => Math.round(n * 100) / 100;
  let d = `M ${round(points[0].x)} ${round(points[0].y)}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const r = Math.min(radius, dist(points[i - 1], points[i]) / 2, dist(points[i], points[i + 1]) / 2);
    const before = toward(points[i], points[i - 1], r);
    const after = toward(points[i], points[i + 1], r);
    d += ` L ${round(before.x)} ${round(before.y)} Q ${round(points[i].x)} ${round(points[i].y)} ${round(after.x)} ${round(after.y)}`;
  }
  const end = points[points.length - 1];
  return `${d} L ${round(end.x)} ${round(end.y)}`;
}
/**
 * The box that the work passes through most: the one with the most connections, when that is three or more and it is the only one (or one
 * of two). A diagram with no such hub (a plain chain) has no focal box, and the accent is left to what the narration points at. The
 * accent marks one or two things; a box that is lit everywhere is lit nowhere.
 */
export function focalKeys(diagram) {
  const degree = new Map((diagram?.nodes ?? []).map((node) => [node.key, 0]));
  for (const edge of diagram?.edges ?? []) {
    if (degree.has(edge.from)) degree.set(edge.from, degree.get(edge.from) + 1);
    if (degree.has(edge.to)) degree.set(edge.to, degree.get(edge.to) + 1);
  }
  const most = Math.max(0, ...degree.values());
  if (most < 3) return [];
  const top = [...degree].filter(([, count]) => count === most).map(([key]) => key);
  return top.length <= 2 ? top : [];
}
const EXIT_SIDE = { right: "right", left: "left", down: "bottom", up: "top" };
const ENTER_SIDE = { right: "left", left: "right", down: "top", up: "bottom" };
/**
 * Where along its side each arrow leaves or arrives, so two arrows never share a point or run on top of each other (diagram-design: no
 * shared attach points). `boxes` is a Map of key to {x, y, w, h}. Returns a Map of edge key to {out: [index, count], in: [index, count]};
 * arrows on one side are ordered by where their other end is, so they do not cross each other needlessly.
 */
export function edgeSlots(boxes, edges) {
  const groups = new Map();
  const add = (id, edge, order, way) => {
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push({ edge, order, way });
  };
  for (const edge of edges) {
    const from = boxes.get(edge.from);
    const to = boxes.get(edge.to);
    if (!from || !to) continue;
    const direction = routeOf(from, to);
    const across = direction === "right" || direction === "left" ? (box) => box.y + box.h / 2 : (box) => box.x + box.w / 2;
    // Arrows going in and arrows going out share a side's room, so a box never has two arrows on one point.
    add(`${edge.from}:${EXIT_SIDE[direction]}`, edge, across(to), "out");
    add(`${edge.to}:${ENTER_SIDE[direction]}`, edge, across(from), "in");
  }
  const slots = new Map();
  for (const [id, list] of groups) {
    list.sort((a, b) => a.order - b.order || String(a.edge.key).localeCompare(String(b.edge.key)));
    list.forEach(({ edge, way }, index) => {
      const current = slots.get(edge.key) ?? { out: [0, 1], in: [0, 1] };
      current[way] = [index, list.length];
      slots.set(edge.key, current);
    });
  }
  return slots;
}
const along = (start, length, [index, count]) => start + (length * (index + 1)) / (count + 1);
const CLEARANCE = 6; // how far an arrow keeps from a box it is not going to
const DETOUR = 14; // how far an arrow runs straight out of a box before it turns, when it has to go around
/** True when no segment of the path touches a box (grown by CLEARANCE) in `obstacles`. Segments are horizontal or vertical. */
function pathIsClear(points, obstacles) {
  for (let i = 0; i < points.length - 1; i += 1) {
    const x0 = Math.min(points[i].x, points[i + 1].x);
    const x1 = Math.max(points[i].x, points[i + 1].x);
    const y0 = Math.min(points[i].y, points[i + 1].y);
    const y1 = Math.max(points[i].y, points[i + 1].y);
    for (const box of obstacles) if (x1 >= box.x - CLEARANCE && x0 <= box.x + box.w + CLEARANCE && y1 >= box.y - CLEARANCE && y0 <= box.y + box.h + CLEARANCE) return false;
  }
  return true;
}
const lengthOf = (points) => points.reduce((sum, point, i) => (i === 0 ? 0 : sum + Math.abs(point.x - points[i - 1].x) + Math.abs(point.y - points[i - 1].y)), 0);
/**
 * Picks the plain route when it is clear, and otherwise the shortest route that goes round the boxes in the way through a channel beside
 * them (diagram-design: an arrow never passes behind a box it is not going to). With no clear route the plain one is kept.
 */
function chooseRoute(plain, detours, obstacles) {
  if (obstacles.length === 0 || pathIsClear(plain, obstacles)) return plain;
  const clear = detours.filter((points) => pathIsClear(points, obstacles)).sort((a, b) => lengthOf(a) - lengthOf(b));
  return clear[0] ?? plain;
}
/** The same decision for drawn boxes ({x, y, w, h}): the path of the arrow, and the middle of it for a label. `slots` comes from edgeSlots. */
export function arrowBetween(from, to, slots = { out: [0, 1], in: [0, 1] }, obstacles = []) {
  const direction = routeOf(from, to);
  if (direction === "right" || direction === "left") {
    const right = direction === "right";
    const x1 = right ? from.x + from.w : from.x;
    const y1 = along(from.y, from.h, slots.out);
    const x2 = right ? to.x : to.x + to.w;
    const y2 = along(to.y, to.h, slots.in);
    const middle = (x1 + x2) / 2;
    const plain = Math.abs(y1 - y2) < 1 ? [{ x: x1, y: y1 }, { x: x2, y: y2 }] : [{ x: x1, y: y1 }, { x: middle, y: y1 }, { x: middle, y: y2 }, { x: x2, y: y2 }];
    const inSpan = obstacles.filter((box) => box.x + box.w >= Math.min(x1, x2) - CLEARANCE && box.x <= Math.max(x1, x2) + CLEARANCE);
    const above = Math.min(y1, y2, ...inSpan.map((box) => box.y)) - DETOUR;
    const below = Math.max(y1, y2, ...inSpan.map((box) => box.y + box.h)) + DETOUR;
    const step = right ? DETOUR : -DETOUR;
    const detours = [above, below].map((cy) => [{ x: x1, y: y1 }, { x: x1 + step, y: y1 }, { x: x1 + step, y: cy }, { x: x2 - step, y: cy }, { x: x2 - step, y: y2 }, { x: x2, y: y2 }]);
    const route = chooseRoute(plain, detours, obstacles);
    const longest = route.length === 6 ? { x: (route[2].x + route[3].x) / 2, y: route[2].y } : { x: middle, y: (y1 + y2) / 2 };
    return { d: elbowPath(route), mid: longest, direction };
  }
  const down = direction === "down";
  const x1 = along(from.x, from.w, slots.out);
  const y1 = down ? from.y + from.h : from.y;
  const x2 = along(to.x, to.w, slots.in);
  const y2 = down ? to.y : to.y + to.h;
  const middle = (y1 + y2) / 2;
  const plain = Math.abs(x1 - x2) < 1 ? [{ x: x1, y: y1 }, { x: x2, y: y2 }] : [{ x: x1, y: y1 }, { x: x1, y: middle }, { x: x2, y: middle }, { x: x2, y: y2 }];
  const inSpan = obstacles.filter((box) => box.y + box.h >= Math.min(y1, y2) - CLEARANCE && box.y <= Math.max(y1, y2) + CLEARANCE);
  const leftOf = Math.min(x1, x2, ...inSpan.map((box) => box.x)) - DETOUR;
  const rightOf = Math.max(x1, x2, ...inSpan.map((box) => box.x + box.w)) + DETOUR;
  const step = down ? DETOUR : -DETOUR;
  const detours = [leftOf, rightOf].map((cx) => [{ x: x1, y: y1 }, { x: x1, y: y1 + step }, { x: cx, y: y1 + step }, { x: cx, y: y2 - step }, { x: x2, y: y2 - step }, { x: x2, y: y2 }]);
  const route = chooseRoute(plain, detours, obstacles);
  const longest = route.length === 6 ? { x: route[2].x, y: (route[2].y + route[3].y) / 2 } : { x: (x1 + x2) / 2, y: middle };
  return { d: elbowPath(route), mid: longest, direction };
}
