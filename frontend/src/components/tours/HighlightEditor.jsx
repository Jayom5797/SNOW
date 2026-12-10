import { useState } from "react";
import { suggestHighlights } from "../../lib/autohighlights.js";
import { TOUR_LIMITS } from "../../../../shared/tour-schema.js";
import { addHighlight, parseClock, removeHighlight } from "../../lib/playback.js";
import { formatClock } from "../../lib/recorder.js";

/**
 * Points the narration at the diagram: at a moment in the recording, some nodes and connections
 * stand out and the rest dims, until the next highlight. The creator plays the recording, and
 * adds a highlight at the current time (or types a time).
 */
export default function HighlightEditor({ diagram, highlights, positionMs, durationMs, onChange, words = [], window = {} }) {
  const [ideas, setIdeas] = useState(null);
  const [picked, setPicked] = useState([]);
  const [time, setTime] = useState("");
  const [nodes, setNodes] = useState([]);
  const [edges, setEdges] = useState([]);
  const [problem, setProblem] = useState("");
  const labelOf = (key) => diagram?.nodes.find((node) => node.key === key)?.label ?? key;

  const toggle = (list, setList, key) => setList(list.includes(key) ? list.filter((item) => item !== key) : [...list, key]);

  function submit(event) {
    event.preventDefault();
    const at = time.trim() === "" ? positionMs : parseClock(time);
    if (at === null) return setProblem("Type a time like 0:12 or 12.5, or leave it empty to use where the recording is now.");
    if (at > Math.max(durationMs, 0) + 500 || at > TOUR_LIMITS.maxSceneMs) return setProblem("That time is after the end of the recording.");
    if (nodes.length === 0 && edges.length === 0) return setProblem("Choose at least one part of the diagram to point at.");
    if (highlights.length >= TOUR_LIMITS.maxHighlightsPerScene && !highlights.some((item) => item.at_ms === at)) return setProblem(`A scene can have at most ${TOUR_LIMITS.maxHighlightsPerScene} highlights.`);
    onChange(addHighlight(highlights, { at_ms: Math.round(at), nodes, edges }));
    setNodes([]);
    setEdges([]);
    setTime("");
    setProblem("");
  }

  function suggest() {
    const found = suggestHighlights(words, diagram.nodes, window).filter((idea) => !highlights.some((item) => Math.abs(item.at_ms - idea.at_ms) < 400));
    setIdeas(found);
    setPicked(found.map((_, index) => index));
  }
  function addPicked() {
    let next = highlights;
    for (const index of picked) {
      if (next.length >= TOUR_LIMITS.maxHighlightsPerScene) break;
      const idea = ideas[index];
      next = addHighlight(next, { at_ms: idea.at_ms, nodes: idea.nodes, edges: idea.edges });
    }
    onChange(next);
    setIdeas(null);
    setPicked([]);
  }
  if (!diagram || diagram.nodes.length === 0) return <p className="acct-note">Add nodes to the diagram first, then you can point at them while the narration plays.</p>;

  return (
    <div className="highlights">
      <p className="acct-note">
        Play the recording above. When you start talking about part of the diagram, choose it here and add a highlight. It stays on until the next one.
      </p>
      {words.length > 0 ? (
        <div className="highlights__suggest" data-testid="suggest-highlights">
          <button type="button" className="auth-button auth-button--ghost" onClick={suggest}>
            Suggest highlights from what you said
          </button>
          {ideas !== null && ideas.length === 0 ? <p className="acct-note" role="status">No node names were found in the narration that aren't highlighted already. The names in the diagram need to be words you say.</p> : null}
          {ideas !== null && ideas.length > 0 ? (
            <>
              <p className="acct-note">These are guesses from the words in the transcript. Untick any that are wrong.</p>
              <ul className="tools-list" data-testid="highlight-ideas">
                {ideas.map((idea, index) => (
                  <li key={idea.at_ms}>
                    <label>
                      <input type="checkbox" checked={picked.includes(index)} onChange={() => setPicked(picked.includes(index) ? picked.filter((item) => item !== index) : [...picked, index])} />
                      <span>
                        {formatClock(idea.at_ms)}: {idea.nodes.map(labelOf).join(", ")} <span className="acct-note">(you said "{idea.heard}")</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              <div className="scene-row__actions">
                <button type="button" className="auth-button auth-button--primary" onClick={addPicked} disabled={picked.length === 0}>
                  Add {picked.length} {picked.length === 1 ? "highlight" : "highlights"}
                </button>
                <button type="button" className="auth-button auth-button--ghost" onClick={() => setIdeas(null)}>
                  Cancel
                </button>
              </div>
            </>
          ) : null}
        </div>
      ) : null}
      <form className="highlights__form" onSubmit={submit} noValidate>
        <div className="auth-field">
          <label htmlFor="highlight-time">At (minutes:seconds)</label>
          <div className="highlights__time">
            <input id="highlight-time" type="text" inputMode="decimal" value={time} onChange={(event) => { setTime(event.target.value); setProblem(""); }} placeholder={formatClock(positionMs)} autoComplete="off" />
            <button type="button" className="auth-button auth-button--ghost" onClick={() => setTime((positionMs / 1000).toFixed(1))}>
              Use the current time ({formatClock(positionMs)})
            </button>
          </div>
        </div>
        <fieldset>
          <legend>Nodes to point at</legend>
          {diagram.nodes.map((node) => (
            <label key={node.key} className="highlights__check">
              <input type="checkbox" checked={nodes.includes(node.key)} onChange={() => { toggle(nodes, setNodes, node.key); setProblem(""); }} /> {node.label}
            </label>
          ))}
        </fieldset>
        {diagram.edges.length > 0 ? (
          <fieldset>
            <legend>Connections to point at</legend>
            {diagram.edges.map((edge) => (
              <label key={edge.key} className="highlights__check">
                <input type="checkbox" checked={edges.includes(edge.key)} onChange={() => { toggle(edges, setEdges, edge.key); setProblem(""); }} /> {labelOf(edge.from)} to {labelOf(edge.to)}
                {edge.label ? ` (${edge.label})` : ""}
              </label>
            ))}
          </fieldset>
        ) : null}
        {problem ? (
          <p className="auth-message auth-message--error" role="alert">
            {problem}
          </p>
        ) : null}
        <button type="submit" className="auth-button auth-button--primary">
          Add highlight
        </button>
      </form>

      <h3>Highlights in this scene</h3>
      {highlights.length === 0 ? (
        <p className="acct-note">None yet. Without highlights the whole diagram is shown while the narration plays.</p>
      ) : (
        <ol className="highlights__list" data-testid="highlight-list">
          {highlights.map((highlight, index) => (
            <li key={`${highlight.at_ms}-${index}`}>
              <span className="highlights__at">{formatClock(highlight.at_ms)}</span>
              <span>
                {[...highlight.nodes.map(labelOf), ...highlight.edges.map((key) => { const edge = diagram.edges.find((item) => item.key === key); return edge ? `${labelOf(edge.from)} to ${labelOf(edge.to)}` : key; })].join(", ") || "Nothing"}
              </span>
              <button type="button" className="auth-button auth-button--ghost" onClick={() => onChange(removeHighlight(highlights, index))} aria-label={`Remove the highlight at ${formatClock(highlight.at_ms)}`}>
                Remove
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
