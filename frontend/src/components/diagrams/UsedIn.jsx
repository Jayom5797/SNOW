import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { backend } from "../../lib/backend.js";
import { sceneAddress, stripReturn, withReturn } from "../../lib/nav.js";

/** The scenes that use a diagram, each with a link into the studio on that scene that comes back here. */
export default function UsedIn({ diagramId, count }) {
  const { pathname, search } = useLocation();
  const [state, setState] = useState({ status: "loading", rows: [] });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let stale = false;
    setState({ status: "loading", rows: [] });
    backend.rpc("diagram_scenes", { p_diagram_id: diagramId }).then(({ data, error }) => {
      if (stale) return;
      setState(error ? { status: "error", rows: [] } : { status: "ready", rows: data ?? [] });
    });
    return () => {
      stale = true;
    };
  }, [diagramId, count, attempt]);
  const here = stripReturn(`${pathname}${search}`);
  if (state.status === "loading") return <p className="acct-note" role="status">Looking for the scenes that use it...</p>;
  if (state.status === "error") {
    return (
      <p className="acct-note" role="alert">
        The scenes that use this diagram didn't load.{" "}
        <button type="button" className="acct-textbutton" onClick={() => setAttempt((value) => value + 1)}>
          Try again
        </button>
      </p>
    );
  }
  if (state.rows.length === 0) return <p className="acct-note" data-testid="used-in-empty">No scene uses this diagram yet. Open a video in the studio and choose it there.</p>;
  return (
    <section className="used-in" aria-labelledby="used-in-title" data-testid="used-in">
      <h2 id="used-in-title">Used in</h2>
      <ul>
        {state.rows.map((row) => (
          <li key={`${row.tour_id}-${row.scene_key}`}>
            <Link to={withReturn(sceneAddress(row.tour_id, row.scene_key), here)} data-testid="used-in-link">
              {row.tour_title}, scene {row.scene_number}: {row.scene_title || "Untitled scene"}
            </Link>
            <span className="acct-note"> Open in the studio</span>
          </li>
        ))}
      </ul>
    </section>
  );
}