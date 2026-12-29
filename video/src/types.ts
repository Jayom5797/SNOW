// The data the video is made from.
//
// Two shapes:
//   TourInput  what the studio and the exporter know about a tour: the tour's own scenes (times in RECORDING time, as stored),
//              plus the addresses of its voices and pictures. Both the Player and the renderer start from this.
//   TourVideo  the same, worked out for a video: every time is in the scene's own "heard" time (trims and cuts already applied),
//              every scene has its length, and the voice is a list of parts to play. Built by resolveVideo() (build.ts).
//
// Everything here is plain JSON: it can be validated, stored, sent to a renderer and shown in Remotion Studio. Nothing in it is code.

export type Layer = {
  key: string;
  kind: "text" | "image" | "shape" | "result" | "steps" | "stats";
  // Positions are tenths of a percent of the stage (0 to 10000).
  x: number;
  y: number;
  w: number;
  h?: number;
  text?: string;
  size?: string;
  style?: string;
  align?: string;
  asset?: string;
  alt?: string;
  /** false: no frame or shadow round a picture (a logo with a transparent background). */
  frame?: boolean;
  shape?: string;
  fill?: string;
  opacity?: number;
  behind?: boolean;
  start_ms?: number;
  end_ms?: number;
  animate?: Record<string, unknown>;
  /** A hot spot drawn over a picture (percent of the picture), tagged as an illustration. */
  heat?: { x: number; y: number; r: number; at_ms?: number };
  /** The picture is shrunk so its bottom edge stays above this line (tenths of a percent of the stage). */
  fit_bottom?: number;
  /** result block */
  heading?: string;
  badge?: string;
  note?: string;
  rows?: { label: string; value: number; text: string }[];
  /** steps block (label, detail) and stats block (value, label) */
  items?: { label?: string; detail?: string; value?: string }[];
  columns?: number;
};

export type CodeRef = { path: string; start_line: number; end_line: number; symbol?: string };
export type DiagramNode = { key: string; label: string; x: number; y: number; references?: CodeRef[] };
export type DiagramEdge = { key: string; from: string; to: string; label?: string };
export type Diagram = { nodes: DiagramNode[]; edges: DiagramEdge[] };

export type Highlight = { at_ms: number; nodes: string[]; edges: string[] };

export type TranscriptSegment = { text: string; start_ms: number; end_ms: number };

/**
 * A few real lines of a file, kept inside the scene (like a screenshot of code, but as text). `text` is a window of the file that
 * starts at line `start_line`; `focus_from` to `focus_to` are the cited lines inside it (file line numbers).
 */
export type CodeToken = { content: string; color?: string; italic?: boolean; bold?: boolean };
export type CodeStepData = {
  path: string;
  language: string;
  label?: string;
  start_line: number;
  text: string;
  focus_from: number;
  focus_to: number;
  /** Coloured words, one list per line of 	ext. Filled in by prepareVideo(); the video draws plain colours without it. */
  tokens?: CodeToken[][];
};

/** A designed scene (task 50): code a model wrote, run only in a sandboxed iframe, and only by the exporter (see DesignedSceneFrame.tsx). */
export type DesignedScene = { js: string; facts: unknown; pictures?: Record<string, { asset: string; aspect: number }> };
/** How the presenter's camera picture is placed and styled (shared/tour-schema.js, `presenter`). Only styling: the recording is not changed. */
export type FaceLayout = { shape?: string; corner?: string; size?: string; mirror?: boolean; x?: number; y?: number; w?: number; look?: { brightness?: number; contrast?: number; saturation?: number }; light?: string };
/** The presenter's pointer, clicks and pen (frontend/src/lib/annotations.js): ["m", t, x, y], ["c", t, x, y], ["s", t, color, [[dt, x, y], ...]]. */
export type AnnotationEvent = ["m" | "c", number, number, number] | ["s", number, string, [number, number, number][]];
export type Trim = { start_ms: number; end_ms: number };
export type Cut = { start_ms: number; end_ms: number };

export type InputScene = {
  key: string;
  title: string;
  diagram: Diagram | null;
  highlights: Highlight[];
  layers: Layer[];
  camera: Record<string, unknown> | null;
  trim: Trim | null;
  cuts: Cut[] | null;
  // A scene with no recording lasts this long.
  durationMs: number | null;
  // A scene with a recording: its length and its address.
  recordingMs: number | null;
  voiceUrl: string | null;
  segments: TranscriptSegment[];
  code: CodeStepData[] | null;
  /** The recording is a camera recording: its picture is drawn in this layout (the narration is the same file). Times are recording time. */
  face?: FaceLayout | null;
  annotations?: AnnotationEvent[];
  /** Set only when the exporter asks for designed scenes (publishedToInput with designed: true). The app's own players never get one. */
  composition?: DesignedScene | null;
};

export type VideoTransition = { type: "cut" | "fade" | "slide" | "zoom" | "wipe" | "flip" | "cube" | "iris" | "clock" | "push" | "blur"; ms: number };
/** Finishing and motion settings for the whole video (shared/tour-schema.js, `fx`). Every one is optional and off when missing. */
export type TourFx = {
  backdrop?: "aurora" | "grid" | "particles" | "sea" | "depth";
  vignette?: boolean;
  grain?: boolean;
  glow?: boolean;
  leaks?: boolean;
  breathe?: boolean;
  /** Diagram boxes show only their name, not the code they point at. */
  clean_boxes?: boolean;
  /** A monitor frame over every scene: the name, the scene count and a progress line. */
  hud?: boolean;
  motion_blur?: "light" | "strong";
  accent?: "cyan" | "lantern" | "ghost" | "blood";
};
export type CaptionStyle = "plain" | "pop" | "karaoke" | "bold";

/** A style resolved for drawing: the id and name, and the tokens the components read (see shared/styles.js). */
export type ResolvedStyle = { id: string; name: string; tokens: import("./palette").StyleTokens };
export type TourInput = {
  title: string;
  /** The tour's `style` as stored ({ id } or a custom style). Nothing means the product's own look. */
  style?: unknown;
  transition: VideoTransition;
  captionStyle: CaptionStyle;
  fx?: TourFx;
  scenes: InputScene[];
  // The picture a layer of kind "image" shows, by asset id.
  pictures: Record<string, string>;
  /** The pictures of designed scenes as data addresses, by asset id (the exporter downloads them, so the sandbox needs no network). */
  designedPictures?: Record<string, string>;
};

// One stretch of voice that plays: `from` and `to` are positions in the recording (ms), `at` is where it lands in the scene (ms).
export type VoicePart = { from: number; to: number; at: number };

export type VideoScene = {
  key: string;
  title: string;
  // How long the scene is, before transitions overlap it with its neighbours. Milliseconds.
  durationMs: number;
  diagram: Diagram | null;
  highlights: Highlight[];
  layers: Layer[];
  camera: Record<string, unknown> | null;
  voice: { src: string; parts: VoicePart[] } | null;
  segments: TranscriptSegment[];
  code: CodeStepData[] | null;
  composition?: DesignedScene | null;
  /** The camera picture, drawn from the same file as the voice (`voice.src`) over the same parts. */
  face?: FaceLayout | null;
  /** The pointer, clicks and pen, in the scene's own heard time. */
  annotations?: AnnotationEvent[];
};

export type TourVideo = {
  title: string;
  style?: ResolvedStyle;
  fps: number;
  width: number;
  height: number;
  transition: VideoTransition;
  captionStyle: CaptionStyle;
  fx: TourFx;
  pictures: Record<string, string>;
  designedPictures?: Record<string, string>;
  scenes: VideoScene[];
};
