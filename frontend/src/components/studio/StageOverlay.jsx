import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { diagramDelta, parseFit, pxToTenthsX, pxToTenthsY, relativeRect, toDiagramPoint, toStagePoint } from "../../lib/stageGeometry.js";

// What makes the Remotion stage editable. The video marks every layer (data-layer-key) and every diagram box (data-node-key) while the
// editor is open. This finds them in the page, measures where each really is (a card or a line of text is as big as what is written in
// it, so the box is measured, not guessed), and puts a selection box of exactly that size over it. Dragging a box turns the move in
// pixels into what is stored: tenths of a percent for a layer, the diagram's own units for a box.
const MOVE = 100; // a key press moves a layer by a hundredth of the stage
const MOVE_BIG = 500;
const NODE_STEP = 10;
const NODE_STEP_BIG = 50;

const round = (rect) => ({ left: Math.round(rect.left * 10) / 10, top: Math.round(rect.top * 10) / 10, width: Math.round(rect.width * 10) / 10, height: Math.round(rect.height * 10) / 10 });
const same = (a, b) => a.length === b.length && a.every((box, i) => box.kind === b[i].kind && box.key === b[i].key && box.left === b[i].left && box.top === b[i].top && box.width === b[i].width && box.height === b[i].height);

function describe(box, scene, diagram) {
  if (box.kind === "node") return `Box: ${diagram?.nodes.find((node) => node.key === box.key)?.label ?? box.key}`;
  const layer = scene.layers?.find((item) => item.key === box.key);
  if (!layer) return "Layer";
  if (layer.kind === "image") return `Picture: ${layer.alt || "no description"}`;
  if (layer.kind === "shape") return `Shape: ${layer.shape}`;
  if (layer.kind === "result") return `Result card: ${layer.heading}`;
  if (layer.kind === "steps") return "Step cards";
  if (layer.kind === "stats") return "Figures";
  return `Text: ${layer.text}`;
}

