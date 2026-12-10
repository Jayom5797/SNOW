import { Background, Controls, ReactFlow, ReactFlowProvider, useNodesState, useReactFlow } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { TOUR_LIMITS } from "../../../../shared/tour-schema.js";
import useDiagram from "../../hooks/useDiagram.js";
import { activeWordIndex, wordsOfSegment } from "../../lib/captions.js";
import { addEdge, addNodeAt, addNodeFrom, addReference, moveNode, removeEdge, removeNode, removeReference, renameEdge, renameNode } from "../../lib/diagram.js";
import { createDiagram, duplicateDiagram } from "../../lib/diagramLibrary.js";
import { backend } from "../../lib/backend.js";
import { loadAllFiles } from "../../pages/RepositoryPage.jsx";
import ReferencePicker from "../tours/ReferencePicker.jsx";

const wrap = (diagram) => ({ diagram, highlights: [] });
const NONE = "none"; // not a diagram id: the hook answers "missing" without asking the server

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

function Workspace({ tourId, scene, index, repositoryId, library, lit, ms, segments, playheadMs, onAssign, onHighlight, disabled }) {
  const flow = useReactFlow();
  const viewport = useRef(null);
  const nameInput = useRef(null);
  const diagramId = scene?.diagram_id ?? null;
  const diagram = useDiagram(diagramId ?? NONE);
  const content = diagram.status === "ready" ? diagram.content : null;
  const [selected, setSelected] = useState(null); // { kind: "node" | "edge", key }
  const [picking, setPicking] = useState(false);
  const [justAdded, setJustAdded] = useState(null);
  const [target, setTarget] = useState("");
  const [usage, setUsage] = useState(null);
  const [pick, setPick] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [flowNodes, setFlowNodes, onNodesChange] = useNodesState([]);
  const files = useSnapshotFiles(diagram.diagram?.snapshot_id, picking);
  const conflict = disabled || diagram.save === "conflict";
  const full = (content?.nodes.length ?? 0) >= TOUR_LIMITS.maxNodesPerScene;

  // Another scene or another diagram starts with nothing selected.
  useEffect(() => {
    setSelected(null);
    setPicking(false);
    setMessage("");
  }, [scene?.key, diagramId]);
  // A removed node can't stay selected.
  useEffect(() => {
    if (selected && content && !(selected.kind === "node" ? content.nodes : content.edges).some((item) => item.key === selected.key)) setSelected(null);
  }, [content, selected]);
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
    setFlowNodes(content.nodes.map((node) => ({ id: node.key, position: { x: node.x, y: node.y }, data: { label: node.label }, selected: selected?.kind === "node" && selected.key === node.key, className: classFor(node.key, "node") })));
  }, [content, selected, lit]);
  const flowEdges = useMemo(
    () => (content ? content.edges.map((edge) => ({ id: edge.key, source: edge.from, target: edge.to, label: edge.label, selected: selected?.kind === "edge" && selected.key === edge.key, markerEnd: { type: "arrowclosed" }, className: classFor(edge.key, "edge"), animated: Boolean(lit?.edges.includes(edge.key)) })) : []),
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

  function addAt(x, y, from = null) {
    if (!content || full || conflict) return;
    const made = from ? addNodeFrom(wrap(content), from, x, y) : addNodeAt(wrap(content), x, y);
    if (!made.key) return;
    diagram.edit(() => made.scene.diagram);
    setSelected({ kind: "node", key: made.key });
    setJustAdded(made.key);
  }
  function addInMiddle() {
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
    if ((event.key !== "Delete" && event.key !== "Backspace") || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName) || !selected || conflict) return;
    event.preventDefault();
    if (selected.kind === "node") change((current) => removeNode(current, selected.key));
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

  return (
    <div className="stage" data-testid="studio-stage" onKeyDown={onKeyDown}>
      {content ? (
        <div className="stage-tools" role="toolbar" aria-label="Diagram tools">
          <button type="button" className="studio-btn studio-btn--primary studio-btn--small" onClick={addInMiddle} disabled={full || conflict} title="Add a node. You can also double-click the canvas.">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
            Add a node
          </button>
          <button type="button" className="studio-btn studio-btn--small" onClick={diagram.undo} disabled={!diagram.canUndo || conflict} aria-label="Undo the last diagram change">
            Undo diagram
          </button>
          <button type="button" className="studio-btn studio-btn--small" onClick={diagram.redo} disabled={!diagram.canRedo || conflict} aria-label="Redo the diagram change">
            Redo diagram
          </button>
          <span className="stage-tools__hint">Double-click the canvas to add a node. Drag from a node's dot onto empty space to add a connected one.</span>
          <span className="stage-tools__save" data-testid="diagram-save" data-state={diagram.save} role="status">
            {{ saving: "Saving the diagram…", dirty: "Unsaved diagram changes", failed: "The diagram was not saved", conflict: "The diagram was changed in another tab", invalid: "The diagram has a problem" }[diagram.save] ?? "Diagram saved"}
          </span>
          <span className="stage-tools__name" title="The diagram this scene shows">
            {diagram.diagram.name}
            {usage > 1 ? ` · shared by ${usage} scenes` : ""}
          </span>
        </div>
      ) : null}

      {content ? (
        <div className="stage-inspector" role="region" aria-label={node ? `Node ${node.label}` : edge ? "Connection" : "Diagram"} data-kind={node ? "node" : edge ? "edge" : "diagram"}>
          {node ? (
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
                <input type="text" value={edge.label ?? ""} maxLength={TOUR_LIMITS.labelLength} placeholder="For example: sends rows" onChange={(event) => change((current) => renameEdge(current, edge.key, event.target.value), `edge-label:${edge.key}`)} autoComplete="off" disabled={conflict} aria-label="Connection label" />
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

      <div className="stage__viewport" ref={viewport} onDoubleClick={onDoubleClick}>
        {content ? (
          <ReactFlow
            nodes={flowNodes}
            edges={flowEdges}
            className="dark"
            fitView
            fitViewOptions={{ padding: 0.3, maxZoom: 1.1 }}
            onNodesChange={onNodesChange}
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
          <div className="stage__empty">
            <p>This scene has no diagram yet.</p>
            <button type="button" className="studio-btn studio-btn--primary" onClick={start} disabled={busy || disabled}>
              Start a diagram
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
        {words.length > 0 ? (
          <p className="player__caption stage__caption" data-testid="stage-caption" aria-hidden="true">
            {words.map((word, i) => (
              <span key={`${word.start}-${i}`} className="cap-word" data-active={i === spoken ? "true" : "false"}>
                {word.text}{" "}
              </span>
            ))}
          </p>
        ) : null}
        {picking && node ? (
          <div className="stage-picker" role="dialog" aria-label={`Point ${node.label} at code`}>
            {files.status === "loading" ? <p role="status">Loading the repository's files…</p> : null}
            {files.status === "error" ? <p role="alert">The repository's files didn't load.</p> : null}
            {files.status === "ready" ? <ReferencePicker snapshotId={diagram.diagram.snapshot_id} files={files.files} nodeLabel={node.label} onAdd={addRef} onCancel={() => setPicking(false)} /> : null}
            {files.status !== "ready" ? (
              <button type="button" className="studio-btn studio-btn--small" onClick={() => setPicking(false)}>
                Close
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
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
