// A diagram drawn by code alone, in the diagram-design style (hairline boxes, one accent, right-angle connectors, a 4 px grid).
// Used when the diagram artist (Kiro) is not available or its design does not pass the checks, so a chosen diagram is never
// drawn with the old rough layout. Input is a graph (nodes with labels, edges with optional labels); output is an SVG whose
// parts carry data-step, exactly like the artist's designs, plus the routes for the geometry check.
//
// Layout: layers by longest path (cycles broken by dropping back edges from the layering), at most 5 columns per row and
// extra rows for long flows. Every connector leaves a box on its right, runs in the gap between columns, and enters the next
// box on its left, so no connector ever crosses a box. Connectors between distant layers or rows travel along a lane
// between rows. Connectors sharing a gap are offset, and ports on a box are spread.
import { labelOf } from './scan.mjs';

export const W = 1280;
export const H = 720;
export const SAFE = { left: 40, right: 1240, top: 72, bottom: 600 };
const MAX_NODES = 12;
const MAX_COLS = 5;
const GRID = 4;
const snap = (v) => Math.round(v / GRID) * GRID;

const plain = (s) =>
  String(s ?? '')
    .replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\uFE0F\u200D\u20E3]/gu, '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function labelParts(label) {
  const lines = String(labelOf(String(label ?? '')) ?? label ?? '')
    .split('\n')
    .map(plain)
    .filter(Boolean);
  return [lines[0] ?? '', lines.slice(1).join(' · ')];
}

const charW = (size, mono) => size * (mono ? 0.6 : 0.58);

/** Greedy wrap into at most maxLines lines of maxW px; the last line ends with an ellipsis when text is cut at a word. */
export function wrap(text, size, maxW, maxLines, mono = false) {
  const words = plain(text).split(' ').filter(Boolean);
  const per = Math.max(4, Math.floor(maxW / charW(size, mono)));
  const lines = [];
  let cur = '';
  for (let w of words) {
    while (w.length > per) {
      if (cur) {
        lines.push(cur);
        cur = '';
      }
      // a long name (a file path) breaks after a / . _ or - when it can, not in the middle of a word
      const soft = Math.max(...['/', '.', '_', '-'].map((ch) => w.lastIndexOf(ch, per - 1)));
      const cut = soft >= 3 ? soft + 1 : per;
      lines.push(w.slice(0, cut));
      w = w.slice(cut);
    }
    if (!cur) cur = w;
    else if ((cur + ' ' + w).length <= per) cur += ' ' + w;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = kept[maxLines - 1].replace(/[\s,;:.]*$/, '') + '…';
    return kept;
  }
  return lines;
}

// ---------------------------------------------------------------- the graph
function prepare(nodesIn, edgesIn, max) {
  const byId = new Map();
  for (const n of nodesIn) if (n?.id !== undefined && !byId.has(String(n.id))) byId.set(String(n.id), { id: String(n.id), label: n.label ?? n.id });
  let edges = [];
  const seen = new Set();
  for (const e of edgesIn ?? []) {
    const from = String(e.from);
    const to = String(e.to);
    if (from === to || !byId.has(from) || !byId.has(to) || seen.has(`${from}>${to}`)) continue;
    seen.add(`${from}>${to}`);
    edges.push({ from, to, label: e.label ? plain(e.label) : null });
  }
  let nodes = [...byId.values()];
  const dropped = [];
  while (nodes.length > max) {
    const degree = (id) => edges.filter((e) => e.from === id || e.to === id).length;
    const worst = nodes.map((n, i) => ({ n, i, d: degree(n.id) })).sort((a, b) => a.d - b.d || b.i - a.i)[0];
    dropped.push(worst.n.id);
    nodes = nodes.filter((n) => n !== worst.n);
    edges = edges.filter((e) => e.from !== worst.n.id && e.to !== worst.n.id);
  }
  return { nodes, edges, dropped };
}

