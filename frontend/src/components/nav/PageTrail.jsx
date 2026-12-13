import { Link, useLocation } from "react-router-dom";
import { returnFrom, returnLabel } from "../../lib/nav.js";

/**
 * Where you are, and the way back. `items` is the trail from the top down: [{ label, to }], the last one is this page and has no
 * link. When the page was opened from another page (`?from=`), a clear "Back to ..." button leads straight back there, so a
 * person who went from a scene to its diagram returns to the same scene, and the other way round.
 */
export default function PageTrail({ items, fallback = null }) {
  const { search } = useLocation();
  const from = returnFrom(search);
  const back = from ? { to: from, label: returnLabel(from) } : fallback;
  return (
    <div className="trail" data-testid="trail">
      {back ? (
        <Link to={back.to} className="trail__back" data-testid="trail-back">
          {back.label}
        </Link>
      ) : null}
      <nav aria-label="You are here">
        <ol className="trail__list">
          {items.map((item, index) => (
            <li key={`${index}-${item.label}`}>
              {item.to && index < items.length - 1 ? <Link to={item.to}>{item.label}</Link> : <span aria-current={index === items.length - 1 ? "page" : undefined}>{item.label}</span>}
            </li>
          ))}
        </ol>
      </nav>
    </div>
  );
}