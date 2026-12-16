import { useEffect, useRef, useState } from "react";
import { CodeView } from "@snow/video/src/CodeView.tsx";

// The scene's code steps, drawn by the same component as the exported video (the video package's CodeView). It fills its box: the box
// is measured, and the code is laid out at that size.
export default function CodeSteps({ steps, ms, durationMs }) {
  const box = useRef(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const element = box.current;
    if (!element) return undefined;
    const measure = () => setSize({ width: Math.round(element.clientWidth), height: Math.round(element.clientHeight) });
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(element);
    return () => watcher.disconnect();
  }, []);
  return (
    <div ref={box} style={{ position: "absolute", inset: 0 }} data-testid="code-steps" role="img" aria-label={`Code: ${steps.map((step) => step.path).join(", ")}`}>
      {size.width > 0 ? <CodeView steps={steps} ms={ms} durationMs={durationMs} width={size.width} height={size.height} /> : null}
    </div>
  );
}
