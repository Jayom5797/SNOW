import React, { useMemo } from "react";
import { useColors, useFonts, useStyleTokens } from "./palette";
import type { Diagram, DiagramNode, Highlight } from "./types";
import { activeHighlight, arrowBetween, focalKeys, edgeSlots } from "./viewer";
import { useEditing } from "./editing";

// The tour's diagram, as a still-life of boxes and arrows. It follows the viewer's rules (frontend/src/components/tours/CodeNode.jsx):
// a box shows its name and under it the first code reference, connections run left to right, and while the narration points at
// something that thing stands out and the rest dims. Its drawing rules come from the diagram-design skill (MIT, github.com/cathrynlavery/diagram-design):
// connectors bend at right angles, boxes have borders and no shadows, and the accent is for one or two boxes (the hub, see focalKeys) and for
// whatever the narration is pointing at, never for every box. It is SVG, so a frame is the same in the Player and in the render.
const DIM = 0.35;
const FADE_MS = 260;
const MIN_W = 132;
const MAX_W = 220;
const LABEL_FONT = 14;
const CODE_FONT = 11;
const LINE_H = 17.5;
const CHAR_W = 7.6;

const base = (path: string) => path.split("/").pop() ?? path;
const refText = (node: DiagramNode) => {
  const ref = node.references?.[0];
  if (!ref) return "";
  const range = ref.end_line > ref.start_line ? `${ref.start_line}-${ref.end_line}` : `${ref.start_line}`;
  return `${base(ref.path)} ${range}${(node.references?.length ?? 0) > 1 ? ` +${(node.references?.length ?? 1) - 1}` : ""}`;
};

function wrap(text: string, maxChars: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line && (line + " " + word).length > maxChars) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

type Box = { node: DiagramNode; x: number; y: number; w: number; h: number; lines: string[]; code: string };

function layout(diagram: Diagram, clean: boolean): { boxes: Map<string, Box>; bounds: { x: number; y: number; w: number; h: number } } {
  const boxes = new Map<string, Box>();
  for (const node of diagram.nodes) {
    const lines = wrap(node.label, Math.floor((MAX_W - 28) / CHAR_W)).slice(0, 3);
    const longest = Math.max(...lines.map((line) => line.length));
    const code = clean ? "" : refText(node);
    const w = Math.min(MAX_W, Math.max(MIN_W, Math.ceil(Math.max(longest * CHAR_W, code.length * 6.8) + 28)));
    const h = 17 + lines.length * LINE_H + (code ? 15 : 0);
    boxes.set(node.key, { node, x: node.x, y: node.y, w, h, lines, code });
  }
  const all = [...boxes.values()];
  const minX = Math.min(...all.map((b) => b.x));
  const minY = Math.min(...all.map((b) => b.y));
  const maxX = Math.max(...all.map((b) => b.x + b.w));
  const maxY = Math.max(...all.map((b) => b.y + b.h));
  return { boxes, bounds: { x: minX, y: minY, w: Math.max(maxX - minX, 1), h: Math.max(maxY - minY, 1) } };
}

/** How lit a part is at `ms`: 1 when nothing is being pointed at or it is the thing pointed at, DIM otherwise, eased between changes. */
function litness(highlights: Highlight[], ms: number, pick: (h: Highlight) => string[], key: string): number {
  const now = activeHighlight(highlights, ms) as Highlight | null;
  const index = now ? highlights.indexOf(now) : -1;
  const state = (h: Highlight | null) => {
    if (!h || (h.nodes.length === 0 && h.edges.length === 0)) return 1;
    return pick(h).includes(key) ? 1 : DIM;
  };
  const target = state(now);
  const before = state(index > 0 ? highlights[index - 1] : null);
  const t = now ? Math.min(Math.max((ms - now.at_ms) / FADE_MS, 0), 1) : 1;
  const eased = t * t * (3 - 2 * t);
  return before + (target - before) * eased;
}

// How the diagram arrives: boxes pop in one after another with a little overshoot, then each connection draws itself from its box.
const NODE_STAGGER_MS = 110;
const NODE_IN_MS = 520;
const EDGE_IN_MS = 560;
const clamp01 = (n: number) => Math.min(Math.max(n, 0), 1);
const backOut = (t: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};

type Props = { diagram: Diagram; highlights: Highlight[]; ms: number; width: number; height: number; zoom?: number; intro?: boolean; glow?: boolean; clean?: boolean };