export default function StageOverlay({ rootRef, version, scene, diagram, selected, onSelect, onMoveLayer, onResizeLayer, onMoveNode, onAddNode, disabled }) {
  const [boxes, setBoxes] = useState([]);
  const stageRect = useRef({ width: 1, height: 1, left: 0, top: 0 });
  const fit = useRef(null);
  const drag = useRef(null);

  const measure = useCallback(() => {
    const root = rootRef.current;
    if (!root) return;
    const stage = root.getBoundingClientRect();
    stageRect.current = stage;
    fit.current = parseFit(root.querySelector("[data-diagram-fit]")?.getAttribute("data-diagram-fit"));
    const next = [];
    root.querySelectorAll("[data-layer-key], [data-node-key]").forEach((element) => {
      const rect = element.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return;
      const place = round(relativeRect(rect, stage));
      if (element.dataset.layerKey) next.push({ kind: "layer", key: element.dataset.layerKey, ...place });
      else next.push({ kind: "node", key: element.dataset.nodeKey, ...place });
    });
    setBoxes((previous) => (same(previous, next) ? previous : next));
  }, [rootRef]);

  // After every change of the stage, once now and again when the Player has drawn it.
  useLayoutEffect(() => {
    measure();
    const frame = requestAnimationFrame(measure);
    const later = setTimeout(measure, 140);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(later);
    };
  }, [version, measure]);
  // And whenever the stage changes size or its drawing changes under it (a picture arrives, a font loads).
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    let pending = 0;
    const schedule = () => {
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(measure);
    };
    const resize = new ResizeObserver(schedule);
    resize.observe(root);
    const mutation = new MutationObserver(schedule);
    mutation.observe(root, { childList: true, subtree: true, attributes: true, characterData: true });
    return () => {
      cancelAnimationFrame(pending);
      resize.disconnect();
      mutation.disconnect();
    };
  }, [rootRef, measure]);

  const layerOf = (key) => scene.layers?.find((item) => item.key === key);
  const nodeOf = (key) => diagram?.nodes.find((item) => item.key === key);

  function begin(event, box, mode = "move") {
    event.stopPropagation();
    onSelect({ kind: box.kind, key: box.key });
    if (disabled) return;
    const start = box.kind === "layer" ? layerOf(box.key) : nodeOf(box.key);
    if (!start) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drag.current = { kind: box.kind, key: box.key, mode, x0: event.clientX, y0: event.clientY, ox: start.x, oy: start.y, ow: start.w, moved: false };
  }
  function move(event) {
    const d = drag.current;
    if (!d) return;
    const dx = event.clientX - d.x0;
    const dy = event.clientY - d.y0;
    if (!d.moved && Math.hypot(dx, dy) < 3) return;
    d.moved = true;
    const stage = stageRect.current;
    if (d.kind === "layer") {
      if (d.mode === "resize") onResizeLayer(d.key, d.ow + pxToTenthsX(dx, stage.width));
      else onMoveLayer(d.key, d.ox + pxToTenthsX(dx, stage.width), d.oy + pxToTenthsY(dy, stage.height));
    } else if (fit.current) {
      onMoveNode(d.key, d.ox + diagramDelta(dx, stage.width, fit.current), d.oy + diagramDelta(dy, stage.width, fit.current));
    }
  }
  function end() {
    drag.current = null;
  }
  function keys(event, box) {
    if (disabled || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const sign = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (box.kind === "layer") {
      const layer = layerOf(box.key);
      if (!layer) return;
      const step = event.shiftKey ? MOVE_BIG : MOVE;
      if (event.altKey) onResizeLayer(box.key, layer.w + sign[0] * step);
      else onMoveLayer(box.key, layer.x + sign[0] * step, layer.y + sign[1] * step);
    } else {
      const node = nodeOf(box.key);
      if (!node) return;
      const step = event.shiftKey ? NODE_STEP_BIG : NODE_STEP;
      onMoveNode(box.key, node.x + sign[0] * step, node.y + sign[1] * step);
    }
  }
  // Double-clicking empty stage adds a box at that spot, when the scene has a diagram.
  function addHere(event) {
    if (event.target !== event.currentTarget || disabled || !diagram || !fit.current) return;
    const spot = toDiagramPoint(toStagePoint(event.clientX, event.clientY, stageRect.current), fit.current);
    if (spot) onAddNode(spot);
  }

  // Back to front: layers behind the diagram, the diagram's boxes, then the layers in front, so a click lands on what is on top.
  const rank = (box) => (box.kind === "node" ? 1 : layerOf(box.key)?.behind ? 0 : 2);
  const ordered = [...boxes].sort((a, b) => rank(a) - rank(b));
  const chosen = selected && boxes.find((box) => box.kind === selected.kind && box.key === selected.key);
  return (
    <div className="so" data-testid="stage-overlay" onPointerDown={(event) => event.target === event.currentTarget && onSelect(null)} onDoubleClick={addHere}>
      {ordered.map((box) => {
        const isSelected = Boolean(selected && selected.kind === box.kind && selected.key === box.key);
        return (
          <div
            key={`${box.kind}:${box.key}`}
            className="so-box"
            data-kind={box.kind}
            data-selected={isSelected ? "true" : "false"}
            data-testid={`so-${box.kind}-${box.key}`}
            style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
            tabIndex={0}
            role="button"
            aria-label={`${describe(box, scene, diagram)}. Arrow keys move it${box.kind === "layer" ? ", Alt with an arrow key resizes it" : ""}.`}
            onPointerDown={(event) => begin(event, box)}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
            onKeyDown={(event) => keys(event, box)}
            onFocus={() => !isSelected && onSelect({ kind: box.kind, key: box.key })}
          >
            {isSelected && box.kind === "layer" && !disabled ? <span className="so-handle" data-testid="so-handle" onPointerDown={(event) => begin(event, box, "resize")} onPointerMove={move} onPointerUp={end} onPointerCancel={end} aria-hidden="true" /> : null}
          </div>
        );
      })}
      {chosen ? <span className="so-sr" role="status">{describe(chosen, scene, diagram)} selected</span> : null}
    </div>
  );
}
