// Draws a diagram with a person's face on top of it, in the layout the creator chose:
//   corner  "top-left" | "top-right" | "bottom-left" | "bottom-right" | "side"
//   shape   "round" | "rounded" | "rectangle"
//   size    "small" | "medium" | "large"
//   mirror  flips the picture left to right
//   x, y, w the frame placed by hand (tenths of a percent of the stage); then corner and size are not used
//   look    brightness, contrast and colour of the picture
// The layout is only styling. The recording is not changed, so the layout can change later.
//
// With `onFace` the frame can be changed right on the picture: drag it to move it, drag its corner to make it bigger or smaller,
// or use the keyboard (arrow keys move it, Alt with an arrow key resizes it, Home puts it back in its corner).
// `onFace(patch)` is called with the new layout fields, and `onFace(null)` asks for the preset corner again.
import { useRef, useState } from "react";
import { boxFromRects, isFree, placeFace, resizeFace } from "../../lib/face.js";
import { faceFilterFor, lightLayers } from "../../lib/light.js";

const STEP = 100; // a tenth of a percent of the stage times 100: one percent per arrow key press

export default function PresenterFrame({ layout, face = null, onFace = null, camera = null, children }) {
  const stage = useRef(null);
  const frame = useRef(null);
  const [drag, setDrag] = useState(null);
  const free = isFree(layout);
  const side = layout.corner === "side" && !free;
  const editable = Boolean(onFace) && Boolean(face);

  const ratio = () => {
    const box = stage.current?.getBoundingClientRect();
    return box && box.height ? box.width / box.height : 16 / 9;
  };
  // A frame in a corner becomes a free one exactly where it is on screen, so nothing jumps when it is first touched.
  const current = () => {
    if (free) return layout;
    const f = frame.current?.getBoundingClientRect();
    const s = stage.current?.getBoundingClientRect();
    return f && s ? placeFace(layout, boxFromRects(f, s), ratio()) : placeFace(layout, {}, ratio());
  };

  function begin(event, mode) {
    if (!editable || event.button > 0) return;
    event.preventDefault();
    event.stopPropagation();
    const start = current();
    const s = stage.current.getBoundingClientRect();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setDrag({ mode, id: event.pointerId, startX: event.clientX, startY: event.clientY, start, width: s.width, height: s.height });
  }
  function move(event) {
    if (!drag || event.pointerId !== drag.id) return;
    const dx = ((event.clientX - drag.startX) / drag.width) * 10000;
    const dy = ((event.clientY - drag.startY) / drag.height) * 10000;
    const next = drag.mode === "move" ? placeFace(layout, { x: drag.start.x + dx, y: drag.start.y + dy, w: drag.start.w }, ratio()) : resizeFace({ ...layout, ...drag.start }, drag.start.w + dx, ratio());
    onFace({ x: next.x, y: next.y, w: next.w });
  }
  function end(event) {
    if (drag && event.pointerId === drag.id) setDrag(null);
  }
  function keys(event) {
    if (!editable) return;
    if (event.key === "Home") {
      event.preventDefault();
      onFace(null);
      return;
    }
    const delta = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] }[event.key];
    if (!delta) return;
    event.preventDefault();
    const here = current();
    const next = event.altKey ? resizeFace(here, here.w + delta[0] + delta[1], ratio()) : placeFace(here, { x: here.x + delta[0], y: here.y + delta[1], w: here.w }, ratio());
    onFace({ x: next.x, y: next.y, w: next.w });
  }

  const filter = faceFilterFor(layout);
  const overlays = lightLayers(layout);
  const style = {
    ...(filter ? { "--face-filter": filter } : {}),
    ...(free ? { left: `${layout.x / 100}%`, top: `${layout.y / 100}%`, width: `${layout.w / 100}%`, right: "auto", bottom: "auto", minWidth: 0, margin: 0 } : {}),
  };

  return (
    <div ref={stage} className={`stage ${side && face ? "stage--side" : "stage--overlay"}`}>
      <div className="stage__diagram" data-camera={camera ? "" : undefined}>
        {camera ? (
          <div className="stage__camera" style={camera} data-testid="stage-camera">
            {children}
          </div>
        ) : (
          children
        )}
      </div>
      {face ? (
        <div
          ref={frame}
          className={`stage__face stage__face--${layout.shape} stage__face--${layout.size} stage__face--${layout.corner}${free ? " stage__face--free" : ""}${editable ? " stage__face--editable" : ""}`}
          data-mirror={layout.mirror ? "true" : "false"}
          data-dragging={drag ? "true" : "false"}
          style={Object.keys(style).length ? style : undefined}
          {...(editable
            ? {
                role: "group",
                tabIndex: 0,
                "aria-label": "Your camera. Drag it to move it, drag its corner to change its size. With the keyboard, the arrow keys move it, Alt with an arrow key changes its size, and Home puts it back in its corner.",
                onPointerDown: (event) => begin(event, "move"),
                onPointerMove: move,
                onPointerUp: end,
                onPointerCancel: end,
                onKeyDown: keys,
              }
            : {})}
        >
          {face}
          {overlays.map((layer, index) => (
            <span key={index} className="stage__light" data-testid="face-light" aria-hidden="true" style={layer} />
          ))}
          {editable ? <span className="stage__face-handle" data-testid="face-handle" onPointerDown={(event) => begin(event, "resize")} onPointerMove={move} onPointerUp={end} onPointerCancel={end} aria-hidden="true" /> : null}
        </div>
      ) : null}
    </div>
  );
}
