import { Handle, Position } from "@xyflow/react";

const baseName = (path) => String(path ?? "").split("/").pop();

/** "main.py 3-5", the first reference of a node, short enough to sit under its name. */
export function referenceText(reference) {
  const range = reference.end_line > reference.start_line ? `${reference.start_line}-${reference.end_line}` : `${reference.start_line}`;
  return `${baseName(reference.path)} ${range}`;
}

/**
 * A diagram box: its name, and under it the code it points at. A box with no code says so in the editor
 * (`data.showEmpty`), and says nothing in the player, where a viewer cannot fix it. Connections run left to right.
 */
export default function CodeNode({ data }) {
  const references = data.references ?? [];
  return (
    <div className="code-node" data-has-code={references.length > 0 ? "true" : "false"}>
      <Handle type="target" position={Position.Left} />
      <span className="code-node__label">{data.label}</span>
      {references.length > 0 ? (
        <span className="code-node__code" title={references.map(referenceText).join(", ")}>
          {referenceText(references[0])}
          {references.length > 1 ? ` +${references.length - 1}` : ""}
        </span>
      ) : data.showEmpty ? (
        <span className="code-node__code code-node__code--none">No code linked</span>
      ) : null}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

// One object, so React Flow does not see a new set of node types on every render.
export const nodeTypes = { code: CodeNode };

/** A diagram node as React Flow draws it. */
export const flowNode = (node, extra = {}, showEmpty = false) => ({
  id: node.key,
  type: "code",
  position: { x: node.x, y: node.y },
  data: { label: node.label, references: node.references ?? [], showEmpty },
  ...extra,
});
