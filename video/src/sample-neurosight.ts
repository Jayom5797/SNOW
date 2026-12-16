import { staticFile } from "remotion";
import { checkStoryboard, storyboardToScenes, tourSettingsFor } from "../../shared/storyboard.js";
import type { Diagram, Highlight, InputScene, TourInput } from "./types";

// An explainer for NeuroSight (github.com/Utsav-Singh-35/NeuroSight), made the way the helper makes one: a storyboard checked by
// shared/storyboard.js and turned into scenes. Every figure is from the repository's README (the ensemble accuracy, the chest module's
// accuracy, the novelty score, the sample predictions). The pictures are its sample images, which are excerpts of public Kaggle datasets
// under their own terms, so they live in video/public/neurosight (not committed). The hot spots on the scans are drawn as illustrations
// and the video says so on screen.
const CLOSING = "NeuroSight \u2014 Turning medical images into meaningful insights.";

const PLAN = {
  title: "NeuroSight",
  look: "calm",
  scenes: [
    { layout: "title", seconds: 4, lines: ["NeuroSight", "Explainable, calibrated and evidence-grounded medical image decision support"] },
    { layout: "statement", seconds: 5, lines: ["A classifier answers which class", "It cannot say when it is out of its depth", "NeuroSight also says how much to trust the answer, and what it rests on"] },
    { layout: "diagram", seconds: 8, lines: ["Three CNNs, one meta-learner"], diagram: { name: "Three CNNs, one meta-learner" } },
    {
      layout: "result",
      seconds: 6,
      lines: ["Brain MRI", "A sample scan, answered with a calibrated confidence and a prediction set"],
      picture: { path: "glioma_sample.jpg", heat: { x: 51, y: 34, r: 20 } },
      result: { heading: "Glioma", badge: "Confident", rows: [{ label: "Calibrated confidence", value: 99.08, text: "99.08%" }], note: "Prediction set: Glioma only. Grad-CAM shows where the model looked." },
    },
    {
      layout: "result",
      seconds: 6,
      lines: ["When it is less sure, it says so", "The honest answer is two classes, not one"],
      picture: { path: "meningioma_sample.jpg", heat: { x: 61, y: 66, r: 9 } },
      result: { heading: "Meningioma", badge: "Borderline", rows: [{ label: "Calibrated confidence", value: 94.86, text: "94.86%" }], note: "Prediction set: Glioma, Meningioma. The risk level is raised to Indeterminate." },
    },
    { layout: "picture", seconds: 4, lines: ["Chest X-ray module: normal, pneumonia or tuberculosis"], picture: { path: "tuberculosis-1122.jpg" } },
    {
      layout: "steps",
      seconds: 8,
      lines: ["Eight layers make one answer accountable"],
      steps: [
        { label: "Quality gate", detail: "Blur, contrast and dimensions" },
        { label: "Stacking ensemble", detail: "4 CNNs, 16 features, LogReg" },
        { label: "Calibration", detail: "Temperature scaling" },
        { label: "Conformal sets", detail: "Split conformal, alpha 0.01" },
        { label: "Novelty screen", detail: "Base-model JS divergence" },
        { label: "Grad-CAM", detail: "Flags unfaithful explanations" },
        { label: "Cited evidence", detail: "32 chunks from 17 sources" },
        { label: "Report and PDF", detail: "With a caveats box" },
      ],
    },
    {
      layout: "stats",
      seconds: 5,
      lines: ["Measured on this codebase"],
      stats: [
        { value: "96.75%", label: "Brain MRI accuracy" },
        { value: "82.00%", label: "Chest X-ray accuracy" },
        { value: "0.9538", label: "Novelty AUROC" },
        { value: "17", label: "Cited sources" },
      ],
    },
    { layout: "end", seconds: 5, lines: [CLOSING, "A research prototype, not a medical device"] },
  ],
};

