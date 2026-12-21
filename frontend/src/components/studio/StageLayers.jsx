import { useRef, useState } from "react";
import { isBehind, layerVisible , SHAPE_STYLE } from "../../lib/layers.js";
import { driftStyle, layerMotion, motionStyle, revealedText } from "../../lib/motion.js";

const MOVE_STEP = 100; // one percent of the stage
/**
 * The pictures and text laid over a scene's diagram. In the player they just show at their times.
 * On the studio's stage (`editable`) every layer is drawn, one that is off at the playhead is
 * faded, and a layer can be dragged, resized from its corner, and moved with the arrow keys.
 * Positions are tenths of a percent of the stage, so they look the same at any size.
 */
export default function StageLayers({ layers: all = [], where = "all", urls, ms = null, from = 0, to = Infinity, still = false, settled = false, editable = false, selectedKey = null, onSelect, onMove, onResize }) {
  const box = useRef(null);
  const [drag, setDrag] = useState(null);
  // `where` picks the layers drawn under the diagram ("behind"), over it ("front"), or all of them (the editing canvas).
  const layers = where === "all" ? all : all.filter((layer) => isBehind(layer) === (where === "behind"));
  if (layers.length === 0) return null;

  function start(event, layer, mode) {
    if (!editable || event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    onSelect?.(layer.key);
    setDrag({ key: layer.key, mode, startX: event.clientX, startY: event.clientY, x: layer.x, y: layer.y, w: layer.w, moved: false });
  }
  function move(event) {
    if (!drag) return;
    const rect = box.current.getBoundingClientRect();
    const dx = ((event.clientX - drag.startX) / rect.width) * 10000;
    const dy = ((event.clientY - drag.startY) / rect.height) * 10000;
    setDrag({ ...drag, moved: drag.moved || Math.abs(event.clientX - drag.startX) + Math.abs(event.clientY - drag.startY) > 3, nx: drag.x + dx, ny: drag.y + dy, nw: drag.w + dx });
  }
  function end() {
    if (!drag) return;
    const done = drag;
    setDrag(null);
    if (!done.moved) return;
    if (done.mode === "resize") onResize?.(done.key, done.nw ?? done.w);
    else onMove?.(done.key, done.nx ?? done.x, done.ny ?? done.y);
  }
  function keys(event, layer) {
    if (!editable || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const step = event.shiftKey ? MOVE_STEP * 5 : MOVE_STEP;
    const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
    const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
    if (event.altKey) onResize?.(layer.key, layer.w + dx);
    else onMove?.(layer.key, layer.x + dx, layer.y + dy);
  }

  return (
    <div className={`layers${where === "behind" ? " layers--behind" : ""}`} ref={box} data-testid={where === "behind" ? "layers-behind" : "layers"} data-editable={editable ? "true" : "false"}>
      {layers.map((layer) => {
        const shown = still || layerVisible(layer, ms ?? 0);
        if (!editable && !shown) return null;
        const live = drag && drag.key === layer.key && drag.moved ? drag : null;
        const x = live && live.mode === "move" ? live.nx : layer.x;
        const y = live && live.mode === "move" ? live.ny : layer.y;
        const w = live && live.mode === "resize" ? Math.max(live.nw, 100) : layer.w;
        const picture = layer.kind === "image" ? urls?.get(layer.asset) : null;
        // Motion plays in the player, the monitor and the export. The editing canvas keeps layers still so they can be dragged.
        const look = !editable && !still && !settled && layer.animate ? layerMotion(layer, ms ?? 0, layer.start_ms ?? from, layer.end_ms ?? to) : null;
        const moved = look ? motionStyle(look) : {};
        const baseOpacity = (layer.opacity ?? 100) / 100;
        return (
          <div
            key={layer.key}
            className="layer"
            data-kind={layer.kind}
            data-align={layer.kind === "text" ? layer.align ?? "left" : undefined}
            data-shape={layer.kind === "shape" ? layer.shape : undefined}
            data-fill={layer.kind === "shape" ? layer.fill : undefined}
            data-testid={`layer-${layer.key}`}
            data-selected={selectedKey === layer.key ? "true" : "false"}
            data-off={editable && !shown ? "true" : "false"}
            data-behind={isBehind(layer) ? "true" : undefined}
            style={{ left: `${x / 100}%`, top: `${y / 100}%`, width: `${w / 100}%`, ...(layer.kind === "shape" ? { height: `${layer.h / 100}%` } : {}), ...moved, opacity: baseOpacity * (moved.opacity ?? 1) }}
            tabIndex={editable ? 0 : undefined}
            role={editable ? "button" : undefined}
            aria-label={editable ? `${layer.kind === "image" ? "Picture" : layer.kind === "shape" ? "Shape" : "Text"}: ${layer.kind === "image" ? layer.alt || "no description" : layer.kind === "shape" ? `${layer.shape} in ${layer.fill}` : layer.text}. Arrow keys move it, Alt with an arrow key resizes it.` : undefined}
            onPointerDown={(event) => start(event, layer, "move")}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={() => setDrag(null)}
            onKeyDown={(event) => keys(event, layer)}
            onClick={(event) => {
              event.stopPropagation();
              if (editable) onSelect?.(layer.key);
            }}
          >
            {layer.kind === "image" ? (
              picture?.status === "ready" ? (
                <>
                  <img src={picture.url} alt={editable ? "" : layer.alt || ""} draggable={false} style={driftStyle(look)} />
                  {layer.heat ? (
                    <>
                      <span className="layer__heat" aria-hidden="true" style={{ left: `${layer.heat.x}%`, top: `${layer.heat.y}%`, width: `${layer.heat.r * 2}%` }} />
                      <span className="layer__heat-tag">Illustrative overlay</span>
                    </>
                  ) : null}
                </>
              ) : (
                <span className="layer__placeholder">{picture?.status === "error" ? "Picture unavailable" : "Loading…"}</span>
              )
            ) : layer.kind === "shape" ? (
              <span className="layer__shape" aria-hidden="true" style={SHAPE_STYLE[layer.shape]} />
            ) : layer.kind === "result" ? (
              <div className="layer__block layer__block--result">
                <div className="layer__block-head"><strong>{layer.heading}</strong>{layer.badge ? <span className="layer__badge">{layer.badge}</span> : null}</div>
                {(layer.rows ?? []).map((row, i) => (
                  <div key={i} className="layer__row">
                    <div className="layer__row-text"><span>{row.label}</span><b>{row.text}</b></div>
                    <div className="layer__bar"><span style={{ width: `${Math.min(Math.max(row.value, 0), 100)}%` }} /></div>
                  </div>
                ))}
                {layer.note ? <p className="layer__note">{layer.note}</p> : null}
              </div>
            ) : layer.kind === "steps" ? (
              <div className="layer__block layer__block--steps" style={{ gridTemplateColumns: `repeat(${Math.min(Math.max(layer.columns ?? Math.min((layer.items ?? []).length, 4), 2), 4)}, minmax(0, 1fr))` }}>
                {(layer.items ?? []).map((item, i) => (
                  <div key={i} className="layer__step"><small>STEP {String(i + 1).padStart(2, "0")}</small><strong>{item.label}</strong>{item.detail ? <span>{item.detail}</span> : null}</div>
                ))}
              </div>
            ) : layer.kind === "stats" ? (
              <div className="layer__block layer__block--stats">
                {(layer.items ?? []).map((item, i) => (
                  <div key={i} className="layer__stat"><b>{item.value}</b><small>{item.label}</small></div>
                ))}
              </div>
            ) : (
              <span className="layer__text" data-style={layer.style} data-size={layer.size} style={driftStyle(look)}>
                {look && layer.animate?.text ? (
                  <>
                    {revealedText(layer.text, look.reveal, layer.animate.text)}
                    <span style={{ visibility: "hidden" }}>{layer.text.slice(revealedText(layer.text, look.reveal, layer.animate.text).length)}</span>
                  </>
                ) : (
                  layer.text
                )}
              </span>
            )}
            {editable && selectedKey === layer.key ? (
              <span className="layer__handle" data-testid="layer-handle" onPointerDown={(event) => start(event, layer, "resize")} onPointerMove={move} onPointerUp={end} aria-hidden="true" />
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