export const DiagramView: React.FC<Props> = ({ diagram, highlights: given, ms, width, height, zoom = 1, intro: wantsIntro = true, glow = false, clean = false }) => {
  const c = useColors();
  const f = useFonts();
  const tokens = useStyleTokens();
  const corner = Math.min(Math.round(tokens.shape.radius * 0.6), 14);
  // In the editor, a settled scene shows the whole diagram at once with nothing dimmed, so every box can be pointed at.
  const editor = useEditing();
  const settled = Boolean(editor?.settled);
  const highlights = settled ? [] : given;
  const intro = wantsIntro && !settled;
  const { boxes, bounds } = useMemo(() => layout(diagram, clean), [diagram, clean]);
  const slots = useMemo(() => edgeSlots(boxes, diagram.edges) as Map<string, { out: [number, number]; in: [number, number] }>, [boxes, diagram]);
  const focal = useMemo(() => new Set(focalKeys(diagram) as string[]), [diagram]);
  // The order the boxes arrive in: left to right, then top to bottom.
  const delays = useMemo(() => new Map([...diagram.nodes].sort((a, b) => a.x - b.x || a.y - b.y).map((node, i) => [node.key, i * NODE_STAGGER_MS])), [diagram]);
  if (diagram.nodes.length === 0) return null;
  // Fit the diagram into the stage with a margin, like the viewer's fitView, but never blow a small one up past 3.2 times.
  const pad = 0.07;
  const scale = Math.min(((width * (1 - 2 * pad)) / bounds.w) * 1, (height * (1 - 2 * pad)) / bounds.h, 3.2) * zoom;
  const tx = (width - bounds.w * scale) / 2 - bounds.x * scale;
  const ty = (height - bounds.h * scale) / 2 - bounds.y * scale;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} {...(editor ? { "data-diagram-fit": `${scale} ${tx} ${ty}` } : {})} style={{ position: "absolute", inset: 0, fontFamily: f.body }} role="img" aria-label={`Diagram: ${diagram.nodes.map((n) => n.label).join(", ")}`}>
      <defs>
        <filter id="glow" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="7" />
        </filter>
        <marker id="arrow" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" fill={c.muted} />
        </marker>
        <marker id="arrow-lit" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" fill={c.flame} />
        </marker>
      </defs>
      <g transform={`translate(${tx} ${ty}) scale(${scale})`}>
        {diagram.edges.map((edge) => {
          const from = boxes.get(edge.from);
          const to = boxes.get(edge.to);
          if (!from || !to) return null;
          const lit = litness(highlights, ms, (h) => h.edges, edge.key);
          const arrow = arrowBetween(from, to, slots.get(edge.key), [...boxes.values()].filter((other) => other !== from && other !== to)) as { d: string; mid: { x: number; y: number } };
          const born = intro ? clamp01((ms - ((delays.get(edge.from) ?? 0) + NODE_IN_MS * 0.6)) / EDGE_IN_MS) : 1;
          const drawn = 1 - Math.pow(1 - born, 3);
          const hot = lit > 0.95 && highlights.length > 0 && !!activeHighlight(highlights, ms) && (activeHighlight(highlights, ms) as Highlight).edges.includes(edge.key);
          return (
            <g key={edge.key} opacity={lit * (born > 0 ? 1 : 0)}>
              <path d={arrow.d} fill="none" pathLength={1} strokeDasharray={born < 1 ? "1 1" : undefined} strokeDashoffset={born < 1 ? 1 - drawn : undefined} stroke={hot ? c.flame : c.muted} strokeWidth={hot ? 2 : 1.4} markerEnd={born >= 1 ? (hot ? "url(#arrow-lit)" : "url(#arrow)") : undefined} />
              {edge.label && born >= 1 ? (
                <text x={arrow.mid.x} y={arrow.mid.y - 6} fill={c.muted} fontSize={11} textAnchor="middle" style={{ paintOrder: "stroke", stroke: c.ink, strokeWidth: 4 }}>
                  {edge.label}
                </text>
              ) : null}
            </g>
          );
        })}
        {[...boxes.values()].map((box) => {
          const lit = litness(highlights, ms, (h) => h.nodes, box.node.key);
          const now = activeHighlight(highlights, ms) as Highlight | null;
          const on = !!now && now.nodes.includes(box.node.key);
          const age = intro ? clamp01((ms - (delays.get(box.node.key) ?? 0)) / NODE_IN_MS) : 1;
          const pop = backOut(age);
          const cx = box.x + box.w / 2;
          const cy = box.y + box.h / 2;
          return (
            <g key={box.node.key} {...(editor ? { "data-node-key": box.node.key } : {})} opacity={lit * clamp01(age * 1.8)} transform={age < 1 ? `translate(${cx} ${cy + (1 - age) * 18}) scale(${0.86 + 0.14 * pop}) translate(${-cx} ${-cy})` : undefined}>
              {glow && on ? <rect x={box.x - 2} y={box.y - 2} width={box.w + 4} height={box.h + 4} rx={corner + 2} fill="none" stroke={c.flame} strokeWidth={5} opacity={0.85} filter="url(#glow)" /> : null}
              {on ? <rect x={box.x - 4} y={box.y - 4} width={box.w + 8} height={box.h + 8} rx={corner + 3} fill="none" stroke={c.flame} strokeOpacity={0.35} strokeWidth={6} /> : null}
              <rect x={box.x} y={box.y} width={box.w} height={box.h} rx={corner} fill={c.panel} stroke={on ? c.flame : c.line} strokeWidth={on ? 2 : 1} />
              {focal.has(box.node.key) && !on ? <rect x={box.x} y={box.y} width={box.w} height={box.h} rx={corner} fill={c.flame} fillOpacity={0.1} stroke={c.flame} strokeOpacity={0.8} strokeWidth={1.4} /> : null}
              {box.lines.map((line, i) => (
                <text key={i} x={box.x + 14} y={box.y + 9 + (i + 0.8) * LINE_H} fill={c.text} fontSize={LABEL_FONT} fontWeight={600}>
                  {line}
                </text>
              ))}
              {box.code ? (
                <text x={box.x + 14} y={box.y + 9 + box.lines.length * LINE_H + 11} fill={c.muted} fontSize={CODE_FONT} fontFamily={f.mono}>
                  {box.code}
                </text>
              ) : null}
            </g>
          );
        })}
      </g>
    </svg>
  );
};
