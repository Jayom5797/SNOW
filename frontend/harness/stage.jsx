// Development only: mounts the editor's Remotion stage with sample data and the real editing functions, so a browser test can drive it
// without the whole backend. Not part of the production build (it is not an entry of vite.config.js).
import { StrictMode, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import "../src/styles/studio.css";
import "../src/styles/living-ui.css";
import "../src/styles/app.css";
import RemotionStage from "../src/components/studio/RemotionStage.jsx";
import { BlockFields, HeatFields } from "../src/components/studio/BlockFields.jsx";
import { moveNode } from "../src/lib/diagram.js";
import { proposalToDiagram } from "../src/lib/proposal.js";
import CODE_SCENE from "./code-scene.json";
import { moveLayer, resizeLayer, setLayerHeat, updateBlock } from "../src/lib/layers.js";
import { nearestSize, presetFace, faceWidth } from "../src/lib/face.js";

const IMAGE_ID = "5b1f0d6e-0000-4000-8000-0000000000aa";
const SCENE = {
  key: "scene-1",
  title: "Brain MRI",
  duration_ms: 6000,
  recording: null,
  highlights: [],
  layers: [
    { key: "layer-1", kind: "text", text: "Brain MRI", size: "large", style: "plain", x: 600, y: 500, w: 8800 },
    { key: "layer-2", kind: "image", asset: IMAGE_ID, alt: "A sample scan", x: 600, y: 2000, w: 2600, fit_bottom: 8350 },
    { key: "layer-3", kind: "result", x: 3700, y: 2000, w: 5700, heading: "Glioma", badge: "Confident", note: "Prediction set: Glioma only.", rows: [{ label: "Calibrated confidence", value: 99.08, text: "99.08%" }] },
    { key: "layer-4", kind: "stats", x: 600, y: 7000, w: 8800, items: [{ value: "96.75%", label: "Brain MRI accuracy" }, { value: "82.00%", label: "Chest X-ray accuracy" }, { value: "0.9538", label: "Novelty AUROC" }, { value: "17", label: "Cited sources" }] },
  ],
};
const DIAGRAM = {
  nodes: [
    { key: "n1", label: "Scan", x: 0, y: 60, references: [] },
    { key: "n2", label: "Ensemble", x: 240, y: 0, references: [] },
    { key: "n3", label: "Answer", x: 480, y: 60, references: [] },
  ],
  edges: [{ key: "e1", from: "n1", to: "n2" }, { key: "e2", from: "n2", to: "n3" }],
};
// ?wrap=1 draws a long chain that wraps into rows (the architecture of a real repository), to look at the arrows between rows.
const NAMES = ["Presentation Layer", "API Gateway", "Inference Service", "Quality Gate", "Model Cache", "Brain MRI Module", "Chest X-ray Module", "Meta-Learner", "Uncertainty Layer", "Explainability", "Evidence Layer", "Report Assembly", "Artifact Store"];
const ref = [{ path: "backend/app.py", start_line: 1, end_line: 3 }];
const WRAPPED = proposalToDiagram({
  name: "Architecture",
  nodes: NAMES.map((label, i) => ({ id: `n${i}`, label, references: ref })),
  edges: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [4, 6], [5, 7], [6, 7], [7, 8], [8, 9], [9, 10], [10, 11], [11, 12]].map(([from, to]) => ({ from: `n${from}`, to: `n${to}` })),
});
// ?only=diagram keeps one small heading, so nothing lies over the diagram and its boxes can be dragged.
const ONLY_DIAGRAM = new URLSearchParams(window.location.search).get("only") === "diagram";
if (ONLY_DIAGRAM) SCENE.layers = SCENE.layers.slice(0, 1).map((layer) => ({ ...layer, w: 3000, size: "small" }));
const LOOK = { title: "NeuroSight", sceneCount: 9, captionStyle: "plain", fx: { backdrop: "depth", hud: true, vignette: true, clean_boxes: true } };