const checked = checkStoryboard(PLAN, { verbatim: [CLOSING] }) as { ok: boolean; problems: string[]; storyboard: { look: string } };
if (!checked.ok) throw new Error(`The NeuroSight sample is not a valid storyboard: ${checked.problems.join(" ")}`);
const settings = tourSettingsFor(checked.storyboard.look) as { transition?: TourInput["transition"]; caption_style?: TourInput["captionStyle"]; fx?: TourInput["fx"] };

// The pictures by the path the plan used: the asset id is the file name, the address is under video/public/neurosight.
const FILES = ["glioma_sample.jpg", "meningioma_sample.jpg", "tuberculosis-1122.jpg"];
const assetIds = Object.fromEntries(FILES.map((name) => [name, name]));
const pictures = Object.fromEntries(FILES.map((name) => [name, staticFile(`neurosight/${name}`)]));

// The architecture the diagram scene shows (README: brain uses four CNNs, chest three). No code labels: this is not a code walkthrough.
const ARCH: Diagram = {
  nodes: [
    { key: "scan", label: "Scan", x: 0, y: 130 },
    { key: "eff", label: "EfficientNet-B0", x: 190, y: 0 },
    { key: "res", label: "ResNet-50", x: 190, y: 90 },
    { key: "den", label: "DenseNet-121", x: 190, y: 180 },
    { key: "vgg", label: "VGG-16 (brain only)", x: 190, y: 270 },
    { key: "lr", label: "Logistic regression", x: 440, y: 130 },
    { key: "out", label: "Calibrated answer", x: 690, y: 130 },
  ],
  edges: [
    { key: "e1", from: "scan", to: "eff" },
    { key: "e2", from: "scan", to: "res" },
    { key: "e3", from: "scan", to: "den" },
    { key: "e4", from: "scan", to: "vgg" },
    { key: "e5", from: "eff", to: "lr" },
    { key: "e6", from: "res", to: "lr" },
    { key: "e7", from: "den", to: "lr" },
    { key: "e8", from: "vgg", to: "lr" },
    { key: "e9", from: "lr", to: "out", label: "16 features" },
  ],
};
// Each box lights in the order the work happens, then the whole path together.
const ARCH_LIGHTS: Highlight[] = [
  { at_ms: 700, nodes: ["scan"], edges: [] },
  { at_ms: 1500, nodes: ["scan", "eff"], edges: ["e1"] },
  { at_ms: 2100, nodes: ["scan", "res"], edges: ["e2"] },
  { at_ms: 2700, nodes: ["scan", "den"], edges: ["e3"] },
  { at_ms: 3300, nodes: ["scan", "vgg"], edges: ["e4"] },
  { at_ms: 4300, nodes: ["eff", "res", "den", "vgg", "lr"], edges: ["e5", "e6", "e7", "e8"] },
  { at_ms: 5600, nodes: ["lr", "out"], edges: ["e9"] },
  { at_ms: 6700, nodes: ["scan", "eff", "res", "den", "vgg", "lr", "out"], edges: ["e1", "e2", "e3", "e4", "e5", "e6", "e7", "e8", "e9"] },
];

const scenes: InputScene[] = storyboardToScenes(checked.storyboard, [], assetIds).map((scene: Record<string, any>) => {
  const isDiagram = scene.title === "Three CNNs, one meta-learner";
  return {
    key: scene.key,
    title: scene.title,
    diagram: isDiagram ? ARCH : null,
    highlights: isDiagram ? ARCH_LIGHTS : [],
    layers: scene.layers ?? [],
    camera: scene.camera ?? null,
    trim: null,
    cuts: null,
    durationMs: scene.duration_ms ?? 4000,
    recordingMs: null,
    voiceUrl: null,
    segments: [],
    code: null,
  };
});

export const NEUROSIGHT_TOUR: TourInput = {
  title: "NeuroSight",
  transition: settings.transition ?? { type: "cut", ms: 0 },
  captionStyle: settings.caption_style ?? "plain",
  fx: { ...settings.fx, backdrop: "grid", glow: true },
  pictures,
  scenes,
};
