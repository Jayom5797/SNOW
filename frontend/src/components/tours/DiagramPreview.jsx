import { Background, ReactFlow } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useMemo } from "react";
import { edgeHandles } from "../../lib/diagram.js";
import { flowNode, nodeTypes } from "./CodeNode.jsx";

// A read-only picture of a diagram, for showing it next to a recording. It can't be dragged or
// edited. The same component is meant to draw the diagram in the tour player.
// `quiet` leaves out the "no nodes yet" note, for a scene that is a text card.
// `highlight` is { nodes: [key], edges: [key] } or null. With one, those parts stand out and the
// rest dims, which is how the narration points at what it is talking about.
export default function DiagramPreview({ diagram, label = "Diagram", highlight = null, onNodeClick = null, quiet = false }) {
  const lit = highlight && (highlight.nodes.length > 0 || highlight.edges.length > 0) ? highlight : null;
  const nodes = useMemo(
    () => (diagram?.nodes ?? []).map((node) => flowNode(node, { draggable: false, selectable: false, connectable: false, className: lit ? (lit.nodes.includes(node.key) ? "node-on" : "node-dim") : undefined })),
    [diagram, lit],
  );
  const edges = useMemo(
    () => {
      const at = new Map((diagram?.nodes ?? []).map((node) => [node.key, node]));
      return (diagram?.edges ?? []).map((edge) => ({ id: edge.key, source: edge.from, target: edge.to, label: edge.label, type: "smoothstep", pathOptions: { borderRadius: 8 }, markerEnd: { type: "arrowclosed" }, className: lit ? (lit.edges.includes(edge.key) ? "edge-on" : "edge-dim") : undefined, animated: Boolean(lit?.edges.includes(edge.key)), ...(at.get(edge.from) && at.get(edge.to) ? edgeHandles(at.get(edge.from), at.get(edge.to)) : {}) }));
    },
    [diagram, lit],
  );
  if (!diagram || nodes.length === 0) {
    // A text card has no diagram on purpose, so it says nothing about it.
    if (quiet) return null;
    return <p className="diagram-preview__empty">This diagram has no nodes yet.</p>;
  }
  return (
    <div className="diagram-preview" data-clickable={onNodeClick ? "true" : "false"} data-highlighting={lit ? "true" : "false"} role="group" aria-label={`${label}: ${nodes.map((node) => node.data.label).join(", ")}`}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        className="dark"
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: "10%", maxZoom: 1.1 }}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        nodesFocusable={Boolean(onNodeClick)}
        edgesFocusable={false}
        onNodeClick={onNodeClick ? (_event, node) => onNodeClick(node.id) : undefined}
        panOnDrag={false}
        zoomOnScroll={false}
        zoomOnPinch={false}
        zoomOnDoubleClick={false}
        preventScrolling={false}
      >
        <Background />
      </ReactFlow>
    </div>
  );
}
