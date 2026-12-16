import { lazy, Suspense, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { checkStoryboard, layersFor } from "../../../../shared/storyboard.js";
const LOOK_WORDS = { calm: "a calm", lively: "a lively", punchy: "a punchy" };
import useLayerImages from "../../hooks/useLayerImages.js";
import { apiFetchBlob } from "../../lib/api.js";
import { acceptStoryboard } from "../../lib/storyboard-accept.js";
import { proposalToDiagram } from "../../lib/proposal.js";
import StageLayers from "../studio/StageLayers.jsx";
import DiagramPreview from "../tours/DiagramPreview.jsx";

const LAYOUT_NAME = { title: "Title", statement: "Statement", diagram: "Diagram", picture: "Picture", code: "Code", end: "End card", result: "Result", steps: "Steps", stats: "Figures" };
const CodeSteps = lazy(() => import("../tours/CodeSteps.jsx"));
const repoId = (path) => `repo:${path}`;

// One scene as a small picture of the stage, drawn the same way the player draws it.
function SceneThumb({ scene, index, urls }) {
  const converted = useMemo(() => (scene.layout === "diagram" ? proposalToDiagram(scene.diagram) : null), [scene]);
  const layers = useMemo(() => layersFor(scene, repoId).map((layer, i) => ({ key: `layer-${i + 1}`, ...layer })), [scene]);
  return (
    <li className="sb-scene" data-testid="storyboard-scene" data-layout={scene.layout}>
      <div className="sb-thumb" role="img" aria-label={`Scene ${index + 1}, ${LAYOUT_NAME[scene.layout]}: ${scene.lines.join(". ")}`}>
        {converted?.ok ? <DiagramPreview diagram={converted.content} label={converted.name} quiet /> : null}
        {scene.layout === "code" && scene.code_steps?.length ? (
          <Suspense fallback={null}>
            <CodeSteps steps={scene.code_steps} ms={0} durationMs={scene.seconds * 1000} />
          </Suspense>
        ) : null}
        <StageLayers layers={layers} urls={urls} still />
      </div>
      <p className="sb-scene__meta">
        <strong>
          {index + 1}. {LAYOUT_NAME[scene.layout]}
        </strong>{" "}
        <span>{scene.seconds} s</span>
      </p>
      <ul className="sb-scene__lines">
        {scene.lines.map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ul>
      {scene.narration ? <p className="sb-scene__say"><span>Says</span> {scene.narration}</p> : null}
      {scene.layout === "code" && scene.code?.length ? (
        <ul className="sb-scene__refs">
          {scene.code.map((step, i) => (
            <li key={i}>
              <code>
                {step.path} {step.from}-{step.to}
              </code>
            </li>
          ))}
        </ul>
      ) : null}
      {scene.layout === "diagram" && scene.diagram ? (
        <ul className="sb-scene__refs">
          {scene.diagram.nodes.map((node) => (
            <li key={node.id}>
              {node.label}:{" "}
              {node.references.map((reference) => (
                <code key={`${reference.path}-${reference.start_line}`}>
                  {reference.path} {reference.start_line}-{reference.end_line}
                </code>
              ))}
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

// A repository picture, fetched with the session token into a temporary address for the preview.
const repoPicture = (snapshotId) => async (id) => {
  const answer = await apiFetchBlob(`/api/snapshots/${snapshotId}/image?path=${encodeURIComponent(id.slice(5))}`);
  if (!answer.ok) return { ok: false, message: answer.error };
  const url = URL.createObjectURL(answer.blob);
  return { ok: true, url, release: () => URL.revokeObjectURL(url) };
};
/** A suggested video: its scenes at a glance, and a button that turns it into a tour you can edit. */
export default function StoryboardSuggestion({ suggestion, run, onDecide, onAccepted, askBeforeRejecting = null }) {
  const checked = useMemo(() => checkStoryboard(suggestion.proposal), [suggestion.proposal]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [tourId, setTourId] = useState(null);
  const [note, setNote] = useState("");
  const pictureIds = useMemo(() => (checked.ok ? [...new Set(checked.storyboard.scenes.filter((scene) => scene.picture).map((scene) => repoId(scene.picture.path)))] : []), [checked]);
  const urls = useLayerImages(pictureIds, repoPicture(run?.snapshot_id));
  const pending = suggestion.status === "pending";
  const total = checked.ok ? checked.storyboard.scenes.reduce((sum, scene) => sum + scene.seconds, 0) : 0;

  async function accept() {
    setBusy(true);
    setMessage("");
    setNote("");
    const result = await acceptStoryboard(run, suggestion.proposal);
    if (result.tourId) setTourId(result.tourId);
    if (!result.ok) {
      setBusy(false);
      return setMessage(result.message);
    }
    if (result.warning) setNote(result.warning);
    onAccepted?.(result.tourId);
    const decided = await onDecide(suggestion.id, "accepted");
    setBusy(false);
    if (!decided) setMessage("The tour was created, but this suggestion couldn't be marked as accepted. Reload the page.");
    return undefined;
  }
  async function reject() {
    setBusy(true);
    setMessage("");
    const decided = await onDecide(suggestion.id, "rejected");
    setBusy(false);
    if (!decided) setMessage("That couldn't be saved. Check your connection and try again.");
  }

  return (
    <li className="suggestion suggestion--storyboard" data-testid="suggestion" data-kind="storyboard" data-status={suggestion.status}>
      <h3>{suggestion.title}</h3>
      {checked.ok ? (
        <>
          <p className="acct-note">
            {checked.storyboard.scenes.length} scenes, {total} seconds, {LOOK_WORDS[checked.storyboard.look]} look. Nothing is added to your account until you accept it. Accepting makes a private tour with one scene per card. Each scene plays for the time shown, and you can record your voice over any of them.
          </p>
          <ol className="sb-scenes">
            {checked.storyboard.scenes.map((scene, index) => (
              <SceneThumb key={index} scene={scene} index={index} urls={urls} />
            ))}
          </ol>
        </>
      ) : (
        <p className="auth-message auth-message--error" role="alert">
          This suggestion can't be shown.
        </p>
      )}
      {pending ? (
        <div className="scene-row__actions">
          <button type="button" className="auth-button auth-button--primary" onClick={accept} disabled={busy || !checked.ok}>
            {busy ? "Creating the tour..." : "Make this a tour"}
          </button>
          <button type="button" className="auth-button auth-button--ghost" onClick={() => (askBeforeRejecting ? askBeforeRejecting(reject) : reject())} disabled={busy}>
            Reject
          </button>
        </div>
      ) : (
        <p role="status" data-testid="decision">
          {suggestion.status === "accepted" ? "Made into a tour." : "Rejected."} {tourId ? <Link to={`/tours/${tourId}`}>Open the tour</Link> : suggestion.status === "accepted" ? <Link to="/tours">See your tours</Link> : null}
        </p>
      )}
      {note ? <p className="acct-note" role="status" data-testid="storyboard-note">{note}</p> : null}
      {message ? (
        <p className="auth-message auth-message--error" role="alert">
          {message}
          {tourId ? (
            <>
              {" "}
              <Link to={`/tours/${tourId}`}>Open the tour</Link>
            </>
          ) : null}
        </p>
      ) : null}
    </li>
  );
}
