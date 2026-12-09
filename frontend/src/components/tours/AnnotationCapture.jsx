import { useEffect, useRef, useState } from "react";
import AnnotationLayer from "./AnnotationLayer.jsx";

/**
 * A transparent sheet over the diagram while recording. The mouse (or a finger or pen) moves the
 * pointer the viewers will see; a click shows a ripple; with the pen tool, dragging draws a
 * stroke. Everything is written to `recorder` with the time since the recording began, and shown
 * live so the presenter sees what viewers will see. It records nothing unless `recording` is true.
 * Pointing is a mouse and touch feature: there is no keyboard route, and none is needed, since
 * the recording is the same without it.
 */
export default function AnnotationCapture({ recorder, getElapsedMs, recording, tool, color }) {
  const sheet = useRef(null);
  const drawing = useRef(false);
  const [now, setNow] = useState(0);

  // Redraw the live view about 30 times a second while recording.
  useEffect(() => {
    if (!recording) return undefined;
    let frame;
    let last = 0;
    const tick = (time) => {
      if (time - last > 33) {
        last = time;
        setNow(getElapsedMs());
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [recording, getElapsedMs]);

  function where(event) {
    const box = sheet.current.getBoundingClientRect();
    return [(event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height];
  }
  const inside = ([x, y]) => x >= 0 && x <= 1 && y >= 0 && y <= 1;

  function onPointerMove(event) {
    if (!recording) return;
    const spot = where(event);
    if (!inside(spot)) return;
    const t = getElapsedMs();
    recorder.move(t, ...spot);
    if (drawing.current) recorder.extendStroke(t, ...spot);
  }
  function onPointerDown(event) {
    if (!recording) return;
    const spot = where(event);
    const t = getElapsedMs();
    if (tool === "pen") {
      // Keeps a stroke going when the pen leaves the diagram. It is a nicety: some devices refuse it.
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // Drawing works without it.
      }
      drawing.current = true;
      recorder.startStroke(t, color, ...spot);
    } else {
      recorder.click(t, ...spot);
    }
  }
  function onPointerUp() {
    if (drawing.current) recorder.endStroke();
    drawing.current = false;
  }

  return (
    <div
      ref={sheet}
      className={`capture${recording ? " capture--on" : ""}${tool === "pen" ? " capture--pen" : ""}`}
      data-testid="capture"
      onPointerMove={onPointerMove}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      {recording ? <AnnotationLayer events={recorder.peek()} ms={now} /> : null}
    </div>
  );
}
