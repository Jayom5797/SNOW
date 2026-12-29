import { Background, Controls, ReactFlow, ReactFlowProvider, useNodesState, useReactFlow } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { diagramAddress, stripReturn } from "../../lib/nav.js";
import { TOUR_LIMITS } from "../../../../shared/tour-schema.js";
import useDiagram from "../../hooks/useDiagram.js";
import { activeWordIndex, wordsOfSegment } from "../../lib/captions.js";
import { addEdge, addNodeAt, edgeHandles, addNodeFrom, addReference, moveNode, removeEdge, removeNode, removeReference, renameEdge, renameNode, tidyDiagram } from "../../lib/diagram.js";
import { flowNode, nodeTypes } from "../tours/CodeNode.jsx";
import { createDiagram, duplicateDiagram } from "../../lib/diagramLibrary.js";
import { backend } from "../../lib/backend.js";
import { loadAllFiles } from "../../pages/RepositoryPage.jsx";
import ReferencePicker from "../tours/ReferencePicker.jsx";
import useLayerImages from "../../hooks/useLayerImages.js";
import { EASE_CHOICES, MOTION_CHOICES } from "../../lib/motion.js";
import { DRIFT_CHOICES, addBlockLayer, addImageLayer, addShapeLayer, addTextLayer, driftChoiceOf, imageAssets, moveLayer, removeLayer, reorderLayer, resizeLayer, setLayerAnimation, setLayerHeat, setLayerTimes, setSceneLength, stackingOf, updateBlock, updateLayer, SHAPE_LABELS } from "../../lib/layers.js";
import { nextBoxSpot } from "../../lib/stageGeometry.js";
import { altFromName, checkPicture, uploadPicture } from "../../lib/pictures.js";
import { deleteRecording, playableRecording } from "../../lib/recordings.js";
import { formatClock } from "../../lib/recorder.js";
import { faceWidth, nearestSize, presetFace } from "../../lib/face.js";
import CameraControls from "./CameraControls.jsx";
import { TEMPLATES, applyTemplate } from "../../lib/templates.js";
import { highlightAllInScene } from "../../lib/highlightAll.js";
import { SAMPLE_DIAGRAM_NAME, sampleDiagram } from "../../lib/sampleDiagram.js";
import { LAYER_FILLS, LAYER_SHAPES } from "../../../../shared/tour-schema.js";
import StageLayers from "./StageLayers.jsx";
import { resolveStyle } from "../../../../shared/styles.js";
import MonitorControls from "./MonitorControls.jsx";
import useMonitorFace from "./useMonitorFace.jsx";
// The scene drawn by Remotion, as the video draws it. Loaded on its own: the Remotion player is large and only this view needs it.
const RemotionStage = lazy(() => import("./RemotionStage.jsx"));
// A designed scene (written as code by a model) runs only in a sandboxed iframe, never in this page (lib/sceneSandbox.js).
const SandboxedScene = lazy(() => import("./SandboxedScene.jsx"));
import StageRecorder from "./StageRecorder.jsx";
import SecondsInput from "./SecondsInput.jsx";
import ModalPanel from "./ModalPanel.jsx";
import { BlockFields, HeatFields } from "./BlockFields.jsx";

// React Flow reads a plain number as pixels (0.3 meant no margin at all), so the margin is a percentage of the canvas.
const FIT_PADDING = "12%";
const wrap = (diagram) => ({ diagram, highlights: [] });
const NONE = "none"; // not a diagram id: the hook answers "missing" without asking the server
const NO_SEGMENTS = [];

function useSnapshotFiles(snapshotId, enabled) {
  const [state, setState] = useState({ status: "idle", files: [] });
  useEffect(() => {
    if (!enabled || !snapshotId) return undefined;
    let stale = false;
    setState({ status: "loading", files: [] });
    loadAllFiles(snapshotId)
      .then((rows) => !stale && setState({ status: "ready", files: rows.filter((row) => row.language !== "image") }))
      .catch(() => !stale && setState({ status: "error", files: [] }));
    return () => {
      stale = true;
    };
  }, [snapshotId, enabled]);
  return state;
}

// The stage shows one of two views. "scene" is the scene as the exported video draws it (Remotion), with the presenter's camera, editable
// in place, and it is what opens first. "edit" is the diagram canvas, for wiring boxes together. The last choice is remembered.
const MONITOR_KEY = "snow.studio.monitor";
const storedView = () => {
  try {
    const value = window.localStorage.getItem(MONITOR_KEY);
    // "preview" was the older monitor, which the Scene view replaced: a browser that remembers it opens the Scene view.
    return value === "edit" || value === "scene" ? value : null;
  } catch {
    return null;
  }
};

