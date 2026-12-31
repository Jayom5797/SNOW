import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { TOUR_LIMITS, emptyScene, nextKey, presenterFor } from "../../../shared/tour-schema.js";
import BrandMark from "../components/BrandMark.jsx";
import { AuthUnavailable } from "../components/auth/AuthLayout.jsx";
import StageWorkspace from "../components/studio/StageWorkspace.jsx";
import TourBoard from "../components/studio/TourBoard.jsx";
import FeedbackPanel from "../components/tours/FeedbackPanel.jsx";
import NextSteps from "../components/tours/NextSteps.jsx";
import PublishPanel from "../components/tours/PublishPanel.jsx";
import TourTimeline from "../components/tours/TourTimeline.jsx";
import UndoRedo from "../components/tours/UndoRedo.jsx";
import MoodGate from "../components/mood/MoodGate.jsx";
import { returnFrom, returnLabel, stripReturn, withReturn } from "../lib/nav.js";
import PlayAllModal from "../components/studio/PlayAllModal.jsx";
import ExportDialog from "../components/studio/ExportDialog.jsx";
import ChatPanel from "../components/chat/ChatPanel.jsx";
import useDiagrams, { describeDiagram } from "../hooks/useDiagrams.js";
import useDocumentTitle from "../hooks/useDocumentTitle.js";
import { useFeedbackPins } from "../hooks/useFeedback.js";
import useDraft from "../hooks/useDraft.js";
import useSession from "../hooks/useSession.js";
import useTimelineData from "../hooks/useTimelineData.js";
import useTranscriptWords from "../hooks/useTranscriptWords.js";
import { backend } from "../lib/backend.js";
import { activeHighlight, addHighlight } from "../lib/playback.js";
import { openCount } from "../lib/feedback.js";
import { moveClip } from "../lib/timeline.js";
import { SceneWorkflow } from "./SceneEditorPage.jsx";
import "../styles/studio.css";

