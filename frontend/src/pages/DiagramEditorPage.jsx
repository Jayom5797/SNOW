import { Background, Controls, ReactFlow, useNodesState } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { TOUR_LIMITS, nextKey } from "../../../shared/tour-schema.js";
import AccountLayout from "../components/account/AccountLayout.jsx";
import { flowNode, nodeTypes } from "../components/tours/CodeNode.jsx";
import UsedIn from "../components/diagrams/UsedIn.jsx";
import PageTrail from "../components/nav/PageTrail.jsx";
import ReferencePicker from "../components/tours/ReferencePicker.jsx";
import UndoRedo from "../components/tours/UndoRedo.jsx";
import useDiagram from "../hooks/useDiagram.js";
import { addEdge, addNode, edgeHandles, addReference, moveNode, removeEdge, removeNode, removeReference, renameEdge, renameNode } from "../lib/diagram.js";
import { loadAllFiles } from "./RepositoryPage.jsx";

function useSnapshotFiles(snapshotId) {
  const [state, setState] = useState({ status: "loading", files: [] });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!snapshotId) return undefined;
    let stale = false;
    setState({ status: "loading", files: [] });
    loadAllFiles(snapshotId)
      .then((rows) => {
        if (!stale) setState({ status: "ready", files: rows.filter((row) => row.language !== "image") });
      })
      .catch(() => {
        if (!stale) setState({ status: "error", files: [] });
      });
    return () => {
      stale = true;
    };
  }, [snapshotId, attempt]);
  return { ...state, retry: () => setAttempt((current) => current + 1) };
}

function SaveLine({ save, problems }) {
  if (save === "conflict") return <p className="save-status save-status--bad" role="alert">This diagram was changed in another tab, so these edits can't be saved. Reload the page to see the latest version.</p>;
  if (save === "failed") return <p className="save-status save-status--bad" role="alert">Your last change couldn't be saved. It is still on this page, and it will be tried again with your next change.</p>;
  if (save === "invalid") {
    return (
      <p className="save-status save-status--bad" role="alert">
        Not saved: {problems[0]?.message}
      </p>
    );
  }
  return (
    <p className="save-status" role="status">
      {save === "saving" ? "Saving..." : save === "dirty" ? "Unsaved changes" : "All changes saved"}
    </p>
  );
}