// A picture to lay on the stage, made in the page so the harness needs no files.
function makePicture() {
  const canvas = Object.assign(document.createElement("canvas"), { width: 300, height: 360 });
  const context = canvas.getContext("2d");
  const gradient = context.createRadialGradient(150, 160, 10, 150, 180, 170);
  gradient.addColorStop(0, "#d8d8d8");
  gradient.addColorStop(1, "#111");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 300, 360);
  return canvas.toDataURL("image/png");
}

// ?face=1 puts the presenter's camera on the stage: a stand-in picture where the live video would be, and a layout the stage can change.
const WITH_FACE = new URLSearchParams(window.location.search).get("face") === "1";
const FACE_NODE = <div data-testid="face-picture" style={{ width: "100%", height: "100%", background: "linear-gradient(135deg, #2fbf71, #1a7a4a)" }} />;
function Harness() {
  const [faceLayout, setFaceLayout] = useState({ shape: "round", corner: "bottom-right", size: "medium", mirror: true });
  const [scene, setScene] = useState(new URLSearchParams(window.location.search).get("scene") === "code" ? CODE_SCENE : SCENE);
  const [diagram, setDiagram] = useState(new URLSearchParams(window.location.search).get("wrap") === "1" ? WRAPPED.content : DIAGRAM);
  const [selected, setSelected] = useState(null);
  const [playing, setPlaying] = useState(false);
  const [ms, setMs] = useState(0);
  const [log, setLog] = useState([]);
  const [urls, setUrls] = useState(() => new Map());
  useEffect(() => setUrls(new Map([[IMAGE_ID, { status: "ready", url: makePicture() }]])), []);
  const layer = scene.layers.find((item) => item.key === selected?.key) ?? null;
  const edit = (apply, group) => {
    setScene((current) => apply(current));
    setLog((items) => [...items.slice(-30), group ?? "edit"]);
  };
  const look = useMemo(() => LOOK, []);
  useEffect(() => {
    window.__stage = { scene, diagram, selected, log, playing, faceLayout };
  });
  return (
    <div className="layout">
      <div className="stagebox" data-testid="stagebox">
        <RemotionStage
          scene={scene}
          diagram={diagram}
          urls={urls}
          look={look}
          sceneNumber={4}
          ms={ms}
          playing={playing}
          interactive={!playing}
          selected={selected}
          onSelect={setSelected}
          onMoveLayer={(key, x, y) => edit((current) => moveLayer(current, key, x, y), `move:${key}`)}
          onResizeLayer={(key, w) => edit((current) => resizeLayer(current, key, w), `size:${key}`)}
          onMoveNode={(key, x, y) => setDiagram((current) => moveNode({ diagram: current, highlights: [] }, key, x, y).diagram)}
          onAddNode={() => {}}
          face={WITH_FACE ? FACE_NODE : null}
          faceLayout={WITH_FACE ? faceLayout : null}
          onFace={WITH_FACE ? (patch) => { setFaceLayout((current) => (patch === null ? { ...presetFace(current), size: nearestSize(faceWidth(current)) } : { ...current, ...patch })); setLog((items) => [...items.slice(-30), "face"]); } : null}
          disabled={false}
        />
      </div>
      <div className="side">
        <label><input type="checkbox" checked={playing} onChange={(event) => setPlaying(event.target.checked)} aria-label="Playing" /> Playing</label>
        <label className="stage-field">Playhead (ms)<input type="number" value={ms} onChange={(event) => setMs(Number(event.target.value))} aria-label="Playhead" /></label>
        {layer && ["result", "steps", "stats"].includes(layer.kind) ? <BlockFields layer={layer} disabled={false} onChange={(patch, group) => edit((current) => updateBlock(current, layer.key, patch), group)} /> : null}
        {layer && layer.kind === "image" ? <HeatFields layer={layer} disabled={false} onHeat={(heat) => edit((current) => setLayerHeat(current, layer.key, heat), "heat")} /> : null}
        <pre data-testid="state">{JSON.stringify({ selected, layers: scene.layers.map((item) => ({ key: item.key, x: item.x, y: item.y, w: item.w })), nodes: diagram.nodes.map((node) => ({ key: node.key, x: node.x, y: node.y })) }, null, 1)}</pre>
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
);