const TIMELINE_KEY = "snow.studio.timeline";
const PANELS_KEY = "snow.studio.panel";
const BOARD_KEY = "snow.studio.board";
const MIN_TIMELINE = 190;
// The timeline never takes more than 340 px or 40% of the window, so the stage above it always has room.
const MAX_TIMELINE = 340;
const clampTimeline = (height) => Math.min(Math.max(height, MIN_TIMELINE), Math.max(MIN_TIMELINE, Math.min(MAX_TIMELINE, Math.round(window.innerHeight * 0.4))));
const PANEL_LIMITS = { left: { min: 200, max: 420, start: 232 }, dock: { min: 260, max: 520, start: 300 } };
const clampPanel = (name, width) => Math.round(Math.min(Math.max(width, PANEL_LIMITS[name].min), PANEL_LIMITS[name].max));
/** A column width that is dragged with the pointer or changed with the arrow keys, and remembered. */
function useColumnWidth(name) {
  const key = `${PANELS_KEY}.width.${name}`;
  const [width, setWidth] = useState(() => {
    const saved = Number(window.localStorage.getItem(key));
    return Number.isFinite(saved) && saved > 0 ? clampPanel(name, saved) : PANEL_LIMITS[name].start;
  });
  const remember = (value) => window.localStorage.setItem(key, String(value));
  function begin(event, direction) {
    // direction is 1 when the handle sits on the right edge of its column and -1 when on the left edge
    event.preventDefault();
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    const startX = event.clientX;
    const startWidth = width;
    let latest = width;
    const move = (e) => {
      latest = clampPanel(name, startWidth + direction * (e.clientX - startX));
      setWidth(latest);
    };
    const stop = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", stop);
      target.removeEventListener("pointercancel", stop);
      remember(latest);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", stop);
    target.addEventListener("pointercancel", stop);
  }
  function keys(event, direction) {
    const step = event.shiftKey ? 48 : 16;
    let next = null;
    if (event.key === "ArrowRight") next = width + direction * step;
    else if (event.key === "ArrowLeft") next = width - direction * step;
    else if (event.key === "Home") next = PANEL_LIMITS[name].start;
    if (next === null) return;
    event.preventDefault();
    const clamped = clampPanel(name, next);
    setWidth(clamped);
    remember(clamped);
  }
  return { width, begin, keys };
}
function ColumnHandle({ column, side, label, direction }) {
  const limits = PANEL_LIMITS[column.name];
  return (
    <div
      className={`studio-split studio-split--${side}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={limits.min}
      aria-valuemax={limits.max}
      aria-valuenow={column.width}
      tabIndex={0}
      data-testid={`split-${column.name}`}
      onPointerDown={(event) => column.begin(event, direction)}
      onKeyDown={(event) => column.keys(event, direction)}
    />
  );
}

const Icon = ({ children }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    {children}
  </svg>
);

function SaveBanner({ save, problems, onRetry, onReload }) {
  if (save === "conflict") {
    return (
      <div className="studio-banner save-status--bad" role="alert">
        <p>This tour was changed in another tab or window, so these edits can't be saved. Reload to see the latest version.</p>
        <button type="button" className="studio-btn" onClick={onReload}>
          Reload the tour
        </button>
      </div>
    );
  }
  if (save === "failed") {
    return (
      <div className="studio-banner save-status--bad" role="alert">
        <p>Your last change couldn't be saved. It is still on this page.</p>
        <button type="button" className="studio-btn" onClick={onRetry}>
          Try saving again
        </button>
      </div>
    );
  }
  if (save === "invalid") {
    return (
      <div className="studio-banner save-status--bad" role="alert">
        <p>This tour has a problem, so it isn't being saved: {problems.slice(0, 3).map((problem) => problem.message).join(" ")}</p>
      </div>
    );
  }
  return null;
}

const saveText = (save) => ({ saving: "Saving…", dirty: "Unsaved changes", failed: "Not saved", conflict: "Not saved", invalid: "Not saved" })[save] ?? "All changes saved";

// Using a card's own buttons must not choose the card: choosing it reshapes the card under the pointer, and the click is lost.
const fromActions = (event) => Boolean(event.target.closest?.(".scene-row__actions"));
function SceneRow({ tourId, scene, diagram, index, count, selected, active, onSelect, onRename, onMove, onDelete, inputRef }) {
  const [confirming, setConfirming] = useState(false);
  const label = scene.title || `Scene ${index + 1}`;
  return (
    <li className="scene-row" data-selected={selected ? "true" : "false"} aria-current={selected ? "true" : undefined} data-active={active ? "true" : "false"} onFocusCapture={(event) => !fromActions(event) && onSelect()} onClick={(event) => !fromActions(event) && onSelect()}>
      <span className="scene-row__number" aria-hidden="true">
        {index + 1}
      </span>
      <div className="scene-row__main">
        <label className="visually-hidden" htmlFor={`scene-title-${scene.key}`}>
          Title of scene {index + 1}
        </label>
        <input id={`scene-title-${scene.key}`} ref={inputRef} type="text" value={scene.title} maxLength={TOUR_LIMITS.titleLength} onChange={(event) => onRename(event.target.value)} autoComplete="off" />
        <span className="scene-row__meta">
          <span data-ok={scene.diagram_id && diagram ? "true" : "false"}>{scene.diagram_id ? (diagram ? `${diagram.name}, ${describeDiagram(diagram.content)}` : "Diagram not found") : "No diagram yet"}</span>
          <span data-ok={scene.recording ? "true" : "false"}>{scene.recording ? "recorded" : "no recording"}</span>
        </span>
      </div>
      <div className="scene-row__actions">
        <Link to={`/tours/${tourId}/scenes/${scene.key}`} className="studio-btn studio-btn--small" aria-label={`Choose the diagram of ${label}`}>
          Diagram
        </Link>
        <button type="button" className="studio-btn studio-btn--small" onClick={() => onMove(-1)} disabled={index === 0} aria-label={`Move ${label} up`}>
          ↑
        </button>
        <button type="button" className="studio-btn studio-btn--small" onClick={() => onMove(1)} disabled={index === count - 1} aria-label={`Move ${label} down`}>
          ↓
        </button>
        {confirming ? (
          <span className="scene-row__confirm" role="group" aria-label={`Delete ${label}`}>
            <button type="button" className="studio-btn studio-btn--small studio-btn--danger" onClick={onDelete}>
              Delete scene
            </button>
            <button type="button" className="studio-btn studio-btn--small" onClick={() => setConfirming(false)}>
              Keep it
            </button>
          </span>
        ) : (
          <button type="button" className="studio-btn studio-btn--small" onClick={() => setConfirming(true)} aria-label={`Delete ${label}`}>
            Delete
          </button>
        )}
      </div>
    </li>
  );
}

function Message({ children }) {
  return (
    <div className="studio-app studio-app--message">
      <div className="studio-message">{children}</div>
    </div>
  );
}

function Studio({ tourId, sceneKey }) {
  const navigate = useNavigate();
  const draft = useDraft(tourId);
  const library = useDiagrams(draft.tour?.repository_id ?? null, Boolean(draft.tour?.repository_id));
  const feedback = useFeedbackPins(tourId);
  const [params, setParams] = useSearchParams();
  const studioLocation = useLocation();
  // Opened from a diagram page (or a plan)? Then "Back" goes there, and the page says so.
  const cameFrom = returnFrom(studioLocation.search);
  // From the Make a video page: ?record=<scene> selects that scene and opens the recorder on it.
  const recordKey = params.get("record");
  const [selectedKey, setSelectedKey] = useState(sceneKey ?? recordKey ?? params.get("scene") ?? undefined);
  const [leftTab, setLeftTab] = useState("scenes");
  const [rightTab, setRightTab] = useState(params.get("panel") === "publish" ? "publish" : "steps");
  const [drawer, setDrawer] = useState(null);
  // The scene panel and the side panel can be folded away, so the stage gets the room. The choice is remembered.
  const [leftOpen, setLeftOpen] = useState(() => window.localStorage.getItem(PANELS_KEY + ".left") !== "closed");
  const [dockOpen, setDockOpen] = useState(() => params.get("panel") === "publish" || (window.localStorage.getItem(PANELS_KEY + ".dock") ?? (window.innerWidth >= 1280 ? "open" : "closed")) === "open");
  const [live, setLive] = useState(null); // the voice being recorded, drawn on the narration track
  // The board shows the scenes as cards on a canvas, in place of the stage. The choice is remembered.
  const [boardOpen, setBoardOpen] = useState(() => window.localStorage.getItem(BOARD_KEY) === "open");
  const chooseBoard = (open) => {
    setBoardOpen(open);
    window.localStorage.setItem(BOARD_KEY, open ? "open" : "closed");
  };
  const leftColumn = { ...useColumnWidth("left"), name: "left" };
  const dockColumn = { ...useColumnWidth("dock"), name: "dock" };
  const [timelineMin, setTimelineMin] = useState(() => window.localStorage.getItem(PANELS_KEY + ".timeline") === "closed");
  const toggleTimeline = () => {
    const next = !timelineMin;
    setTimelineMin(next);
    window.localStorage.setItem(PANELS_KEY + ".timeline", next ? "closed" : "open");
  };
  const rememberPanel = (name, open) => window.localStorage.setItem(`${PANELS_KEY}.${name}`, open ? "open" : "closed");
  const [name, setName] = useState("");
  const [nameMessage, setNameMessage] = useState("");
  const [nameSaved, setNameSaved] = useState(false);
  const [playback, setPlayback] = useState({ sceneKey: null, ms: null, playing: false });
  const transport = useRef(null);
  const [playAll, setPlayAll] = useState(params.get("playall") === "1");
  const [exportOpen, setExportOpen] = useState(params.get("export") === "1");
  const closeExport = () => {
    setExportOpen(false);
    if (params.get("export")) setParams((current) => { const next = new URLSearchParams(current); next.delete("export"); return next; }, { replace: true });
  };
  const [timelineHeight, setTimelineHeight] = useState(() => {
    const saved = Number(window.localStorage.getItem(TIMELINE_KEY));
    // A short window gets a shorter timeline, so the stage stays usable.
    return clampTimeline(Number.isFinite(saved) && saved > 0 ? saved : Math.min(260, Math.round(window.innerHeight * 0.34)));
  });
  const focusKey = useRef(null);
  const inputs = useRef(new Map());
  const addButton = useRef(null);

  useEffect(() => {
    if (sceneKey) setSelectedKey(sceneKey);
  }, [sceneKey]);
  useEffect(() => {
    if (draft.tour) setName(draft.tour.title);
  }, [draft.tour?.title]);
  useDocumentTitle(draft.tour ? `${draft.tour.title} | Studio` : "Studio");
  useEffect(() => {
    if (focusKey.current && inputs.current.get(focusKey.current)) {
      inputs.current.get(focusKey.current).focus();
      inputs.current.get(focusKey.current).select();
      focusKey.current = null;
    }
  });
  // A smaller window must not leave the timeline taller than half of it.
  useEffect(() => {
    const onResize = () => setTimelineHeight((height) => clampTimeline(height));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const scenes = draft.content?.scenes ?? [];
  const chosen = scenes.find((scene) => scene.key === selectedKey) ?? scenes[0] ?? null;
  const words = useTranscriptWords(chosen?.recording?.id ?? null);
  const recordingIds = useMemo(() => [...new Set(scenes.map((scene) => scene.recording?.id).filter(Boolean))].sort(), [scenes]);
  const extra = useTimelineData(recordingIds);
  const onPlayback = useCallback((state) => setPlayback((current) => (current.sceneKey === state.sceneKey && current.ms === state.ms && current.playing === state.playing ? current : state)), []);

  if (draft.status === "loading") return <Message><p role="status">Loading the tour…</p></Message>;
  if (draft.status === "missing") {
    return (
      <Message>
        <p role="alert">That tour wasn't found. It may belong to another account, or it was deleted.</p>
        <Link to="/tours" className="studio-btn">Back to your tours</Link>
      </Message>
    );
  }
  if (draft.status === "error") {
    return (
      <Message>
        <p role="alert">The tour didn't load. Check your connection and try again.</p>
        <button type="button" className="studio-btn studio-btn--primary" onClick={draft.reload}>
          Try again
        </button>
      </Message>
    );
  }

  const { tour, content } = draft;
  const repository = tour.repository ? `${tour.repository.github_owner}/${tour.repository.github_name}` : "its repository";
  const commit = draft.draft.snapshot?.commit_sha?.slice(0, 7);
  const selected = chosen;
  const selectedDiagram = selected ? (library.diagrams.find((item) => item.id === selected.diagram_id) ?? null) : null;
  const inScene = Boolean(sceneKey);
  // Where the playhead is in the selected scene's recording, once it is playable.
  const heard = playback.sceneKey === selected?.key ? playback.ms : null;
  const full = scenes.length >= TOUR_LIMITS.maxScenes;
  const conflict = draft.save === "conflict";

  async function saveName(event) {
    event.preventDefault();
    const result = await draft.rename(name);
    setNameMessage(result.ok ? "" : result.message);
    if (result.ok) {
      setNameSaved(true);
      setTimeout(() => setNameSaved(false), 4000);
    }
  }
  function addScene() {
    draft.edit((current) => {
      const key = nextKey("scene", current.scenes.map((scene) => scene.key));
      focusKey.current = key;
      setSelectedKey(key);
      return { ...current, scenes: [...current.scenes, emptyScene(key, `Scene ${current.scenes.length + 1}`)] };
    });
  }
  const changeScene = (key, change, group = null) => draft.edit((current) => ({ ...current, scenes: current.scenes.map((scene) => (scene.key === key ? change(scene) : scene)) }), group);
  function move(key, direction) {
    draft.edit((current) => {
      const index = current.scenes.findIndex((scene) => scene.key === key);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= current.scenes.length) return current;
      const next = [...current.scenes];
      [next[index], next[target]] = [next[target], next[index]];
      return { ...current, scenes: next };
    });
  }
  // Dropping a card on another place on the board moves the scene to that place in the order.
  function moveTo(key, index) {
    draft.edit((current) => {
      const from = current.scenes.findIndex((scene) => scene.key === key);
      return from < 0 ? current : { ...current, scenes: moveClip(current.scenes, from, index) };
    });
  }
  function openFromBoard(key) {
    setSelectedKey(key);
    chooseBoard(false);
  }
  function remove(key) {
    draft.edit((current) => ({ ...current, scenes: current.scenes.filter((scene) => scene.key !== key) }));
    addButton.current?.focus();
    if (inScene && key === sceneKey) navigate(`/tours/${tourId}`, { replace: true });
  }
  // On the scene page, choosing another scene opens that scene.
  const choose = (key) => {
    setSelectedKey(key);
    if (inScene && key !== sceneKey) navigate(`/tours/${tourId}/scenes/${key}`);
  };
  const useDiagramHere = (diagramId) => {
    if (!selected) return;
    changeScene(selected.key, (scene) => ({ ...scene, diagram_id: diagramId, confirmed_revision: null }));
  };
  const openPublish = () => {
    setRightTab("publish");
    setDrawer("right");
    setDockOpen(true);
  };
  const toggleLeft = (tab) => {
    const next = leftOpen && leftTab === tab ? false : true;
    setLeftTab(tab);
    setLeftOpen(next);
    rememberPanel("left", next);
  };
  const toggleDock = (open) => {
    setDockOpen(open);
    rememberPanel("dock", open);
  };

  // The timeline's height is set by dragging its top edge, or with the arrow keys.
  function startResize(event) {
    event.currentTarget.setPointerCapture(event.pointerId);
    const startY = event.clientY;
    const startHeight = timelineHeight;
    const target = event.currentTarget;
    const move = (e) => setTimelineHeight(clampTimeline(startHeight + (startY - e.clientY)));
    const stop = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", stop);
      target.removeEventListener("pointercancel", stop);
      setTimelineHeight((height) => {
        window.localStorage.setItem(TIMELINE_KEY, String(height));
        return height;
      });
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", stop);
    target.addEventListener("pointercancel", stop);
  }
  function resizeKey(event) {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    setTimelineHeight((height) => {
      const next = clampTimeline(height + (event.key === "ArrowUp" ? 24 : -24));
      window.localStorage.setItem(TIMELINE_KEY, String(next));
      return next;
    });
  }

  return (
    <div className="studio-app" data-mode={inScene ? "scene" : "tour"} data-drawer={drawer ?? "none"}>
      <header className="studio-top">
        <h1 className="visually-hidden">{`${draft.tour?.title ?? "Tour"}, in the studio`}</h1>
        <Link to={cameFrom ?? "/tours"} className="studio-icon-btn" aria-label={cameFrom ? returnLabel(cameFrom) : "Back to your tours"} title={cameFrom ? returnLabel(cameFrom) : "Your tours"} data-testid="studio-back">
          <Icon><path d="M15 5l-7 7 7 7" /></Icon>
        </Link>
        {cameFrom ? (<Link to={cameFrom} className="studio-btn studio-btn--small studio-top__return" data-testid="studio-return">{returnLabel(cameFrom)}</Link>) : null}
        <Link to="/" className="studio-brand" aria-label="SNOW home">
          <BrandMark />
        </Link>
        <form className="studio-title" onSubmit={saveName}>
          <label className="visually-hidden" htmlFor="tour-name">Tour name</label>
          <input id="tour-name" type="text" value={name} onChange={(event) => { setName(event.target.value); setNameMessage(""); }} maxLength={120} autoComplete="off" />
          {name.trim() && name.trim() !== tour.title ? (
            <button type="submit" className="studio-btn studio-btn--small">
              Save name
            </button>
          ) : null}
        </form>
        {nameSaved ? (
          <span className="studio-toast" role="status">
            Name saved.
          </span>
        ) : null}
        <span className="studio-top__meta" title={`On ${repository}${commit ? `, commit ${commit}` : ""}`}>
          On <strong>{repository}</strong>
          {commit ? <> · <code>{commit}</code></> : null}
        </span>
        <span className="studio-spacer" />
        <span className="studio-top__undo"><UndoRedo history={draft} /></span>
        <span className="save-status" role="status" data-state={draft.save}>
          {saveText(draft.save)}
        </span>
        <Link to={withReturn(`/tours/${tourId}/preview${selected ? `?scene=${encodeURIComponent(selected.key)}` : ""}`, stripReturn(`${studioLocation.pathname}${studioLocation.search}`))} className="studio-btn" aria-label="Preview the tour">
          <Icon><path d="M7 4.5v15l12-7.5z" /></Icon>
          <span>Preview</span>
        </Link>
        <button type="button" className="studio-btn" onClick={() => setExportOpen(true)} data-testid="studio-export" aria-haspopup="dialog" aria-label="Share your story">
          <Icon><path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14" /></Icon>
          <span>Share your story</span>
        </button>
        <button type="button" className="studio-btn studio-btn--primary" onClick={openPublish}>
          Publish
        </button>
        <button type="button" className="studio-icon-btn studio-only-narrow" aria-label="Show the scene list" aria-pressed={drawer === "left"} onClick={() => setDrawer(drawer === "left" ? null : "left")}>
          <Icon><rect x="3" y="5" width="18" height="5" rx="1.5" /><rect x="3" y="14" width="18" height="5" rx="1.5" /></Icon>
        </button>
        {!inScene ? (
          <button type="button" className="studio-icon-btn studio-only-small" aria-label="Show suggestions and publishing" aria-pressed={drawer === "right"} onClick={() => setDrawer(drawer === "right" ? null : "right")}>
            <Icon><path d="M4 6h16M4 12h16M4 18h10" /></Icon>
          </button>
        ) : null}
      </header>
      {nameMessage ? (
        <p className="studio-banner" role="alert">
          {nameMessage}
        </p>
      ) : null}
      {playAll ? <PlayAllModal tourId={tourId} onClose={() => setPlayAll(false)} /> : null}
      {exportOpen ? <ExportDialog tourId={tourId} onClose={closeExport} /> : null}
      <SaveBanner save={draft.save} problems={draft.problems} onRetry={draft.retry} onReload={draft.reload} />
      <MoodGate
        context={{ canUndo: draft.canUndo, hasScene: (draft.content?.scenes ?? []).length > 0, sceneNeedsDiagram: Boolean(selected) && !selected.diagram_id, sceneNeedsRecording: Boolean(selected) && !selected.recording && !selected.duration_ms, nextStepsOpen: dockOpen && rightTab === "steps" && !inScene }}
        actions={{
          undo: () => draft.undo(),
          "next-steps": () => {
            setRightTab("steps");
            setDrawer("right");
            toggleDock(true);
          },
          help: () => window.open("/help", "_blank", "noopener"),
          scenes: () => { setLeftTab("scenes"); setLeftOpen(true); rememberPanel("left", true); },
          diagrams: () => { setLeftTab("diagrams"); setLeftOpen(true); rememberPanel("left", true); },
          board: () => chooseBoard(true),
        }}
      />

      <div className="studio-body" data-left={leftOpen ? "open" : "closed"} data-dock={dockOpen && !inScene ? "open" : "closed"} style={{ ...(leftOpen ? { "--w-left": `${leftColumn.width}px` } : {}), ...(dockOpen && !inScene ? { "--w-dock": `${dockColumn.width}px` } : {}) }}>
        <nav className="studio-rail" aria-label="Editor sections">
          <button type="button" className="studio-rail__item" aria-pressed={leftOpen && leftTab === "scenes"} onClick={() => toggleLeft("scenes")} title={leftOpen && leftTab === "scenes" ? "Hide the scene list" : "Show the scene list"}>
            <Icon><rect x="3" y="5" width="18" height="5" rx="1.5" /><rect x="3" y="14" width="18" height="5" rx="1.5" /></Icon>
            <span>Scenes</span>
          </button>
          <button type="button" className="studio-rail__item" aria-pressed={boardOpen && !inScene} onClick={() => { if (inScene) navigate(`/tours/${tourId}`); chooseBoard(!(boardOpen && !inScene)); }} title={boardOpen && !inScene ? "Back to the stage" : "See the scenes as cards on a board"}>
            <Icon><rect x="3" y="4" width="8" height="7" rx="1.5" /><rect x="13" y="4" width="8" height="7" rx="1.5" /><rect x="8" y="14" width="8" height="7" rx="1.5" /></Icon>
            <span>Board</span>
          </button>
          <button type="button" className="studio-rail__item" aria-pressed={leftOpen && leftTab === "diagrams"} onClick={() => toggleLeft("diagrams")} title={leftOpen && leftTab === "diagrams" ? "Hide the diagram library" : "Show the diagram library"}>
            <Icon><rect x="3" y="3" width="7" height="6" rx="1.5" /><rect x="14" y="15" width="7" height="6" rx="1.5" /><path d="M10 6h4v12" /></Icon>
            <span>Diagrams</span>
          </button>
        </nav>

        <aside className="studio-left" aria-label={leftTab === "scenes" ? "Scenes" : "Diagram library"} data-open={drawer === "left"}>
          <ColumnHandle column={leftColumn} side="right" label="Resize the left panel. Arrow keys change its width, Home resets it." direction={1} />
          {leftTab === "scenes" ? (
            <section className="editor__scenes" aria-labelledby="scenes-title">
              <div className="studio-panel__head">
                <h2 id="scenes-title">Scenes</h2>
                <span className="studio-only-narrow studio-panel__undo"><UndoRedo history={draft} /></span>
                <span className="studio-panel__count">{scenes.length}</span>
              </div>
              <div className="studio-panel__scroll">
                {scenes.length === 0 ? (
                  <div className="studio-empty">
                    <p>This tour has no scenes yet.</p>
                    <p>A scene is one spoken explanation of one part of the code. Add the first one to begin.</p>
                  </div>
                ) : (
                  <ol className="scene-list">
                    {scenes.map((scene, index) => (
                      <SceneRow
                        key={scene.key}
                        tourId={tourId}
                        scene={scene}
                        diagram={library.diagrams.find((item) => item.id === scene.diagram_id)}
                        index={index}
                        count={scenes.length}
                        selected={selected?.key === scene.key}
                        active={inScene && scene.key === sceneKey}
                        onSelect={() => choose(scene.key)}
                        inputRef={(element) => (element ? inputs.current.set(scene.key, element) : inputs.current.delete(scene.key))}
                        onRename={(title) => changeScene(scene.key, (current) => ({ ...current, title }), `title:${scene.key}`)}
                        onMove={(direction) => move(scene.key, direction)}
                        onDelete={() => remove(scene.key)}
                      />
                    ))}
                  </ol>
                )}
              </div>
              <div className="studio-panel__foot">
                <button type="button" ref={addButton} className="studio-btn studio-btn--primary studio-btn--wide" onClick={addScene} disabled={full || conflict}>
                  <Icon><path d="M12 5v14M5 12h14" /></Icon>
                  Add a scene
                </button>
                {full ? <p className="acct-note">A tour can have up to {TOUR_LIMITS.maxScenes} scenes.</p> : null}
              </div>
            </section>
          ) : (
            <section aria-labelledby="diagrams-title">
              <div className="studio-panel__head">
                <h2 id="diagrams-title">Diagram library</h2>
                <Link to="/diagrams" className="studio-link">Open</Link>
              </div>
              <div className="studio-panel__scroll">
                {library.diagrams.length === 0 ? (
                  <div className="studio-empty">
                    <p>No diagrams for this repository yet.</p>
                  </div>
                ) : (
                  <ul className="diagram-list">
                    {library.diagrams.map((item) => (
                      <li key={item.id}>
                        <div>
                          <strong>{item.name}</strong>
                          <span>{describeDiagram(item.content)}</span>
                        </div>
                        <Link to={`/diagrams/${item.id}`} className="studio-btn studio-btn--small" aria-label={`Edit the diagram ${item.name}`}>Edit</Link>
                        <button type="button" className="studio-btn studio-btn--small" disabled={!selected || conflict || selected.diagram_id === item.id} onClick={() => useDiagramHere(item.id)} aria-label={`Use ${item.name} in the selected scene`}>
                          Use
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          )}
        </aside>

        <main id="main" tabIndex={-1} className="studio-center">
          {inScene ? (
            <div className="studio-center__scroll">
              <SceneWorkflow tourId={tourId} sceneKey={sceneKey} draft={draft} library={library} />
            </div>
          ) : boardOpen ? (
            <section className="studio__stage studio__board" aria-label="Scene board">
              <TourBoard
                scenes={scenes}
                selectedKey={selected?.key ?? null}
                diagrams={library.diagrams}
                segments={extra.segments}
                disabled={conflict}
                onSelect={setSelectedKey}
                onOpen={openFromBoard}
                onMoveTo={moveTo}
                onAdd={addScene}
              />
            </section>
          ) : (
            <section className="studio__stage" aria-label="The selected scene">
              <StageWorkspace
                tourId={tourId}
                scene={selected}
                index={selected ? scenes.indexOf(selected) : -1}
                repositoryId={tour.repository_id}
                library={library}
                layout={presenterFor(content, selected)}
                look={{ title: tour.title ?? "", fx: content?.fx, style: content?.style, captionStyle: content?.caption_style ?? "plain", sceneCount: scenes.length }}
                playing={playback.sceneKey === selected?.key && playback.playing}
                onLive={setLive}
                onTogglePlay={() => transport.current?.toggle?.()}
                onPlayAll={() => {
                  if (playback.playing) transport.current?.toggle?.();
                  setPlayAll(true);
                }}
                sharedWith={scenes.filter((other) => other.key !== selected?.key && selected?.recording && other.recording?.id === selected.recording.id).length}
                lit={heard !== null && selected ? activeHighlight(selected.highlights, heard) : null}
                ms={heard}
                segments={extra.segments}
                playheadMs={heard ?? 0}
                disabled={conflict}
                autoRecord={recordKey && selected?.key === recordKey ? recordKey : null}
                onAutoRecord={() => setParams((current) => { const next = new URLSearchParams(current); next.delete("record"); return next; }, { replace: true })}
                onScene={(change, group) => selected && changeScene(selected.key, change, group)}
                onAssign={(diagramId, after) => selected && changeScene(selected.key, (scene) => { const next = { ...scene, diagram_id: diagramId, confirmed_revision: null }; return after ? after(next) : next; })}
                onHighlight={(nodeKey) => selected && changeScene(selected.key, (scene) => ({ ...scene, highlights: addHighlight(scene.highlights ?? [], { at_ms: Math.round(heard ?? 0), nodes: [nodeKey], edges: [] }) }))}
              />
            </section>
          )}
        </main>

        {!inScene ? (
          <aside className="studio-right" aria-label="Suggestions and publishing" data-open={drawer === "right"}>
            <ColumnHandle column={dockColumn} side="left" label="Resize the right panel. Arrow keys change its width, Home resets it." direction={-1} />
            <div className="studio-tabs">
              <div className="studio-tabs__list" role="tablist" aria-label="Side panel">
              <button type="button" role="tab" id="tab-steps" aria-selected={rightTab === "steps"} aria-controls="panel-right" onClick={() => setRightTab("steps")}>
                Next steps
              </button>
              <button type="button" role="tab" id="tab-chat" aria-selected={rightTab === "chat"} aria-controls="panel-right" onClick={() => setRightTab("chat")}>
                Chat
              </button>
              <button type="button" role="tab" id="tab-publish" aria-selected={rightTab === "publish"} aria-controls="panel-right" onClick={() => setRightTab("publish")}>
                Publish
              </button>
              <button type="button" role="tab" id="tab-notes" aria-selected={rightTab === "notes"} aria-controls="panel-right" onClick={() => setRightTab("notes")}>
                {openCount(feedback.pins) > 0 ? `Notes (${openCount(feedback.pins)})` : "Notes"}
              </button>
              </div>
              <button type="button" className="studio-tabs__fold" onClick={() => toggleDock(false)} aria-label="Hide the side panel" title="Hide the side panel">
                <Icon><path d="M9 6l6 6-6 6" /></Icon>
              </button>
            </div>
            <div className="studio-panel__scroll" role="tabpanel" id="panel-right" aria-labelledby={`tab-${rightTab}`}>
              {rightTab === "steps" ? (
                <NextSteps tourId={tourId} repositoryId={tour.repository_id} content={content} scene={selected} diagram={selectedDiagram} words={words.words} wordsStatus={words.status} edit={draft.edit} disabled={conflict} />
              ) : rightTab === "chat" ? (
                <ChatPanel tourId={tourId} repositoryId={tour.repository_id} scene={selected} content={content} edit={draft.edit} disabled={conflict} />
              ) : rightTab === "notes" ? (
                <section className="editor__publish" aria-labelledby="notes-title">
                  <h2 id="notes-title">Notes from viewers</h2>
                  <FeedbackPanel tourId={tourId} scenes={scenes} feedback={feedback} />
                </section>
              ) : (
                <section className="editor__publish" aria-labelledby="publish-title">
                  <h2 id="publish-title">Publish</h2>
                  <PublishPanel tourId={tourId} content={content} pinnedSnapshotId={draft.draft.snapshot_id} saveState={draft.save} />
                </section>
              )}
            </div>
          </aside>
        ) : null}
        {!inScene && !dockOpen ? (
          <button type="button" className="studio-dock-open" onClick={() => toggleDock(true)} aria-label="Show the side panel" title="Show next steps and publishing">
            <Icon><path d="M15 6l-6 6 6 6" /></Icon>
          </button>
        ) : null}
        {drawer ? <button type="button" className="studio-scrim" aria-label="Close the panel" onClick={() => setDrawer(null)} /> : null}
      </div>

      {!inScene && scenes.length > 0 ? (
        <section className="studio-timeline editor__timeline" aria-label="Timeline" data-min={timelineMin ? "true" : "false"} style={timelineMin ? undefined : { height: timelineHeight }}>
          <button type="button" className="studio-timeline__fold" onClick={toggleTimeline} aria-expanded={!timelineMin} aria-label={timelineMin ? "Show the timeline tracks" : "Minimize the timeline"} title={timelineMin ? "Show the tracks" : "Minimize the timeline"}>
            <Icon><path d={timelineMin ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"} /></Icon>
          </button>
          <div className="studio-timeline__resize" role="separator" aria-orientation="horizontal" aria-valuenow={timelineHeight} aria-valuemin={MIN_TIMELINE} aria-valuemax={MAX_TIMELINE} aria-valuetext={`Timeline ${timelineHeight} pixels high`} aria-label="Resize the timeline. Use the up and down arrow keys." tabIndex={0} onPointerDown={startResize} onKeyDown={resizeKey} />
          <TourTimeline scenes={scenes} edit={draft.edit} disabled={conflict} selectedKey={selected?.key ?? null} onSelect={setSelectedKey} diagrams={library.diagrams} extra={extra} onPlayback={onPlayback} live={live} transportRef={transport} />
        </section>
      ) : null}
    </div>
  );
}

// The studio is the whole screen, so it has no site header or footer. It still needs a signed-in user.
export default function StudioPage() {
  const { id, key } = useParams();
  const session = useSession();
  const location = useLocation();
  if (!backend) return <AuthUnavailable />;
  if (session.status === "signed-out") return <Navigate to="/signin" replace state={{ from: location.pathname }} />;
  if (session.status === "error") {
    return (
      <Message>
        <p role="alert">{session.error}</p>
        <button type="button" className="studio-btn studio-btn--primary" onClick={session.retry}>
          Try again
        </button>
      </Message>
    );
  }
  if (session.status !== "signed-in") return <Message><p role="status">Checking your sign-in…</p></Message>;
  return <Studio key={id} tourId={id} sceneKey={key ?? null} />;
}