function Workspace({ tourId, scene, index, repositoryId, library, layout, lit, ms, playing, sharedWith = 0, onLive, segments, playheadMs, onAssign, onHighlight, onScene, disabled, look = { title: "", sceneCount: 1 }, autoRecord = null, onAutoRecord, onTogglePlay = null, onPlayAll = null }) {
  const [recordingOpen, setRecordingOpen] = useState(false);
  const [chosenView, setChosenView] = useState(storedView);
  const view = chosenView ?? "scene";
  const chooseView = (next) => {
    setChosenView(next);
    try {
      window.localStorage.setItem(MONITOR_KEY, next);
    } catch {
      // The choice just is not remembered.
    }
  };
  const editing = view === "edit";
  const sceneView = view === "scene";
  // The camera frame is styling kept with the scene (the scene's own layout, or the tour's). Dragging it merges into one undo step.
  const setLayout = (next, group = `face:${scene?.key}`) => onScene((current) => ({ ...current, presenter: next }), group);
  const hasFace = scene?.recording?.kind === "video";
  const faceNode = useMonitorFace(scene, ms, playing, sceneView && hasFace);
  const onFace = (patch) => setLayout(patch === null ? { ...presetFace(layout), size: nearestSize(faceWidth(layout)) } : { ...layout, ...patch });
  const flow = useReactFlow();
  const viewport = useRef(null);
  const fitAfterChange = useRef(false);
  const nameInput = useRef(null);
  const edgeInput = useRef(null);
  // The options of the box or connection the pointer is over float next to it, so nothing needs to be selected first.
  const [hover, setHover] = useState(null);
  const hoverTimer = useRef(null);
  const showHover = (info) => {
    clearTimeout(hoverTimer.current);
    setHover(info);
  };
  const hideHover = () => {
    clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => setHover(null), 220);
  };
  useEffect(() => () => clearTimeout(hoverTimer.current), []);
  const diagramId = scene?.diagram_id ?? null;
  const diagram = useDiagram(diagramId ?? NONE);
  const content = diagram.status === "ready" ? diagram.content : null;
  const [selected, setSelected] = useState(null); // { kind: "node" | "edge" | "layer" | "face", key }
  const [picking, setPicking] = useState(false);
  const [justAdded, setJustAdded] = useState(null);
  const [target, setTarget] = useState("");
  const [usage, setUsage] = useState(null);
  const [pick, setPick] = useState("");
  const here = useLocation();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef(null);
  const replaceInput = useRef(null);
  const urls = useLayerImages(imageAssets(scene), playableRecording);
  const [flowNodes, setFlowNodes, onNodesChange] = useNodesState([]);
  const files = useSnapshotFiles(diagram.diagram?.snapshot_id, picking);
  const conflict = disabled || diagram.save === "conflict";
  const full = (content?.nodes.length ?? 0) >= TOUR_LIMITS.maxNodesPerScene;

  // Another scene or another diagram starts with nothing selected, and closes the recorder.
  useEffect(() => {
    setRecordingOpen(false);
    setSelected(null);
    setPicking(false);
    setMessage("");
  }, [scene?.key, diagramId]);
  // Sent here to record this scene (from Make a video): open the recorder once, after the reset above.
  useEffect(() => {
    if (autoRecord && autoRecord === scene?.key) {
      setRecordingOpen(true);
      onAutoRecord?.();
    }
  }, [autoRecord, scene?.key]);
  // A removed node can't stay selected.
  useEffect(() => {
    if (selected?.kind === "face") {
      // The camera stays selected while the scene has one.
      if (!hasFace) setSelected(null);
    } else if (selected?.kind === "layer") {
      if (!(scene.layers ?? []).some((item) => item.key === selected.key)) setSelected(null);
    } else if (selected && content && !(selected.kind === "node" ? content.nodes : content.edges).some((item) => item.key === selected.key)) setSelected(null);
  }, [content, selected, scene.layers, hasFace]);
  useEffect(() => {
    setTarget("");
  }, [selected?.key]);
  // How many scenes share this diagram: editing it changes all of them.
  useEffect(() => {
    setUsage(null);
    if (!diagramId) return undefined;
    let stale = false;
    backend.rpc("diagram_usage", { p_diagram_id: diagramId }).then(({ data, error }) => !stale && setUsage(error ? null : data));
    return () => {
      stale = true;
    };
  }, [diagramId, diagram.save === "saved" ? diagram.diagram?.revision : null]);

  const classFor = (key, kind) => (lit && (lit.nodes.length || lit.edges.length) ? ((kind === "node" ? lit.nodes : lit.edges).includes(key) ? (kind === "node" ? "node-on" : "edge-on") : kind === "node" ? "node-dim" : "edge-dim") : undefined);
  useEffect(() => {
    if (!content) return;
    setFlowNodes(content.nodes.map((node) => flowNode(node, { selected: selected?.kind === "node" && selected.key === node.key, className: classFor(node.key, "node") }, true)));
  }, [content, selected, lit]);
  // After "Tidy up" the boxes have new places: fit the view to them once they are drawn.
  useEffect(() => {
    if (!fitAfterChange.current || !content) return undefined;
    fitAfterChange.current = false;
    const timer = setTimeout(() => flow.fitView({ padding: FIT_PADDING, maxZoom: 1.1, duration: 200 }), 120);
    return () => clearTimeout(timer);
  }, [content, flow]);
  // When the canvas gets narrower (the properties column opens) and a box would end up out of sight, fit the view again.
  useEffect(() => {
    const element = viewport.current;
    if (!element || !editing || !content) return undefined;
    const observer = new ResizeObserver(() => {
      const current = flow.getNodes();
      if (current.length === 0) return;
      const { x, y, zoom } = flow.getViewport();
      const box = flow.getNodesBounds(current);
      const hidden = box.x * zoom + x < 0 || box.y * zoom + y < 0 || (box.x + box.width) * zoom + x > element.clientWidth || (box.y + box.height) * zoom + y > element.clientHeight;
      if (hidden) flow.fitView({ padding: FIT_PADDING, maxZoom: 1.1, duration: 150 });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [flow, editing, Boolean(content)]);
  const flowEdges = useMemo(
    () => {
      if (!content) return [];
      const at = new Map(content.nodes.map((node) => [node.key, node]));
      return content.edges.map((edge) => ({ id: edge.key, source: edge.from, target: edge.to, label: edge.label, selected: selected?.kind === "edge" && selected.key === edge.key, type: "smoothstep", pathOptions: { borderRadius: 8 }, markerEnd: { type: "arrowclosed" }, className: classFor(edge.key, "edge"), animated: Boolean(lit?.edges.includes(edge.key)), ...(at.get(edge.from) && at.get(edge.to) ? edgeHandles(at.get(edge.from), at.get(edge.to)) : {}) }));
    },
    [content, selected, lit],
  );
  // A node that was just added gets its name selected, ready to type over.
  useEffect(() => {
    if (justAdded && selected?.key === justAdded && nameInput.current) {
      nameInput.current.focus();
      nameInput.current.select();
      setJustAdded(null);
    }
  });

  const change = (apply, group = null) => diagram.edit((current) => apply(wrap(current)).diagram, group);
  const node = selected?.kind === "node" ? content?.nodes.find((item) => item.key === selected.key) : null;
  const edge = selected?.kind === "edge" ? content?.edges.find((item) => item.key === selected.key) : null;
  const labelOf = (key) => content?.nodes.find((item) => item.key === key)?.label ?? key;
  const layer = selected?.kind === "layer" ? (scene.layers ?? []).find((item) => item.key === selected.key) : null;
  const stacking = layer ? stackingOf(scene, layer.key) : null;
  const when = layer ? (layer.start_ms === undefined && layer.end_ms === undefined ? "all scene" : `${layer.start_ms !== undefined ? `from ${formatClock(layer.start_ms)}` : "from the start"}${layer.end_ms !== undefined ? ` to ${formatClock(layer.end_ms)}` : " to the end"}`) : "";

  // Pictures: chosen, dropped on the stage, or pasted. Each is uploaded, then laid on the scene.
  async function addPictures(list) {
    for (const file of [...list]) {
      const checked = checkPicture(file);
      if (!checked.ok) {
        setMessage(checked.message);
        continue;
      }
      setUploading(true);
      setMessage("");
      const saved = await uploadPicture({ tourId, sceneKey: scene.key, file });
      setUploading(false);
      if (!saved.ok) {
        setMessage(saved.message);
        continue;
      }
      let made = { key: null };
      onScene((current) => {
        made = addImageLayer(current, { asset: saved.id, alt: altFromName(file.name) });
        return made.scene;
      });
      if (made.key) setSelected({ kind: "layer", key: made.key });
      else {
        setMessage(made.reason);
        deleteRecording(saved.id);
      }
    }
  }
  async function replacePicture(file) {
    const checked = checkPicture(file);
    if (!checked.ok || !layer) return setMessage(checked.message ?? "");
    setUploading(true);
    setMessage("");
    const saved = await uploadPicture({ tourId, sceneKey: scene.key, file });
    setUploading(false);
    if (!saved.ok) return setMessage(saved.message);
    onScene((current) => ({ ...current, layers: current.layers.map((item) => (item.key === layer.key ? { ...item, asset: saved.id } : item)) }));
  }
  function addTemplate(id) {
    let made = { keys: [] };
    onScene((current) => {
      made = applyTemplate(current, id);
      return made.scene;
    });
    if (made.keys.length) setSelected({ kind: "layer", key: made.keys[0] });
    else setMessage(made.reason ?? "");
  }
  function addBlock(kind) {
    let made = { key: null };
    onScene((current) => {
      made = addBlockLayer(current, kind);
      return made.scene;
    });
    if (made.key) setSelected({ kind: "layer", key: made.key });
    else setMessage(made.reason);
  }
  function addShape(shape) {
    let made = { key: null };
    onScene((current) => {
      made = addShapeLayer(current, shape);
      return made.scene;
    });
    if (made.key) setSelected({ kind: "layer", key: made.key });
    else setMessage(made.reason);
  }
  function addText() {
    let made = { key: null };
    onScene((current) => {
      made = addTextLayer(current);
      return made.scene;
    });
    if (made.key) setSelected({ kind: "layer", key: made.key });
    else setMessage(made.reason);
  }
  useEffect(() => {
    const onPaste = (event) => {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName) || conflict) return;
      const pictures = [...(event.clipboardData?.files ?? [])].filter((file) => file.type.startsWith("image/"));
      if (pictures.length === 0) return;
      event.preventDefault();
      addPictures(pictures);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  });

  // Lays the boxes out left to right, then fits the view once the new positions have been drawn.
  function tidy() {
    if (!content || content.nodes.length < 2) return;
    fitAfterChange.current = true;
    diagram.edit(() => tidyDiagram(content));
  }
  function addAt(x, y, from = null) {
    if (!content || full || conflict) return;
    const made = from ? addNodeFrom(wrap(content), from, x, y) : addNodeAt(wrap(content), x, y);
    if (!made.key) return;
    diagram.edit(() => made.scene.diagram);
    setSelected({ kind: "node", key: made.key });
    setJustAdded(made.key);
  }
  function addInMiddle() {
    // On the Remotion scene there is no canvas to ask for the middle of: a new box goes under the lowest one.
    if (sceneView) {
      const spot = nextBoxSpot(content);
      return addAt(spot.x, spot.y);
    }
    const box = viewport.current?.getBoundingClientRect();
    const spot = box ? flow.screenToFlowPosition({ x: box.left + box.width / 2, y: box.top + box.height / 2 }) : { x: 120, y: 120 };
    addAt(spot.x - 60, spot.y - 20);
  }
  function onDoubleClick(event) {
    if (event.target.closest(".react-flow__node, .react-flow__edge, .react-flow__controls, .stage-picker")) return;
    const spot = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    addAt(spot.x - 60, spot.y - 20);
  }
  // Dragging out of a node and letting go on empty space makes a new node with the connection.
  function onConnectEnd(event, state) {
    if (state.isValid || !state.fromNode) return;
    const point = "changedTouches" in event ? event.changedTouches[0] : event;
    const spot = flow.screenToFlowPosition({ x: point.clientX, y: point.clientY });
    addAt(spot.x - 60, spot.y - 20, state.fromNode.id);
  }
  function onKeyDown(event) {
    if (event.key === "Escape" && selected && !picking) {
      setSelected(null);
      return;
    }
    if ((event.key !== "Delete" && event.key !== "Backspace") || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName) || !selected || conflict) return;
    event.preventDefault();
    if (selected.kind === "layer") onScene((current) => removeLayer(current, selected.key));
    else if (selected.kind === "node") change((current) => removeNode(current, selected.key));
    else change((current) => removeEdge(current, selected.key));
    setSelected(null);
  }
  function connectTo(event) {
    event.preventDefault();
    if (!node || !target) return;
    const result = addEdge(wrap(content), node.key, target);
    if (!result.key) return setMessage(result.reason);
    diagram.edit(() => result.scene.diagram);
    setTarget("");
    setMessage("");
  }
  function addRef(reference) {
    const result = addReference(wrap(content), node.key, reference);
    if (!result.added) return { ok: false, reason: result.reason };
    diagram.edit(() => result.scene.diagram);
    setPicking(false);
    return { ok: true };
  }
  async function start() {
    setBusy(true);
    setMessage("");
    const made = await createDiagram(repositoryId, scene.title || `Scene ${index + 1}`);
    setBusy(false);
    if (!made.ok) return setMessage(made.message);
    library.reload();
    onAssign(made.id);
  }
  // A plain four step diagram with no code behind it, with every box highlighted in turn, so a new person sees how it works.
  async function useSample() {
    setBusy(true);
    setMessage("");
    const sample = sampleDiagram();
    const made = await createDiagram(repositoryId, SAMPLE_DIAGRAM_NAME, sample);
    setBusy(false);
    if (!made.ok) return setMessage(made.message);
    library.reload();
    onAssign(made.id, (next) => highlightAllInScene(next, sample));
  }
  async function copyForThisScene() {
    setBusy(true);
    setMessage("");
    const made = await duplicateDiagram({ ...diagram.diagram, content }, `${diagram.diagram.name} (${scene.title})`);
    setBusy(false);
    if (!made.ok) return setMessage(made.message);
    library.reload();
    onAssign(made.id);
  }

  const line = ms ? (segments.get(scene.recording?.id) ?? []).find((item) => item.start_ms <= ms && ms < (item.end_ms ?? item.start_ms) + 400) : null;
  const words = line ? wordsOfSegment(line) : [];
  const spoken = activeWordIndex(words, ms ?? 0);
  const others = library.diagrams.filter((item) => item.id !== diagramId);
  // The Remotion scene needs something to draw: the diagram once it has loaded, or a scene that is only pictures, text and cards.
  // A scene written as code (a film made from an idea has no layers at all) is drawn by its own code.
  const showScene = Boolean(content) || Boolean(scene.composition) || (!diagramId && ((scene.layers ?? []).length > 0 || (scene.code ?? []).length > 0));
  const sceneSegments = useMemo(() => segments?.get?.(scene.recording?.id) ?? NO_SEGMENTS, [segments, scene.recording?.id]);

  return (
    <div className="stage" data-testid="studio-stage" onKeyDown={onKeyDown}>
      <div className="stage-tools" role="toolbar" aria-label="Diagram tools">
        <div className="stage-mode" role="group" aria-label="Stage view">
          <button type="button" aria-pressed={sceneView} onClick={() => chooseView("scene")} title="The scene exactly as the video draws it. Click anything to change it, drag to move it.">
            Scene
          </button>
          <button type="button" aria-pressed={editing} onClick={() => chooseView("edit")} title="The diagram canvas: connect boxes and arrange them">
            Edit
          </button>
        </div>
        <button type="button" className="studio-btn studio-btn--small stage-rec-btn" onClick={() => setRecordingOpen(true)} disabled={conflict} aria-label="Record this scene" title="Record your voice, and your camera, over this scene">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6" fill="currentColor" stroke="none" /></svg>
          Record
        </button>
        {sceneView && hasFace ? <CameraControls layout={layout} onChange={(next) => setLayout(next, `camera:${scene.key}`)} disabled={conflict} opens="down" /> : null}
        {content && (editing || sceneView) ? (
          <>
          <button type="button" className="studio-btn studio-btn--primary studio-btn--small" onClick={addInMiddle} disabled={full || conflict} aria-label="Add a node" title="Add a node. You can also double-click the canvas.">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
            Node
          </button>
          <button type="button" className="studio-btn studio-btn--small stage-tidy" onClick={tidy} disabled={conflict || content.nodes.length < 2} aria-label="Tidy up" title="Tidy up: arrange the boxes left to right, following the connections">
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="9" width="5" height="6" rx="1" /><rect x="9.5" y="4" width="5" height="6" rx="1" /><rect x="9.5" y="14" width="5" height="6" rx="1" /><rect x="16.5" y="9" width="5" height="6" rx="1" /><path d="M7.5 12h2M14.5 7l2 5M14.5 17l2-5" /></svg>
            <span className="stage-tidy__text">Tidy up</span>
          </button>
          <button type="button" className="studio-icon-btn stage-tools__icon" onClick={diagram.undo} disabled={!diagram.canUndo || conflict} aria-label="Undo the last diagram change" title="Undo the last diagram change">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3" /></svg>
          </button>
          <button type="button" className="studio-icon-btn stage-tools__icon" onClick={diagram.redo} disabled={!diagram.canRedo || conflict} aria-label="Redo the diagram change" title="Redo the diagram change">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3" /></svg>
          </button>
          <span className="stage-tools__save" data-testid="diagram-save" data-state={diagram.save} role="status">
            {{ saving: "Saving…", dirty: "Unsaved", failed: "Not saved", conflict: "Changed in another tab", invalid: "Has a problem" }[diagram.save] ?? "Saved"}
          </span>
          <span className="stage-tools__name" title="The diagram this scene shows">
            <Link to={diagramAddress(diagramId, stripReturn(`${here.pathname}${here.search}`))} title="Open this diagram on its own page. Its Back button returns to this scene." className="stage-tools__link" data-testid="open-diagram-page">
              {diagram.diagram.name}
            </Link>
            {usage > 1 ? ` · shared by ${usage} scenes` : ""}
          </span>
          <span className="stage-tip">
            <button type="button" className="studio-icon-btn stage-tools__icon" aria-label="Tips for the canvas" aria-describedby="stage-tip-text">
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 114 2c-.9.6-1.5 1.1-1.5 2.2M12 17h.01" /></svg>
            </button>
            <span id="stage-tip-text" role="tooltip">Double-click the canvas to add a node. Drag from a node's dot onto empty space to add a connected one. Click a node or a connection to change it.</span>
          </span>
          </>
        ) : null}
        <span className="stage-tools__sep" aria-hidden="true" />
        <button type="button" className="studio-btn studio-btn--small" onClick={() => fileInput.current?.click()} disabled={conflict || uploading} aria-label="Add image" title="Add a picture. You can also drop one on the stage or paste it.">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="1.8" /><path d="M21 16l-5-5-9 9" /></svg>
          {uploading ? "Uploading…" : <span className="stage-btn-text">Image</span>}
        </button>
        <button type="button" className="studio-btn studio-btn--small" onClick={addText} disabled={conflict} aria-label="Add text" title="Add a line of text">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 6V4h14v2M12 4v16M9 20h6" /></svg>
          <span className="stage-btn-text">Text</span>
        </button>
        <select className="stage-template" value="" onChange={(event) => { const value = event.target.value; if (value.startsWith("shape:")) addShape(value.slice(6)); else if (value.startsWith("block:")) addBlock(value.slice(6)); else if (value) addTemplate(value); event.target.value = ""; }} disabled={conflict} aria-label="Add a template or a shape" title="Add a ready-made layout, a result card, step cards, figures, or a plain box or oval, to this scene">
          <option value="">Template</option>
          <optgroup label="Cards">
            <option value="block:result">Result card</option>
            <option value="block:steps">Step cards</option>
            <option value="block:stats">Figures</option>
          </optgroup>
          <optgroup label="Shapes">
            <option value="shape:rect">Box</option>
            <option value="shape:ellipse">Oval</option>
            <option value="shape:triangle">Triangle</option>
            <option value="shape:diamond">Diamond</option>
            <option value="shape:star">Star</option>
            <option value="shape:ring">Ring</option>
          </optgroup>
          {TEMPLATES.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
        {!scene.recording ? (
          <label className="stage-length" title="How long this scene stays on screen. Leave it empty and the viewer presses Next.">
            <span>Length</span>
            <SecondsInput value={scene.duration_ms} min={1} max={300} placeholder="Manual" label="Scene length in seconds" disabled={conflict} onCommit={(seconds) => onScene((current) => setSceneLength(current, seconds), "scene-length")} />
            <span>s</span>
          </label>
        ) : null}
        <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden aria-label="Choose pictures to add" onChange={(event) => { addPictures(event.target.files); event.target.value = ""; }} />
        <input ref={replaceInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden aria-label="Choose a picture to replace this one" onChange={(event) => { if (event.target.files[0]) replacePicture(event.target.files[0]); event.target.value = ""; }} />
      </div>

      {(editing || sceneView) && (content || layer) ? (
        <div className="stage-inspector" role="region" aria-label={layer ? (layer.kind === "image" ? "Picture" : layer.kind === "shape" ? "Shape" : BLOCK_NAMES[layer.kind] ?? "Text") : node ? `Node ${node.label}` : edge ? "Connection" : "Diagram"} data-kind={layer ? "layer" : node ? "node" : edge ? "edge" : "diagram"}>
          {layer || node || edge ? (
            <button type="button" className="stage-inspector__close" onClick={() => setSelected(null)} aria-label="Close the properties" title="Close (Escape)">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          ) : null}
          {layer ? (
            <>
              {layer.kind === "image" ? (
                <>
                <label className="stage-field">
                  <span>Description</span>
                  <input type="text" value={layer.alt ?? ""} maxLength={200} placeholder="What the picture shows" onChange={(event) => onScene((current) => updateLayer(current, layer.key, { alt: event.target.value }), `layer-alt:${layer.key}`)} autoComplete="off" disabled={conflict} aria-label="Picture description" />
                </label>
                <HeatFields layer={layer} disabled={conflict} onHeat={(heat) => onScene((current) => setLayerHeat(current, layer.key, heat), `heat:${layer.key}`)} />
                </>
              ) : layer.kind === "shape" ? (
                <>
                  <label className="stage-field">
                    <span>Shape</span>
                    <select value={layer.shape} onChange={(event) => onScene((current) => updateLayer(current, layer.key, { shape: event.target.value }))} aria-label="Shape" disabled={conflict}>
                      {LAYER_SHAPES.map((name) => (<option key={name} value={name}>{SHAPE_LABELS[name] ?? name}</option>))}
                    </select>
                  </label>
                  <label className="stage-field">
                    <span>Fill</span>
                    <select value={layer.fill} onChange={(event) => onScene((current) => updateLayer(current, layer.key, { fill: event.target.value }))} aria-label="Fill" disabled={conflict}>
                      {LAYER_FILLS.map((name) => (<option key={name} value={name}>{name[0].toUpperCase() + name.slice(1)}</option>))}
                    </select>
                  </label>
                  <label className="stage-field">
                    <span>Height</span>
                    <input type="range" min="100" max="10000" step="100" value={layer.h} onChange={(event) => onScene((current) => updateLayer(current, layer.key, { h: Number(event.target.value) }), `layer-h:${layer.key}`)} aria-label="Height" disabled={conflict} />
                  </label>
                </>
              ) : BLOCK_KINDS.includes(layer.kind) ? (
                <BlockFields layer={layer} disabled={conflict} onChange={(patch, group) => onScene((current) => updateBlock(current, layer.key, patch), group)} />
              ) : (
                <>
                  <label className="stage-field">
                    <span>Text</span>
                    <input type="text" value={layer.text} maxLength={200} onChange={(event) => onScene((current) => updateLayer(current, layer.key, { text: event.target.value }), `layer-text:${layer.key}`)} autoComplete="off" disabled={conflict} aria-label="Text" />
                  </label>
                  <label className="stage-field">
                    <span>Style</span>
                    <select value={layer.style} onChange={(event) => onScene((current) => updateLayer(current, layer.key, { style: event.target.value }))} aria-label="Text style" disabled={conflict}>
                      <option value="plain">Plain</option>
                      <option value="card">Card</option>
                      <option value="pill">Pill</option>
                      <option value="display">Title serif</option>
                      <option value="glass">Glass</option>
                      <option value="hud">Small label</option>
                      <option value="numeral">Giant number</option>
                    </select>
                  </label>
                  <label className="stage-field">
                    <span>Size</span>
                    <select value={layer.size} onChange={(event) => onScene((current) => updateLayer(current, layer.key, { size: event.target.value }))} aria-label="Text size" disabled={conflict}>
                      <option value="small">Small</option>
                      <option value="medium">Medium</option>
                      <option value="large">Large</option>
                    </select>
                  </label>
                  <label className="stage-field">
                    <span>Align</span>
                    <select value={layer.align ?? "left"} onChange={(event) => onScene((current) => updateLayer(current, layer.key, { align: event.target.value }))} aria-label="Text alignment" disabled={conflict}>
                      <option value="left">Left</option>
                      <option value="center">Center</option>
                      <option value="right">Right</option>
                    </select>
                  </label>
                </>
              )}
              <label className="stage-field">
                <span>Opacity</span>
                <input type="range" min="5" max="100" step="5" value={layer.opacity ?? 100} onChange={(event) => onScene((current) => updateLayer(current, layer.key, { opacity: Number(event.target.value) }), `layer-opacity:${layer.key}`)} aria-label="Opacity" disabled={conflict} />
              </label>
              <div className="stage-field stage-field--row">
                <span>Shows</span>
                <span className="stage-chip stage-chip--plain" data-testid="layer-when">{when}</span>
                <SecondsInput value={layer.start_ms} min={0} max={300} step={0.1} placeholder="start" label="Show from, in seconds" disabled={conflict} onCommit={(seconds) => onScene((current) => setLayerTimes(current, layer.key, seconds === null ? null : seconds * 1000, layer.end_ms ?? null))} />
                <SecondsInput value={layer.end_ms} min={0} max={300} step={0.1} placeholder="end" label="Show until, in seconds" disabled={conflict} onCommit={(seconds) => onScene((current) => setLayerTimes(current, layer.key, layer.start_ms ?? null, seconds === null ? null : seconds * 1000))} />
                <button type="button" className="studio-btn studio-btn--small" disabled={conflict || !scene.recording} onClick={() => onScene((current) => setLayerTimes(current, layer.key, Math.round(playheadMs ?? 0), layer.end_ms ?? null))} title="Start showing it at the playhead">
                  From here
                </button>
                <button type="button" className="studio-btn studio-btn--small" disabled={conflict || !scene.recording} onClick={() => onScene((current) => setLayerTimes(current, layer.key, layer.start_ms ?? null, Math.round(playheadMs ?? 0)))} title="Stop showing it at the playhead">
                  Until here
                </button>
                <button type="button" className="studio-btn studio-btn--small" disabled={conflict || (layer.start_ms === undefined && layer.end_ms === undefined)} onClick={() => onScene((current) => setLayerTimes(current, layer.key, null, null))}>
                  All scene
                </button>
              </div>
              <fieldset className="stage-motion" data-testid="layer-motion" disabled={conflict}>
                <legend>Motion</legend>
                <label className="stage-field">
                  <span>Comes in</span>
                  <select aria-label="How it comes in" value={layer.animate?.in ?? ""} onChange={(event) => onScene((current) => setLayerAnimation(current, layer.key, { in: event.target.value }), `motion:${layer.key}`)}>
                    {MOTION_CHOICES.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="stage-field">
                  <span>Goes out</span>
                  <select aria-label="How it goes out" value={layer.animate?.out ?? ""} onChange={(event) => onScene((current) => setLayerAnimation(current, layer.key, { out: event.target.value }), `motion:${layer.key}`)}>
                    {MOTION_CHOICES.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>
                {layer.kind === "text" ? (
                  <label className="stage-field">
                    <span>Text appears</span>
                    <select aria-label="How the text appears" value={layer.animate?.text ?? ""} onChange={(event) => onScene((current) => setLayerAnimation(current, layer.key, { text: event.target.value }), `motion:${layer.key}`)}>
                      <option value="">All at once</option>
                      <option value="word">Word by word</option>
                      <option value="letter">Letter by letter</option>
                    </select>
                  </label>
                ) : null}
                {layer.kind !== "shape" ? (
                  <label className="stage-field">
                    <span>Slow drift</span>
                    <select aria-label="Slow drift for as long as it shows" value={driftChoiceOf(layer)} onChange={(event) => onScene((current) => setLayerAnimation(current, layer.key, { drift: DRIFT_CHOICES.find((item) => item.id === event.target.value)?.value ?? null }), `motion:${layer.key}`)}>
                      {driftChoiceOf(layer) === "custom" ? <option value="custom">Custom</option> : null}
                      {DRIFT_CHOICES.map((item) => (<option key={item.id} value={item.id}>{item.label}</option>))}
                    </select>
                  </label>
                ) : null}
                <label className="stage-field">
                  <span>Speed</span>
                  <select aria-label="How long the motion takes" value={String(layer.animate?.ms ?? 600)} disabled={!layer.animate} onChange={(event) => onScene((current) => setLayerAnimation(current, layer.key, { ms: Number(event.target.value) }), `motion:${layer.key}`)}>
                    {[300, 600, 1000, 1500, 2000].map((value) => (
                      <option key={value} value={value}>
                        {value / 1000} s
                      </option>
                    ))}
                  </select>
                </label>
                <label className="stage-field">
                  <span>Feel</span>
                  <select aria-label="The feel of the motion" value={layer.animate?.ease ?? "out"} disabled={!layer.animate} onChange={(event) => onScene((current) => setLayerAnimation(current, layer.key, { ease: event.target.value }), `motion:${layer.key}`)}>
                    {EASE_CHOICES.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="stage-motion__note">Motion plays in the preview, the player and the video. The canvas keeps the layer still so you can move it.</p>
              </fieldset>
              <div className="stage-field stage-field--row stage-field--end">
                {layer.kind === "image" ? (
                  <button type="button" className="studio-btn studio-btn--small" onClick={() => replaceInput.current?.click()} disabled={conflict || uploading}>
                    Replace
                  </button>
                ) : null}
                <button type="button" className="studio-btn studio-btn--small" onClick={() => onScene((current) => reorderLayer(current, layer.key, 1))} disabled={conflict || !stacking.canForward} title={stacking.behind ? "Bring it in front of the diagram" : "Move it one step toward the front"}>
                  Bring forward
                </button>
                <button type="button" className="studio-btn studio-btn--small" onClick={() => onScene((current) => reorderLayer(current, layer.key, -1))} disabled={conflict || !stacking.canBack} title={stacking.behind ? "Move it one step further back" : "Move it back, and behind the diagram once it is at the bottom"}>
                  Send back
                </button>
                <span className="stage-field__note" data-testid="layer-position">{stacking.behind ? "Behind the diagram" : "In front of the diagram"}</span>
                <button type="button" className="studio-btn studio-btn--small studio-btn--danger" onClick={() => { onScene((current) => removeLayer(current, layer.key)); setSelected(null); }} disabled={conflict}>
                  Delete {layer.kind === "image" ? "picture" : layer.kind === "shape" ? "shape" : BLOCK_NAMES[layer.kind]?.toLowerCase() ?? "text"}
                </button>
              </div>
            </>
          ) : node ? (
            <>
              <label className="stage-field">
                <span>Name</span>
                <input ref={nameInput} type="text" value={node.label} maxLength={TOUR_LIMITS.labelLength} onChange={(event) => change((current) => renameNode(current, node.key, event.target.value), `node-label:${node.key}`)} autoComplete="off" disabled={conflict} aria-label="Node name" />
              </label>
              <form className="stage-field stage-field--row" onSubmit={connectTo}>
                <span>Connect to</span>
                <select value={target} onChange={(event) => setTarget(event.target.value)} aria-label="Connect to" disabled={conflict}>
                  <option value="">Choose a node</option>
                  {content.nodes.filter((item) => item.key !== node.key).map((item) => (
                    <option key={item.key} value={item.key}>
                      {item.label}
                    </option>
                  ))}
                </select>
                <button type="submit" className="studio-btn studio-btn--small" disabled={!target || conflict}>
                  Connect
                </button>
              </form>
              <div className="stage-field stage-field--row">
                <span>Code</span>
                {node.references.map((reference, i) => (
                  <span key={`${reference.path}-${reference.start_line}`} className="stage-chip" title={`${reference.path}, lines ${reference.start_line} to ${reference.end_line}`}>
                    {reference.path.split("/").pop()}:{reference.start_line}-{reference.end_line}
                    <button type="button" aria-label={`Remove the reference to ${reference.path} lines ${reference.start_line} to ${reference.end_line}`} onClick={() => change((current) => removeReference(current, node.key, i))} disabled={conflict}>
                      ×
                    </button>
                  </span>
                ))}
                <button type="button" className="studio-btn studio-btn--small" onClick={() => setPicking(true)} disabled={node.references.length >= TOUR_LIMITS.maxReferencesPerNode || conflict} aria-pressed={picking}>
                  Add code
                </button>
              </div>
              <div className="stage-field stage-field--row stage-field--end">
                {scene.recording ? (
                  <button type="button" className="studio-btn studio-btn--small" onClick={() => onHighlight(node.key)} disabled={conflict} title="Point the narration at this node from the playhead on">
                    Highlight at the playhead ({Math.floor((playheadMs ?? 0) / 1000)}s)
                  </button>
                ) : null}
                <button type="button" className="studio-btn studio-btn--small studio-btn--danger" onClick={() => { change((current) => removeNode(current, node.key)); setSelected(null); }} disabled={conflict}>
                  Delete node
                </button>
              </div>
            </>
          ) : edge ? (
            <>
              <p className="stage-field stage-field--text">
                {labelOf(edge.from)} to {labelOf(edge.to)}
              </p>
              <label className="stage-field">
                <span>Label</span>
                <input ref={edgeInput} type="text" value={edge.label ?? ""} maxLength={TOUR_LIMITS.labelLength} placeholder="For example: sends rows" onChange={(event) => change((current) => renameEdge(current, edge.key, event.target.value), `edge-label:${edge.key}`)} autoComplete="off" disabled={conflict} aria-label="Connection label" />
              </label>
              <div className="stage-field stage-field--row stage-field--end">
                <button type="button" className="studio-btn studio-btn--small studio-btn--danger" onClick={() => { change((current) => removeEdge(current, edge.key)); setSelected(null); }} disabled={conflict}>
                  Delete connection
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="stage-field stage-field--text">
                {content.nodes.length === 0 ? "Empty diagram. Add the first node." : "Click a node or a connection to change it."}
              </p>
              <div className="stage-field stage-field--row stage-field--end">
                <Link to={diagramAddress(diagramId, stripReturn(`${here.pathname}${here.search}`))} className="studio-btn studio-btn--small" data-testid="open-diagram-page-bar">
                  Open diagram page
                </Link>
                {usage > 1 ? (
                  <button type="button" className="studio-btn studio-btn--small" onClick={copyForThisScene} disabled={busy || conflict} title="Other scenes use this diagram. A copy changes only this scene.">
                    Make a copy for this scene
                  </button>
                ) : null}
                {others.length > 0 ? (
                  <select value={pick} onChange={(event) => { setPick(event.target.value); if (event.target.value) { onAssign(event.target.value); setPick(""); } }} aria-label="Use a different diagram">
                    <option value="">Use a different diagram</option>
                    {others.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                ) : null}
              </div>
            </>
          )}
          {message ? (
            <p className="stage-field stage-field--text stage-field--error" role="alert">
              {message}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="stage__viewport" ref={viewport} onDoubleClick={editing ? onDoubleClick : undefined} onDragOver={(event) => { if ([...event.dataTransfer.types].includes("Files")) event.preventDefault(); }} onDrop={(event) => { if (event.dataTransfer.files.length) { event.preventDefault(); addPictures(event.dataTransfer.files); } }}>
        {sceneView && showScene && scene.composition ? (
          <Suspense fallback={<p className="stage__empty" role="status">Loading the designed scene</p>}>
            <div className="monitor" data-testid="designed-stage">
              <div className="monitor__screen rstage">
                <SandboxedScene composition={scene.composition} pictureUrls={urls} durationMs={scene.duration_ms ?? scene.recording?.duration_ms ?? 3000} ms={ms} poster={!playing} index={index + 1} count={look.sceneCount ?? 1} style={resolveStyle(look.style)?.tokens ?? null} />
              </div>
            </div>
            <MonitorControls recorded={Boolean(scene.recording)} playing={Boolean(playing)} onTogglePlay={onTogglePlay} onPlayAll={onPlayAll} />
          </Suspense>
        ) : sceneView && showScene ? (
          <Suspense fallback={<p className="stage__empty" role="status">Loading the scene…</p>}>
            <RemotionStage
              scene={scene}
              diagram={content}
              urls={urls}
              segments={sceneSegments}
              look={look}
              sceneNumber={index + 1}
              ms={ms}
              playing={Boolean(playing)}
              interactive={!playing}
              selected={selected}
              onSelect={setSelected}
              onMoveLayer={(key, x, y) => onScene((current) => moveLayer(current, key, x, y), `layer-move:${key}`)}
              onResizeLayer={(key, w) => onScene((current) => resizeLayer(current, key, w), `layer-size:${key}`)}
              onMoveNode={(key, x, y) => change((current) => moveNode(current, key, x, y), `node-move:${key}`)}
              onAddNode={(spot) => addAt(spot.x - 60, spot.y - 20)}
              face={hasFace ? faceNode : null}
              faceLayout={hasFace && faceNode ? layout : null}
              onFace={hasFace && !conflict ? onFace : null}
              disabled={conflict}
            />
            <MonitorControls recorded={Boolean(scene.recording)} playing={Boolean(playing)} onTogglePlay={onTogglePlay} onPlayAll={onPlayAll} />
          </Suspense>
        ) : editing && content ? (
          <>
          <ReactFlow
            nodes={flowNodes}
            edges={flowEdges}
            className="dark"
            nodeTypes={nodeTypes}
            fitView
            fitViewOptions={{ padding: FIT_PADDING, maxZoom: 1.1 }}
            onNodesChange={onNodesChange}
            onNodeMouseEnter={(event, entered) => {
              const box = viewport.current?.getBoundingClientRect();
              const rect = event.currentTarget.getBoundingClientRect();
              if (box) showHover({ kind: "node", key: entered.id, x: rect.left + rect.width / 2 - box.left, top: rect.top - box.top, bottom: rect.bottom - box.top });
            }}
            onNodeMouseLeave={hideHover}
            onEdgeMouseEnter={(event, entered) => {
              const box = viewport.current?.getBoundingClientRect();
              if (box) showHover({ kind: "edge", key: entered.id, x: event.clientX - box.left, top: event.clientY - box.top - 8, bottom: event.clientY - box.top + 8 });
            }}
            onEdgeMouseLeave={hideHover}
            onNodeDragStart={() => setHover(null)}
            onMoveStart={() => setHover(null)}
            onNodeClick={(_event, clicked) => setSelected({ kind: "node", key: clicked.id })}
            onEdgeClick={(_event, clicked) => setSelected({ kind: "edge", key: clicked.id })}
            onPaneClick={() => setSelected(null)}
            onNodeDragStop={(_event, dragged) => change((current) => moveNode(current, dragged.id, dragged.position.x, dragged.position.y))}
            onConnect={(connection) => {
              const result = addEdge(wrap(content), connection.source, connection.target);
              if (result.key) diagram.edit(() => result.scene.diagram);
            }}
            onConnectEnd={onConnectEnd}
            nodesDraggable={!conflict}
            nodesConnectable={!conflict}
            zoomOnDoubleClick={false}
            deleteKeyCode={null}
            proOptions={{ hideAttribution: false }}
          >
            <Background />
            <Controls showInteractive={false} />
          </ReactFlow>
          {hover && !conflict && !(selected?.kind === hover.kind && selected.key === hover.key) ? (() => {
            const hoveredNode = hover.kind === "node" ? content.nodes.find((item) => item.key === hover.key) : null;
            const hoveredEdge = hover.kind === "edge" ? content.edges.find((item) => item.key === hover.key) : null;
            if (!hoveredNode && !hoveredEdge) return null;
            const below = hover.top < 46;
            const style = { left: Math.max(8, hover.x), top: below ? hover.bottom + 6 : hover.top - 6, transform: below ? "translate(-50%, 0)" : "translate(-50%, -100%)" };
            const focusLater = (ref) => setTimeout(() => { ref.current?.focus(); ref.current?.select?.(); }, 60);
            return (
              <div className="hover-tools" role="toolbar" aria-label={hoveredNode ? `Options for ${hoveredNode.label}` : "Options for this connection"} style={style} data-testid="hover-tools" data-kind={hover.kind} onMouseEnter={() => showHover(hover)} onMouseLeave={hideHover}>
                {hoveredNode ? (
                  <>
                    <button type="button" className="studio-btn studio-btn--small" onClick={() => { setSelected({ kind: "node", key: hoveredNode.key }); focusLater(nameInput); setHover(null); }}>
                      Rename
                    </button>
                    <button type="button" className="studio-btn studio-btn--small" disabled={hoveredNode.references.length >= TOUR_LIMITS.maxReferencesPerNode} onClick={() => { setSelected({ kind: "node", key: hoveredNode.key }); setPicking(true); setHover(null); }}>
                      Add code
                    </button>
                    {scene.recording ? (
                      <button type="button" className="studio-btn studio-btn--small" onClick={() => { onHighlight(hoveredNode.key); setHover(null); }} title="Point the narration at this box from the playhead on">
                        Highlight
                      </button>
                    ) : null}
                    <button type="button" className="studio-btn studio-btn--small studio-btn--danger" onClick={() => { change((current) => removeNode(current, hoveredNode.key)); setSelected(null); setHover(null); }}>
                      Delete
                    </button>
                  </>
                ) : (
                  <>
                    <button type="button" className="studio-btn studio-btn--small" onClick={() => { setSelected({ kind: "edge", key: hoveredEdge.key }); focusLater(edgeInput); setHover(null); }}>
                      Label
                    </button>
                    <button type="button" className="studio-btn studio-btn--small studio-btn--danger" onClick={() => { change((current) => removeEdge(current, hoveredEdge.key)); setSelected(null); setHover(null); }}>
                      Delete
                    </button>
                  </>
                )}
              </div>
            );
          })() : null}
          {content.nodes.length === 0 ? (
            <p className="stage__hint" data-testid="canvas-hint">
              Double-click here to add the first box. Drag from a box's dot to another box to connect them.
            </p>
          ) : null}
          </>
        ) : diagramId && diagram.status === "loading" ? (
          <p className="stage__empty" role="status">Loading the diagram…</p>
        ) : diagramId && diagram.status !== "ready" ? (
          <div className="stage__empty">
            <p role="alert">This scene's diagram couldn't be loaded.</p>
            {others.length > 0 || true ? (
              <button type="button" className="studio-btn studio-btn--primary" onClick={() => onAssign(null)}>
                Remove it from this scene
              </button>
            ) : null}
          </div>
        ) : (
          <div className={`stage__empty${(scene.layers ?? []).length ? " stage__empty--quiet" : ""}`}>
            <p>{(scene.layers ?? []).length ? "No diagram on this scene." : "This scene has no diagram yet."}</p>
            <button type="button" className="studio-btn studio-btn--primary" onClick={start} disabled={busy || disabled}>
              Start a diagram
            </button>
            <button type="button" className="studio-btn" onClick={useSample} disabled={busy || disabled} title="A made up four step diagram with every box highlighted in turn. Replace it before you share the video." data-testid="use-sample">
              Use a sample diagram
            </button>
            {others.length > 0 ? (
              <select value={pick} onChange={(event) => { if (event.target.value) onAssign(event.target.value); }} aria-label="Or use a diagram from your library">
                <option value="">Or use one from your library</option>
                {others.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            ) : null}
            {message ? <p role="alert">{message}</p> : null}
          </div>
        )}
        {editing ? (
        <StageLayers
          layers={scene.layers ?? []}
          urls={urls}
          ms={ms}
          editable
          selectedKey={selected?.kind === "layer" ? selected.key : null}
          onSelect={(key) => setSelected({ kind: "layer", key })}
          onMove={(key, x, y) => onScene((current) => moveLayer(current, key, x, y), `layer-move:${key}`)}
          onResize={(key, w) => onScene((current) => resizeLayer(current, key, w), `layer-size:${key}`)}
        />
        ) : null}
        {words.length > 0 && !sceneView ? (
          <p className="player__caption stage__caption" data-testid="stage-caption" aria-hidden="true">
            {words.map((word, i) => (
              <span key={`${word.start}-${i}`} className="cap-word" data-active={i === spoken ? "true" : "false"}>
                {word.text}{" "}
              </span>
            ))}
          </p>
        ) : null}
        {picking && node ? (
          <ModalPanel label={`Point ${node.label} at code`} onClose={() => setPicking(false)} wide>
            {files.status === "loading" ? <p role="status">Loading the repository's files…</p> : null}
            {files.status === "error" ? <p role="alert">The repository's files didn't load.</p> : null}
            {files.status === "ready" ? <ReferencePicker snapshotId={diagram.diagram.snapshot_id} files={files.files} nodeLabel={node.label} onAdd={addRef} onCancel={() => setPicking(false)} /> : null}
            {files.status !== "ready" ? (
              <button type="button" className="studio-btn studio-btn--small" onClick={() => setPicking(false)}>
                Close
              </button>
            ) : null}
          </ModalPanel>
        ) : null}
      </div>
      {recordingOpen ? (
        <StageRecorder
          tourId={tourId}
          scene={scene}
          diagram={content}
          layout={layout}
          sharedWith={sharedWith}
          onLive={onLive}
          onLayout={(next) => setLayout(next, `camera:${scene.key}`)}
          onFace={onFace}
          onNotes={(notes) => onScene((current) => ({ ...current, notes }), `notes:${scene.key}`)}
          onClose={() => setRecordingOpen(false)}
          onSaved={(recording) => {
            onScene(({ trim: _trim, cuts: _cuts, voice: _voice, ...rest }) => ({ ...rest, recording, ...(diagram.diagram?.revision ? { confirmed_revision: diagram.diagram.revision } : {}) }));
            chooseView("scene");
          }}
        />
      ) : null}
      <div className="stage__bar">
        <strong>
          {index + 1}. {scene.title || "Untitled scene"}
        </strong>
        <span>{scene.recording ? "Recorded" : "Not recorded yet"}</span>
        <Link to={`/tours/${tourId}/scenes/${scene.key}`} className="studio-btn studio-btn--small">
          Open this scene
        </Link>
      </div>
    </div>
  );
}

// The designed blocks a plan makes. They are drawn by the video and edited by making the plan again, not here.
const BLOCK_KINDS = ["result", "steps", "stats"];
const BLOCK_NAMES = { result: "Result card", steps: "Step cards", stats: "Figures" };
export default function StageWorkspace(props) {
  if (!props.scene) {
    return (
      <div className="stage stage--empty">
        <p>Add a scene to see it here.</p>
      </div>
    );
  }
  return (
    <ReactFlowProvider>
      <Workspace {...props} />
    </ReactFlowProvider>
  );
}
