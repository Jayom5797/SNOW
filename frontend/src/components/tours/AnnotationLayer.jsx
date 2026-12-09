import { annotationsAt } from "../../lib/annotations.js";

// Draws the presenter's pointer, click ripples and pen strokes over a diagram, as they were at
// `ms` in the recording. It sits on top of the diagram, takes no clicks, and is hidden from
// assistive technology: it only repeats what the narration already says.
export default function AnnotationLayer({ events, ms }) {
  if (!events || events.length === 0) return null;
  const { pointer, clicks, strokes } = annotationsAt(events, ms);
  return (
    <div className="annotations" aria-hidden="true" data-testid="annotations">
      <svg className="annotations__strokes" viewBox="0 0 1 1" preserveAspectRatio="none">
        {strokes.map((stroke, index) => (
          <polyline key={index} points={stroke.points.map((point) => `${point.x},${point.y}`).join(" ")} fill="none" stroke={stroke.color} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" opacity={1 - stroke.fade} data-testid="stroke" />
        ))}
      </svg>
      {clicks.map((click, index) => (
        <span key={index} className="annotations__click" data-testid="click" style={{ left: `${click.x * 100}%`, top: `${click.y * 100}%`, opacity: 1 - click.progress, transform: `translate(-50%, -50%) scale(${0.4 + click.progress * 1.6})` }} />
      ))}
      {pointer ? <span className="annotations__pointer" data-testid="pointer" style={{ left: `${pointer.x * 100}%`, top: `${pointer.y * 100}%` }} /> : null}
    </div>
  );
}
