import { Background, ReactFlow } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useMemo } from "react";

// A read-only picture of a diagram, for showing it next to a recording. It can't be dragged or
// edited. The same component is meant to draw the diagram in the tour player.
export default function DiagramPreview({ diagram, label = "Diagram" }) {
  const nodes = useMemo(() => (diagram?.nodes ?? []).map((node) => ({ id: node.key, position: { x: node.x, y: node.y }, data: { label: node.label }, draggable: false, selectable: false, connectable: false })), [diagram]);
  const edges = useMemo(() => (diagram?.edges ?? []).map((edge) => ({ id: edge.key, source: edge.from, target: edge.to, label: edge.label, markerEnd: { type: "arrowclosed" } })), [diagram]);
  if (!diagram || nodes.length === 0) {
    return <p className="diagram-preview__empty">This diagram has no nodes yet.</p>;
  }
  return (
    <div className="diagram-preview" role="img" aria-label={`${label}: ${nodes.map((node) => node.data.label).join(", ")}`}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        className="dark"
        fitView
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        panOnDrag={false}
        zoomOnScroll={false}
        zoomOnPinch={false}
        zoomOnDoubleClick={false}
        preventScrolling={false}
        proOptions={{ hideAttribution: true }}
      >
        <Background />
      </ReactFlow>
    </div>
  );
}
