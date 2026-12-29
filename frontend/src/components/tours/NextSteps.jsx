import { useMemo } from "react";
import { Link } from "react-router-dom";
import { suggestHighlights } from "../../lib/autohighlights.js";
import { findCuts } from "../../lib/pauses.js";
import { highlightAllInScene } from "../../lib/highlightAll.js";
import { addHighlight } from "../../lib/playback.js";
import { playWindow } from "../../lib/timeline.js";
import AgentPanel from "../agents/AgentPanel.jsx";
import CameraPanel from "./CameraPanel.jsx";
import EffectsPanel from "./EffectsPanel.jsx";
import TransitionPanel from "./TransitionPanel.jsx";
import StylePanel from "./StylePanel.jsx";
import DesignPanel from "./DesignPanel.jsx";
import VoicePanel from "./VoicePanel.jsx";
import { TOUR_LIMITS } from "../../../../shared/tour-schema.js";

const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`;

/**
 * The panel beside the stage: what to do next with the selected scene. Each card is a step that
 * the scene is ready for, with the button that does it. Everything it applies goes through the
 * tour's own edit (so Undo works), and nothing changes until a button is pressed.
 */
export default function NextSteps({ tourId, repositoryId, content, scene, diagram, words, wordsStatus, edit, disabled }) {
  const window = scene ? playWindow(scene) : null;
  const ideas = useMemo(() => {
    if (!scene || !diagram || words.length === 0) return [];
    return suggestHighlights(words, diagram.content.nodes, { startMs: window.start, endMs: window.end }).filter((idea) => !(scene.highlights ?? []).some((item) => Math.abs(item.at_ms - idea.at_ms) < 400));
  }, [scene, diagram, words, window?.start, window?.end]);
  const found = useMemo(() => (scene && words.length > 0 ? findCuts(words, { startMs: window.start, endMs: window.end }) : null), [scene, words, window?.start, window?.end]);
  const change = (apply, group) => edit((content) => ({ ...content, scenes: content.scenes.map((item) => (item.key === scene.key ? apply(item) : item)) }), group);
  const sceneLink = `/tours/${tourId}/scenes/${scene?.key}`;

  const cards = [];
  if (scene) {
    if (!scene.diagram_id || !diagram) {
      cards.push({ id: "diagram", title: "Choose a diagram", text: "A scene explains one diagram. Pick one from your library or draw a new one.", action: <Link to={sceneLink} className="auth-button auth-button--ghost">Choose a diagram</Link> });
    } else if (!scene.recording) {
      cards.push({ id: "record", title: "Record this scene", text: "Confirm the diagram, then talk through it. Your pointer and pen are recorded too.", action: <Link to={sceneLink} className="auth-button auth-button--primary">Record this scene</Link> });
    } else if (wordsStatus === "none") {
      cards.push({ id: "transcript", title: "Write the transcript", text: "The transcript is written a little after you save a recording. It unlocks captions, highlight suggestions and cutting pauses.", action: <Link to={sceneLink} className="auth-button auth-button--ghost">Open the transcript</Link> });
    } else if (wordsStatus === "loading") {
      cards.push({ id: "loading", title: "Reading the transcript", text: "One moment.", action: null });
    }
    if (diagram && (diagram.content?.nodes ?? []).length > 0) {
      const have = (scene.highlights ?? []).length;
      cards.push({
        id: "highlight-all",
        title: "Highlight every box in order",
        text: `Lights each box and the line into it, one after another over the whole scene, then the whole diagram.${have > 0 ? ` This replaces the ${have} ${have === 1 ? "highlight" : "highlights"} the scene has now. Undo brings them back.` : ""}`,
        action: (
          <button type="button" className="auth-button auth-button--primary" disabled={disabled} onClick={() => change((item) => highlightAllInScene(item, diagram.content))} data-testid="highlight-all">
            Highlight everything
          </button>
        ),
      });
    }
    if (words.length > 0 && diagram) {
      cards.push({
        id: "highlights",
        title: "Highlight what you name",
        text: ideas.length > 0 ? `You name a part of the diagram in ${ideas.length} ${ideas.length === 1 ? "place" : "places"} that has no highlight yet: ${ideas.map((idea) => idea.heard).join(", ")}.` : "Every part you name already has a highlight, or none of the diagram's names are spoken.",
        action: ideas.length > 0 ? (
          <button
            type="button"
            className="auth-button auth-button--primary"
            disabled={disabled}
            onClick={() =>
              change((item) => {
                let next = item.highlights ?? [];
                for (const idea of ideas) if (next.length < TOUR_LIMITS.maxHighlightsPerScene) next = addHighlight(next, { at_ms: idea.at_ms, nodes: idea.nodes, edges: idea.edges });
                return { ...item, highlights: next };
              })
            }
          >
            Add {ideas.length} {ideas.length === 1 ? "highlight" : "highlights"}
          </button>
        ) : null,
      });
    }
    if (found) {
      const current = scene.cuts ?? [];
      cards.push({
        id: "cuts",
        title: "Cut the pauses",
        text: current.length > 0 ? `Skipping ${current.length} ${current.length === 1 ? "part" : "parts"} now.` : found.cuts.length > 0 ? `Skips ${found.pauses} ${found.pauses === 1 ? "silence" : "silences"} and ${found.fillers} filler ${found.fillers === 1 ? "word" : "words"}, ${seconds(found.savedMs)} in all. The recording is not changed.` : "No long silences or filler words were found.",
        action:
          current.length > 0 ? (
            <button type="button" className="auth-button auth-button--ghost" disabled={disabled} onClick={() => change(({ cuts: _cuts, ...item }) => item)}>
              Put the parts back
            </button>
          ) : found.cuts.length > 0 ? (
            <button type="button" className="auth-button auth-button--primary" disabled={disabled} onClick={() => change((item) => ({ ...item, cuts: found.cuts }))}>
              Skip these parts
            </button>
          ) : null,
      });
    }
  }

  return (
    <div className="next-steps" data-testid="next-steps">
      <h2>Next steps</h2>
      {!scene ? <p className="acct-note">Add a scene to get suggestions.</p> : <p className="acct-note">For scene: {scene.title || "Untitled scene"}</p>}
      <ul className="next-steps__cards">
        {cards.map((card) => (
          <li key={card.id} className="next-card" data-testid={`next-${card.id}`}>
            <strong>{card.title}</strong>
            <span>{card.text}</span>
            {card.action}
          </li>
        ))}
        {scene && cards.length === 0 ? <li className="next-card"><span>This scene is ready.</span></li> : null}
      </ul>
      {scene ? <VoicePanel key={scene.key} tourId={tourId} scene={scene} onScene={change} disabled={disabled} /> : null}
      {scene && content ? <DesignPanel key={`design-${scene.key}`} tourId={tourId} content={content} scene={scene} onScene={change} disabled={disabled} /> : null}
      {scene ? <CameraPanel key={`camera-${scene.key}`} scene={scene} change={change} disabled={disabled} /> : null}
      {content ? <StylePanel content={content} edit={edit} disabled={disabled} /> : null}
      {content ? <TransitionPanel content={content} edit={edit} disabled={disabled} /> : null}
      {content ? <EffectsPanel content={content} edit={edit} disabled={disabled} /> : null}
      {repositoryId ? <AgentPanel repositoryId={repositoryId} folded /> : null}
    </div>
  );
}
