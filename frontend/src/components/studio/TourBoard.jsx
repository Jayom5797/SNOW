import { Background, Controls, Handle, MarkerType, Position, ReactFlow, ReactFlowProvider, useNodesState, useReactFlow } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { CARD, boardSlots, cardStatus, columnsFor, firstWords, miniDiagram, nearestSlot } from "../../lib/board.js";

// A diagram as small plain shapes. A box that points at code is drawn brighter.
function MiniDiagram({ content }) {
  const small = useMemo(() => miniDiagram(content), [content]);
  if (!small) return null;
  return (
    <svg className="board-card__diagram" viewBox={small.viewBox} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      {small.lines.map((line) => (
        <line key={line.key} x1={line.x1} y1={line.y1} x2={line.x2} y2={line.y2} />
      ))}
      {small.boxes.map((box) => (
        <rect key={box.key} x={box.x} y={box.y} width={box.width} height={box.height} rx="8" data-code={box.hasCode ? "true" : "false"} />
      ))}
    </svg>
  );
}

// One scene. It is a button for the keyboard: Enter opens it on the stage, Alt with the arrow keys moves it in the order.
function SceneCard({ data }) {
  const { scene, index, count, diagram, words, selected, disabled, onOpen, onMoveBy } = data;
  const status = cardStatus(scene);
  const textLayer = (scene.layers ?? []).find((layer) => layer.kind === "text");
  const onKeyDown = (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      onOpen(scene.key);
    } else if (event.altKey && (event.key === "ArrowLeft" || event.key === "ArrowRight") && !disabled) {
      event.preventDefault();
      onMoveBy(scene.key, event.key === "ArrowLeft" ? -1 : 1);
    }
  };
  return (
    <div
      className="board-card"
      data-testid="board-card"
      data-key={scene.key}
      data-selected={selected ? "true" : "false"}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={`Scene ${index + 1} of ${count}: ${scene.title || "Untitled"}. ${status}. Enter opens it on the stage. Alt with the left or right arrow moves it.`}
      onKeyDown={onKeyDown}
    >
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <div className="board-card__head">
        <span className="board-card__number">{index + 1}</span>
        <strong>{scene.title || "Untitled scene"}</strong>
      </div>
      <div className="board-card__picture">
        {diagram ? <MiniDiagram content={diagram.content} /> : null}
        {!diagram && textLayer ? <p className="board-card__text">{textLayer.text}</p> : null}
        {!diagram && !textLayer ? <p className="board-card__none">No diagram</p> : null}
      </div>
      <p className="board-card__status" data-recorded={scene.recording ? "true" : "false"}>
        {status}
      </p>
      {words ? <p className="board-card__words">“{words}”</p> : null}
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </div>
  );
}

const nodeTypes = { scene: SceneCard };
const FIT = { padding: "8%", maxZoom: 1, minZoom: 0.15 };