function NodePanel({ scene, node, files, snapshotId, onChange, onSelect }) {
  const [confirming, setConfirming] = useState(false);
  const [picking, setPicking] = useState(false);
  const [target, setTarget] = useState("");
  const [edgeLabel, setEdgeLabel] = useState("");
  const [message, setMessage] = useState("");

  // A different node starts with a clean panel.
  useEffect(() => {
    setConfirming(false);
    setPicking(false);
    setTarget("");
    setEdgeLabel("");
    setMessage("");
  }, [node.key]);

  const others = scene.diagram.nodes.filter((candidate) => candidate.key !== node.key);
  const labelOf = (key) => scene.diagram.nodes.find((candidate) => candidate.key === key)?.label ?? key;
  const outgoing = scene.diagram.edges.filter((edge) => edge.from === node.key);
  const incoming = scene.diagram.edges.filter((edge) => edge.to === node.key);

  function connect(event) {
    event.preventDefault();
    const result = addEdge(scene, node.key, target, edgeLabel.trim());
    if (!result.key) {
      setMessage(result.reason);
      return;
    }
    onChange(() => result.scene);
    setTarget("");
    setEdgeLabel("");
    setMessage("");
  }

  function addRef(reference) {
    const result = addReference(scene, node.key, reference);
    if (!result.added) return { ok: false, reason: result.reason };
    onChange(() => result.scene);
    setPicking(false);
    return { ok: true };
  }

  return (
    <section className="node-panel" aria-label={`Node ${node.label}`}>
      <div className="auth-field">
        <label htmlFor="node-label">Node name</label>
        <input id="node-label" type="text" value={node.label} maxLength={TOUR_LIMITS.labelLength} onChange={(event) => onChange((current) => renameNode(current, node.key, event.target.value), `node-label:${node.key}`)} autoComplete="off" />
      </div>

      <h3>Connections</h3>
      <ul className="node-panel__list">
        {outgoing.map((edge) => (
          <li key={edge.key}>
            <span>To {labelOf(edge.to)}</span>
            <label className="visually-hidden" htmlFor={`edge-${edge.key}`}>
              Label of the connection to {labelOf(edge.to)}
            </label>
            <input id={`edge-${edge.key}`} type="text" value={edge.label ?? ""} maxLength={TOUR_LIMITS.labelLength} placeholder="Label (optional)" onChange={(event) => onChange((current) => renameEdge(current, edge.key, event.target.value), `edge-label:${edge.key}`)} autoComplete="off" />
            <button type="button" className="auth-button auth-button--ghost" onClick={() => onChange((current) => removeEdge(current, edge.key))} aria-label={`Remove the connection to ${labelOf(edge.to)}`}>
              Remove
            </button>
          </li>
        ))}
        {incoming.map((edge) => (
          <li key={edge.key}>
            <span>From {labelOf(edge.from)}</span>
            <button type="button" className="auth-button auth-button--ghost" onClick={() => onChange((current) => removeEdge(current, edge.key))} aria-label={`Remove the connection from ${labelOf(edge.from)}`}>
              Remove
            </button>
          </li>
        ))}
      </ul>
      {outgoing.length + incoming.length === 0 ? <p className="acct-note">No connections yet.</p> : null}
      {others.length > 0 ? (
        <form className="node-panel__connect" onSubmit={connect}>
          <div className="auth-field">
            <label htmlFor="connect-to">Connect to</label>
            <select id="connect-to" value={target} onChange={(event) => { setTarget(event.target.value); setMessage(""); }}>
              <option value="">Choose a node</option>
              {others.map((candidate) => (
                <option key={candidate.key} value={candidate.key}>
                  {candidate.label}
                </option>
              ))}
            </select>
          </div>
          <div className="auth-field">
            <label htmlFor="connect-label">Label (optional)</label>
            <input id="connect-label" type="text" value={edgeLabel} maxLength={TOUR_LIMITS.labelLength} onChange={(event) => setEdgeLabel(event.target.value)} autoComplete="off" />
          </div>
          <button type="submit" className="auth-button auth-button--ghost" disabled={!target}>
            Connect
          </button>
        </form>
      ) : (
        <p className="acct-note">Add a second node to connect them.</p>
      )}
      {message ? (
        <p className="auth-message auth-message--error" role="alert">
          {message}
        </p>
      ) : null}

      <h3>Code references</h3>
      {node.references.length === 0 ? <p className="acct-note">This node doesn't point at any code yet.</p> : null}
      <ul className="node-panel__list">
        {node.references.map((reference, index) => (
          <li key={`${reference.path}-${reference.start_line}-${reference.end_line}`}>
            <span>
              <code>{reference.path}</code>, lines {reference.start_line} to {reference.end_line}
              {reference.symbol ? `, ${reference.symbol}` : ""}
            </span>
            <button type="button" className="auth-button auth-button--ghost" onClick={() => onChange((current) => removeReference(current, node.key, index))} aria-label={`Remove the reference to ${reference.path} lines ${reference.start_line} to ${reference.end_line}`}>
              Remove
            </button>
          </li>
        ))}
      </ul>
      {picking ? (
        <ReferencePicker snapshotId={snapshotId} files={files} nodeLabel={node.label} onAdd={addRef} onCancel={() => setPicking(false)} />
      ) : (
        <button type="button" className="auth-button auth-button--ghost" onClick={() => setPicking(true)} disabled={node.references.length >= TOUR_LIMITS.maxReferencesPerNode || files.length === 0}>
          Add a code reference
        </button>
      )}
      {node.references.length >= TOUR_LIMITS.maxReferencesPerNode ? <p className="acct-note">A node can have up to {TOUR_LIMITS.maxReferencesPerNode} code references.</p> : null}

      <div className="node-panel__danger">
        {confirming ? (
          <span role="group" aria-label="Confirm deleting this node">
            <button type="button" className="auth-button auth-button--ghost" onClick={() => { onChange((current) => removeNode(current, node.key)); onSelect(null); }}>
              Delete node and its connections
            </button>
            <button type="button" className="auth-button auth-button--ghost" onClick={() => setConfirming(false)}>
              Keep it
            </button>
          </span>
        ) : (
          <button type="button" className="auth-button auth-button--ghost" onClick={() => setConfirming(true)}>
            Delete node
          </button>
        )}
      </div>
    </section>
  );
}

function DiagramEditor({ diagramId }) {
  const diagramState = useDiagram(diagramId);
  const snapshotId = diagramState.diagram?.snapshot_id ?? null;
  const library = useSnapshotFiles(snapshotId);
  const [selected, setSelected] = useState(null);
  const [name, setName] = useState("");
  const [nameMessage, setNameMessage] = useState("");
  const content = diagramState.content;
  useEffect(() => {
    if (diagramState.diagram) setName(diagramState.diagram.name);
  }, [diagramState.diagram?.name]);

  // React Flow wants its own node objects. They are rebuilt when the saved diagram changes, and
  // changed in place while a node is being dragged. The final position is written on drop.
  const [flowNodes, setFlowNodes, onNodesChange] = useNodesState([]);
  useEffect(() => {
    if (!content) return;
    setFlowNodes(content.nodes.map((node) => flowNode(node, { selected: node.key === selected }, true)));
  }, [content, selected]);
  const flowEdges = useMemo(
    () => {
      if (!content) return [];
      const at = new Map(content.nodes.map((node) => [node.key, node]));
      return content.edges.map((edge) => ({ id: edge.key, source: edge.from, target: edge.to, label: edge.label, type: "smoothstep", pathOptions: { borderRadius: 8 }, markerEnd: { type: "arrowclosed" }, ...(at.get(edge.from) && at.get(edge.to) ? edgeHandles(at.get(edge.from), at.get(edge.to)) : {}) }));
    },
    [content],
  );

  if (diagramState.status === "loading") return <p className="acct-notice" role="status">Loading the diagram...</p>;
  if (diagramState.status === "missing" || diagramState.status === "error") {
    return (
      <div className="acct-notice" role="alert">
        <p>{diagramState.status === "missing" ? "That diagram wasn't found. It may belong to another account, or it was deleted." : "The diagram didn't load. Check your connection and try again."}</p>
        {diagramState.status === "error" ? (
          <button type="button" className="auth-button auth-button--ghost" onClick={diagramState.reload}>
            Try again
          </button>
        ) : null}
        <Link to="/diagrams">Back to your diagrams</Link>
      </div>
    );
  }

  // The editing helpers work on a scene-shaped object; a library diagram is wrapped in one.
  const wrap = (diagram) => ({ diagram, highlights: [] });
  const change = (apply, group = null) => diagramState.edit((current) => apply(wrap(current)).diagram, group);
  const scene = wrap(content);
  const node = content.nodes.find((candidate) => candidate.key === selected) ?? null;
  const full = content.nodes.length >= TOUR_LIMITS.maxNodesPerScene;
  const repository = diagramState.diagram.repository ? `${diagramState.diagram.repository.github_owner}/${diagramState.diagram.repository.github_name}` : "its repository";
  const commit = diagramState.diagram.snapshot?.commit_sha?.slice(0, 7);

  async function saveName(event) {
    event.preventDefault();
    const result = await diagramState.rename(name);
    setNameMessage(result.ok ? "Name saved." : result.message);
  }

  function add() {
    const key = nextKey("node", content.nodes.map((candidate) => candidate.key));
    change((current) => addNode(current).scene);
    setSelected(key);
  }

  function connectByDrag(connection) {
    const result = addEdge(scene, connection.source, connection.target);
    if (result.key) change(() => result.scene);
  }

  return (
    <div className="scene-editor">
      <header className="scene-editor__head">
        <PageTrail items={[{ label: "Diagrams", to: "/diagrams" }, { label: diagramState.diagram.name }]} fallback={{ to: "/diagrams", label: "Back to your diagrams" }} />
        <SaveLine save={diagramState.save} problems={diagramState.problems} />
        <UndoRedo history={diagramState} />
      </header>
      <form className="editor__name" onSubmit={saveName}>
        <label htmlFor="diagram-name">Diagram name</label>
        <div>
          <input id="diagram-name" type="text" value={name} onChange={(event) => { setName(event.target.value); setNameMessage(""); }} maxLength={TOUR_LIMITS.diagramNameLength} autoComplete="off" />
          <button type="submit" className="auth-button auth-button--ghost" disabled={!name.trim() || name.trim() === diagramState.diagram.name}>
            Save name
          </button>
        </div>
        {nameMessage ? <p className="auth-message auth-message--info" role="status">{nameMessage}</p> : null}
      </form>
      <p className="editor__about">
        On <strong>{repository}</strong>
        {commit ? (
          <>
            , commit <code>{commit}</code>
          </>
        ) : null}
        .{" "}
        {diagramState.usage > 0 ? (
          <strong data-testid="usage">Used in {diagramState.usage === 1 ? "1 scene" : `${diagramState.usage} scenes`}. Changes here apply to every scene that uses it.</strong>
        ) : (
          "Not used in any scene yet."
        )}
      </p>
      <UsedIn diagramId={diagramState.diagram.id} count={diagramState.usage} />
      <p className="acct-note">
        Add the parts of the system this diagram explains, connect them, and point each one at code. Select a node in the list or on the canvas to edit it. Drag nodes to arrange them.
      </p>
      {library.status === "error" ? (
        <div className="acct-notice" role="alert">
          <p>The repository's files didn't load, so code can't be picked yet.</p>
          <button type="button" className="auth-button auth-button--ghost" onClick={library.retry}>
            Try again
          </button>
        </div>
      ) : null}
      <div className="scene-editor__body">
        <div className="scene-editor__canvas" aria-label="Diagram canvas. The node list has the same content for keyboard use.">
          <ReactFlow
            nodes={flowNodes}
            edges={flowEdges}
            className="dark"
            nodeTypes={nodeTypes}
            fitView
            fitViewOptions={{ padding: "12%", maxZoom: 1.1 }}
            onNodesChange={onNodesChange}
            onNodeClick={(_event, clicked) => setSelected(clicked.id)}
            onNodeDragStop={(_event, dragged) => change((current) => moveNode(current, dragged.id, dragged.position.x, dragged.position.y))}
            onConnect={connectByDrag}
            onPaneClick={() => setSelected(null)}
            deleteKeyCode={null}
              >
            <Background />
            <Controls showInteractive={false} />
          </ReactFlow>
          {content.nodes.length === 0 ? <p className="scene-editor__empty">Nothing here yet. Use "Add a node" to start.</p> : null}
        </div>
        <div className="scene-editor__side">
          <button type="button" className="auth-button auth-button--primary" onClick={add} disabled={full || diagramState.save === "conflict"}>
            Add a node
          </button>
          {full ? <p className="acct-note">A diagram can have up to {TOUR_LIMITS.maxNodesPerScene} nodes.</p> : null}
          <ul className="scene-editor__nodes" aria-label="Nodes in this diagram">
            {content.nodes.map((candidate) => (
              <li key={candidate.key}>
                <button type="button" onClick={() => setSelected(candidate.key)} aria-current={candidate.key === selected ? "true" : undefined}>
                  {candidate.label || "(no name)"}
                  <span className="picker__kind">{candidate.references.length === 1 ? "1 reference" : `${candidate.references.length} references`}</span>
                </button>
              </li>
            ))}
          </ul>
          {node ? (
            <NodePanel scene={scene} node={node} files={library.files} snapshotId={snapshotId} onChange={change} onSelect={setSelected} />
          ) : content.nodes.length > 0 ? (
            <p className="acct-note">Select a node to edit it.</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default function DiagramEditorPage() {
  const { id } = useParams();
  return (
    <AccountLayout title="Diagram" intro="Changes are saved as you make them.">
      {() => <DiagramEditor diagramId={id} />}
    </AccountLayout>
  );
}