/** Layer numbers by longest path; back edges (cycles) are marked and do not take part. */
export function layerNodes(nodes, edges) {
  const out = new Map(nodes.map((n) => [n.id, []]));
  for (const e of edges) out.get(e.from).push(e);
  const state = new Map();
  for (const n of nodes) {
    if (state.has(n.id)) continue;
    const stack = [[n.id, 0]];
    state.set(n.id, 1);
    while (stack.length) {
      const top = stack[stack.length - 1];
      const list = out.get(top[0]);
      if (top[1] >= list.length) {
        state.set(top[0], 2);
        stack.pop();
        continue;
      }
      const e = list[top[1]++];
      const s = state.get(e.to);
      if (s === 1) e.back = true;
      else if (!s) {
        state.set(e.to, 1);
        stack.push([e.to, 0]);
      }
    }
  }
  const layer = new Map(nodes.map((n) => [n.id, 0]));
  for (let pass = 0; pass < nodes.length; pass++) {
    let changed = false;
    for (const e of edges) {
      if (e.back) continue;
      if (layer.get(e.to) < layer.get(e.from) + 1) {
        layer.set(e.to, layer.get(e.from) + 1);
        changed = true;
      }
    }
    if (!changed) break;
  }
  return layer;
}

// ---------------------------------------------------------------- the drawing
/**
 * Lays a graph out and draws it.
 * palette: {text, muted, surface, accent, bg}. Returns {svg, steps, boxes, routes, dropped, focal}.
 */
export function layoutDiagram({ nodes: nodesIn, edges: edgesIn, palette, focal: focalIn = null, labels = null, order = null }) {
  // art direction from one Kiro call (director): focal boxes, shorter names, and the order the parts appear in
  const direction = { focal: Array.isArray(focalIn) ? focalIn.map(String) : null, labels: labels && typeof labels === 'object' ? labels : null, order: Array.isArray(order) ? order : null };
  let max = MAX_NODES;
  let result = null;
  // as many boxes as fit: at each count the normal size is tried first, then the compact size, before a box is dropped
  for (; max >= 2; max--) {
    for (const compact of [false, true]) {
      result = tryLayout(nodesIn, edgesIn, palette, max, compact, direction);
      if (result.fits) return result;
    }
  }
  return result;
}