function Board({ scenes, selectedKey, diagrams, segments, disabled, onSelect, onOpen, onMoveTo, onAdd }) {
  const flow = useReactFlow();
  // How many cards sit in a row follows the width of the canvas, so the cards stay big enough to read.
  const canvas = useRef(null);
  const [columns, setColumns] = useState(3);
  const slots = useMemo(() => boardSlots(scenes.length, columns), [scenes.length, columns]);
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [tick, setTick] = useState(0);
  const lastCount = useRef(null);
  const focusAfter = useRef(null);

  const moveBy = (key, direction) => {
    const from = scenes.findIndex((scene) => scene.key === key);
    if (from < 0) return;
    const to = from + direction;
    if (to >= 0 && to < scenes.length) {
      focusAfter.current = key;
      onMoveTo(key, to);
    }
  };

  useEffect(() => {
    setNodes(
      scenes.map((scene, index) => {
        const diagram = diagrams.find((item) => item.id === scene.diagram_id) ?? null;
        return {
          id: scene.key,
          type: "scene",
          position: slots[index],
          draggable: !disabled,
          selected: scene.key === selectedKey,
          style: { width: CARD.width },
          data: { scene, index, count: scenes.length, diagram, words: firstWords(segments.get(scene.recording?.id)), selected: scene.key === selectedKey, disabled, onOpen, onMoveBy: moveBy },
        };
      }),
    );
  }, [scenes, slots, diagrams, segments, selectedKey, disabled, tick]);

  // A card moved with the keyboard is drawn again; keep the focus on it so the next key press moves it further.
  useEffect(() => {
    if (!focusAfter.current) return undefined;
    const key = focusAfter.current;
    const timer = setTimeout(() => {
      document.querySelector(`.board-card[data-key="${key}"]`)?.focus();
      focusAfter.current = null;
    }, 60);
    return () => clearTimeout(timer);
  }, [nodes]);
  // The line from each card to the next one is the order the tour plays in.
  const edges = useMemo(
    () =>
      scenes.slice(1).map((scene, index) => ({
        id: `order-${scenes[index].key}-${scene.key}`,
        source: scenes[index].key,
        target: scene.key,
        type: "smoothstep",
        markerEnd: { type: MarkerType.ArrowClosed },
        selectable: false,
        focusable: false,
      })),
    [scenes],
  );

  useEffect(() => {
    const element = canvas.current;
    if (!element) return undefined;
    const measure = () => setColumns(columnsFor(element.clientWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  // Fit everything when the number of scenes or of columns changes (and once at the start).
  useEffect(() => {
    const signature = `${scenes.length}x${columns}`;
    if (lastCount.current === signature) return undefined;
    lastCount.current = signature;
    const timer = setTimeout(() => flow.fitView({ ...FIT, duration: 150 }), 80);
    return () => clearTimeout(timer);
  }, [scenes.length, columns, flow]);

  return (
    <div className="board" data-testid="board">
      <div className="board__bar" role="toolbar" aria-label="Board tools">
        <button type="button" className="studio-btn studio-btn--primary studio-btn--small" onClick={onAdd} disabled={disabled}>
          Add a scene
        </button>
        <button type="button" className="studio-btn studio-btn--small" onClick={() => flow.fitView({ ...FIT, duration: 150 })}>
          Fit all
        </button>
        <span className="board__count">{scenes.length === 1 ? "1 scene" : `${scenes.length} scenes`}</span>
        <span className="board__tip">Drag a card, or press Alt and the arrow keys, to change the order. Double-click or press Enter to open a scene on the stage.</span>
      </div>
      <div className="board__canvas" ref={canvas}>
        {scenes.length === 0 ? (
          <div className="board__empty" data-testid="board-empty">
            <p>This tour has no scenes yet.</p>
            <p>A scene is one spoken explanation of one part of the code.</p>
            <button type="button" className="studio-btn studio-btn--primary" onClick={onAdd} disabled={disabled}>
              Add the first scene
            </button>
          </div>
        ) : (
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            className="dark"
            onNodesChange={onNodesChange}
            onNodeClick={(_event, node) => onSelect(node.id)}
            onNodeDoubleClick={(_event, node) => onOpen(node.id)}
            onNodeDragStop={(_event, node) => {
              const from = scenes.findIndex((scene) => scene.key === node.id);
              const to = nearestSlot(node.position, slots);
              if (to >= 0 && to !== from) onMoveTo(node.id, to);
              else setTick((current) => current + 1);
            }}
            nodesConnectable={false}
            nodesFocusable={false}
            edgesFocusable={false}
            deleteKeyCode={null}
            zoomOnDoubleClick={false}
            fitView
            fitViewOptions={FIT}
            minZoom={0.15}
            maxZoom={1.4}
            proOptions={{ hideAttribution: false }}
          >
            <Background />
            <Controls showInteractive={false} />
          </ReactFlow>
        )}
      </div>
    </div>
  );
}

export default function TourBoard(props) {
  return (
    <ReactFlowProvider>
      <Board {...props} />
    </ReactFlowProvider>
  );
}