function tryLayout(nodesIn, edgesIn, palette, max, compact, direction = {}) {
  const { nodes, edges, dropped } = prepare(nodesIn, edgesIn, max);
  const layer = layerNodes(nodes, edges);
  const layers = Math.max(1, ...[...layer.values()].map((v) => v + 1));
  const rows = Math.ceil(layers / MAX_COLS);
  const cols = Math.ceil(layers / rows);
  const colW = (SAFE.right - SAFE.left) / cols;
  const nw = snap(Math.min(300, colW - 84));
  const stacks = Array.from({ length: layers }, () => []);
  for (const n of nodes) stacks[layer.get(n.id)].push(n);

  // labels: a name (up to 2 lines) and a note (1 or 2 lines)
  const maxStack = Math.max(1, ...stacks.map((s) => s.length));
  const noteMax = compact || maxStack > 3 ? 1 : 2;
  const nameSize = compact ? 18 : cols >= 5 ? 20 : 22;
  const noteSize = compact ? 13 : cols >= 5 ? 14 : 15;
  for (const n of nodes) {
    const [name0, note] = labelParts(n.label);
    const name = direction.labels?.[n.id] ? plain(direction.labels[n.id]) : name0;
    n.nameLines = wrap(name || n.id, nameSize, nw - 28, 2);
    n.noteLines = note ? wrap(note, noteSize, nw - 28, noteMax, true) : [];
  }
  const nameMax = Math.max(1, ...nodes.map((n) => n.nameLines.length));
  const noteUsed = Math.max(0, ...nodes.map((n) => n.noteLines.length));
  const nh = snap((compact ? 20 : 28) + nameMax * (nameSize + 6) + (noteUsed ? 4 + noteUsed * (noteSize + 6) : 0));

  // vertical order in each stack: the mean position of its predecessors (fewer crossings)
  const yIndex = new Map();
  stacks.forEach((s, li) => {
    if (li > 0) {
      const score = (n) => {
        const preds = edges.filter((e) => e.to === n.id && !e.back && layer.get(e.from) < li).map((e) => yIndex.get(e.from)).filter((v) => v !== undefined);
        return preds.length ? preds.reduce((a, b) => a + b, 0) / preds.length : 1e9;
      };
      s.sort((a, b) => score(a) - score(b));
    }
    s.forEach((n, i) => yIndex.set(n.id, i - (s.length - 1) / 2));
  });

  const gap = compact ? 16 : nh > 96 ? 24 : 28;
  const laneRoom = compact ? 36 : 44;
  const rowStackMax = Array.from({ length: rows }, (_, r) => Math.max(1, ...stacks.slice(r * cols, (r + 1) * cols).map((s) => s.length)));
  const rowH = rowStackMax.map((k) => k * nh + (k - 1) * gap);
  const totalH = rowH.reduce((a, b) => a + b, 0) + laneRoom * (rows + 1);
  const availH = SAFE.bottom - SAFE.top;
  const fits = totalH <= availH;
  const top0 = SAFE.top + Math.max(0, (availH - totalH) / 2) + laneRoom;
  const rowTop = [];
  let y = top0;
  for (let r = 0; r < rows; r++) {
    rowTop.push(y);
    y += rowH[r] + laneRoom;
  }

  // boxes
  const pos = new Map();
  for (const n of nodes) {
    const li = layer.get(n.id);
    const r = Math.floor(li / cols);
    const c = li % cols;
    const stack = stacks[li];
    const idx = stack.indexOf(n);
    const stackH = stack.length * nh + (stack.length - 1) * gap;
    const cy = rowTop[r] + rowH[r] / 2;
    const top = snap(cy - stackH / 2 + idx * (nh + gap));
    const cx = SAFE.left + colW * (c + 0.5);
    pos.set(n.id, { x: snap(cx - nw / 2), y: top, w: nw, h: nh, col: c, row: r, layer: li });
  }

  // ports: spread connectors along the right edge of a source and the left edge of a target
  const portOut = new Map();
  const portIn = new Map();
  const group = (map, key, e) => map.set(key, [...(map.get(key) ?? []), e]);
  for (const e of edges) {
    group(portOut, e.from, e);
    group(portIn, e.to, e);
  }
  const spread = (list, side) => {
    list.sort((a, b) => {
      const pa = pos.get(side === 'out' ? a.to : a.from);
      const pb = pos.get(side === 'out' ? b.to : b.from);
      return pa.row - pb.row || pa.y - pb.y;
    });
    list.forEach((e, i) => {
      e[side === 'out' ? 'outOff' : 'inOff'] = (i - (list.length - 1) / 2) * Math.min(14, (nh - 28) / Math.max(1, list.length - 1));
    });
  };
  for (const list of portOut.values()) spread(list, 'out');
  for (const list of portIn.values()) spread(list, 'in');

  // channels: gap c is the space to the right of column c; the left margin and the right margin are gaps too
  const gapX = (g) => (g < 0 ? SAFE.left + 12 : g >= cols - 1 ? SAFE.right - 12 : SAFE.left + colW * (g + 1));
  const used = new Map();
  const laneOffset = (key, spacing) => {
    const n = used.get(key) ?? 0;
    used.set(key, n + 1);
    return (n % 2 ? 1 : -1) * Math.ceil(n / 2) * spacing;
  };
  const routes = [];
  for (const e of edges) {
    const a = pos.get(e.from);
    const b = pos.get(e.to);
    const x1 = a.x + a.w;
    const y1 = a.y + a.h / 2 + (e.outOff ?? 0);
    const x2 = b.x;
    const y2 = b.y + b.h / 2 + (e.inOff ?? 0);
    const adjacent = !e.back && a.row === b.row && b.col === a.col + 1;
    let pts;
    if (adjacent) {
      const gx = gapX(a.col) + laneOffset(`g${a.col}`, 8);
      pts = y1 === y2 ? [[x1, y1], [x2, y2]] : [[x1, y1], [gx, y1], [gx, y2], [x2, y2]];
    } else {
      // out into the gap right of the source, along a lane between rows, in through the gap left of the target
      const laneRow = a.row === b.row ? a.row : Math.min(a.row, b.row);
      const laneY = rowTop[laneRow] + rowH[laneRow] + laneRoom / 2 + laneOffset(`l${laneRow}`, 8);
      const gOut = gapX(a.col) + laneOffset(`g${a.col}`, 8);
      const gIn = gapX(b.col - 1) + laneOffset(`g${b.col - 1}`, 8);
      pts = [[x1, y1], [gOut, y1], [gOut, laneY], [gIn, laneY], [gIn, y2], [x2, y2]];
    }
    e.pts = pts.map(([px, py]) => [Math.round(px), Math.round(py)]);
    routes.push({ from: e.from, to: e.to, pts: e.pts, label: e.label });
  }

  // steps: one per layer, connectors arrive with their target
  // steps: the art direction's order when given (groups of node ids), otherwise one per layer
  const orderStep = new Map();
  (direction.order ?? []).slice(0, 8).forEach((group, gi) => (Array.isArray(group) ? group : [group]).forEach((id) => { if (!orderStep.has(String(id))) orderStep.set(String(id), gi + 1); }));
  const stepOfNode = (id) => orderStep.get(id) ?? Math.min(8, (orderStep.size ? Math.max(0, ...orderStep.values()) : 0) + layer.get(id) + 1);
  const stepOf = (li) => Math.min(8, li + 1);
  const degree = (id) => edges.filter((e) => e.from === id || e.to === id).length;
  const focalSet = new Set((direction.focal ?? []).filter((id) => nodes.some((n) => n.id === id)).slice(0, 2));
  if (!focalSet.size) { const f0 = nodes.slice().sort((a, b) => degree(b.id) - degree(a.id) || nodes.indexOf(a) - nodes.indexOf(b))[0]?.id; if (f0) focalSet.add(f0); }
  const focal = [...focalSet][0] ?? null;

  const P = palette;
  const nodeSvg = (n) => {
    const p = pos.get(n.id);
    const hot = focalSet.has(n.id) && nodes.length > 2;
    const lines = [];
    const textH = n.nameLines.length * (nameSize + 6) + (n.noteLines.length ? 4 + n.noteLines.length * (noteSize + 6) : 0);
    let ty = p.y + (p.h - textH) / 2;
    for (const l of n.nameLines) {
      lines.push(`<text x="${p.x + p.w / 2}" y="${Math.round(ty + nameSize)}" text-anchor="middle" font-family="Inter" font-size="${nameSize}" font-weight="600" fill="${P.text}">${esc(l)}</text>`);
      ty += nameSize + 6;
    }
    ty += 4;
    for (const l of n.noteLines) {
      lines.push(`<text x="${p.x + p.w / 2}" y="${Math.round(ty + noteSize)}" text-anchor="middle" font-family="DejaVu Sans Mono" font-size="${noteSize}" fill="${P.muted}">${esc(l)}</text>`);
      ty += noteSize + 6;
    }
    return `<g data-node="${esc(n.id)}" data-motion-item="" data-step="${Math.min(8, stepOfNode(n.id))}"><rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="12" fill="${P.surface}" stroke="${hot ? P.accent : P.text}" stroke-opacity="${hot ? 1 : 0.22}" stroke-width="${hot ? 2.5 : 1.5}"/>${lines.join('')}</g>`;
  };

  const labelBoxes = [];
  const edgeSvg = (e) => {
    const toP = pos.get(e.to);
    const fromP = pos.get(e.from);
    const step = Math.min(8, Math.max(stepOfNode(e.from), stepOfNode(e.to)));
    const [first, ...rest] = e.pts;
    let d = `M${first[0]},${first[1]}`;
    const r = 8;
    for (let i = 0; i < rest.length; i++) {
      const cur = rest[i];
      const prev = i === 0 ? first : rest[i - 1];
      const next = rest[i + 1];
      if (!next) {
        d += ` L${cur[0]},${cur[1]}`;
        continue;
      }
      const lenIn = Math.hypot(cur[0] - prev[0], cur[1] - prev[1]);
      const lenOut = Math.hypot(next[0] - cur[0], next[1] - cur[1]);
      const k = Math.min(r, lenIn / 2, lenOut / 2);
      if (k < 1) {
        d += ` L${cur[0]},${cur[1]}`;
        continue;
      }
      const a = [cur[0] - ((cur[0] - prev[0]) / lenIn) * k, cur[1] - ((cur[1] - prev[1]) / lenIn) * k];
      const b = [cur[0] + ((next[0] - cur[0]) / lenOut) * k, cur[1] + ((next[1] - cur[1]) / lenOut) * k];
      d += ` L${a[0]},${a[1]} Q${cur[0]},${cur[1]} ${b[0]},${b[1]}`;
    }
    // an arrow label sits on the longest horizontal run, on an opaque mask, when it fits there without touching a box
    let label = '';
    if (e.label) {
      const words = plain(e.label).toUpperCase().split(' ');
      let text = '';
      for (const w of words) if ((text ? text + ' ' : '').length + w.length <= 14) text = text ? `${text} ${w}` : w;
      if (text) {
        const tw = text.length * charW(13, true) + 12;
        let best = null;
        for (let i = 0; i < e.pts.length - 1; i++) {
          const [ax, ay] = e.pts[i];
          const [bx, by] = e.pts[i + 1];
          if (ay !== by) continue;
          const len = Math.abs(bx - ax);
          const box = { x: (ax + bx) / 2 - tw / 2, y: ay - 27, w: tw, h: 20 };
          const clash = [...pos.values()].some((p) => box.x < p.x + p.w + 4 && box.x + box.w > p.x - 4 && box.y < p.y + p.h + 4 && box.y + box.h > p.y - 4) || labelBoxes.some((q) => box.x < q.x + q.w && box.x + box.w > q.x && box.y < q.y + q.h && box.y + box.h > q.y);
          if (len >= tw + 16 && !clash && (!best || len > best.len)) best = { len, box, text };
        }
        if (best) {
          labelBoxes.push(best.box);
          label = `<rect x="${Math.round(best.box.x)}" y="${best.box.y}" width="${Math.round(best.box.w)}" height="${best.box.h}" fill="${P.bg}"/><text x="${Math.round(best.box.x + best.box.w / 2)}" y="${best.box.y + 15}" text-anchor="middle" font-family="DejaVu Sans Mono" font-size="13" fill="${P.muted}">${esc(best.text)}</text>`;
        }
      }
    }
    return `<g data-from="${esc(e.from)}" data-to="${esc(e.to)}" data-motion-item="" data-step="${step}"><path d="${d}" fill="none" stroke="${P.muted}" stroke-width="2" stroke-linejoin="round" marker-end="url(#arr)"/>${label}</g>`;
  };

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}"><defs><marker id="arr" markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto" markerUnits="userSpaceOnUse"><path d="M0,0 L10,4 L0,8 Z" fill="${P.muted}"/></marker></defs>${nodes.map(nodeSvg).join('')}${edges.map(edgeSvg).join('')}</svg>`;
  const steps = [...new Set(nodes.map((n) => Math.min(8, stepOfNode(n.id))))]
    .sort((a, b) => a - b)
    .map((s) => ({ step: s, labels: nodes.filter((n) => Math.min(8, stepOfNode(n.id)) === s).flatMap((n) => [n.nameLines.join(' ').replace(/…$/, ''), ...n.noteLines].filter(Boolean)).slice(0, 8) }));
  const boxes = [...pos.entries()].map(([id, p]) => ({ id, ...p }));
  return { svg, steps, boxes, routes, dropped, focal, fits, compact, nodeCount: nodes.length, cols, rows };
}
