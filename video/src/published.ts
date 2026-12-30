import { decodeCode } from "../../shared/code-text.js";
import { presenterFor } from "../../shared/tour-schema.js";
import { sanitizeAnnotations } from "../../frontend/src/lib/annotations.js";
import type { AnnotationEvent, CaptionStyle, DesignedScene, FaceLayout, Diagram, InputScene, Layer, TourFx, TourInput, TranscriptSegment, VideoTransition } from "./types";

// A published version (what get_published_tour returns, `content`) -> the TourInput the video is made from. Pure: the addresses of
// the narration and of the pictures are looked up by the caller (the app signs them one way, the exporter another).
type PublishedScene = {
  key: string;
  title: string;
  diagram_id?: string | null;
  highlights?: InputScene["highlights"];
  trim?: InputScene["trim"];
  cuts?: InputScene["cuts"];
  layers?: Layer[];
  camera?: InputScene["camera"];
  duration_ms?: number;
  recording?: { id: string; duration_ms?: number } | null;
  code?: InputScene["code"];
  composition?: DesignedScene;
  presenter?: FaceLayout;
};
export type PublishedContent = {
  tour: { scenes: PublishedScene[]; style?: unknown; presenter?: FaceLayout; transition?: { type?: string; ms?: number }; caption_style?: string; fx?: Record<string, unknown> };
  diagrams: Record<string, { content: Diagram; snapshot_id?: string }>;
  transcripts: Record<string, TranscriptSegment[]>;
  recordings: Record<string, { duration_ms?: number; kind?: string; mime?: string }>;
  /** The presenter's pointer and pen, by recording id (copied into the version when it was published). */
  annotations?: Record<string, unknown>;
};
export type MediaUrls = { voice: Record<string, string>; pictures: Record<string, string> };

const TRANSITIONS = ["cut", "fade", "slide", "zoom", "wipe", "flip", "cube", "iris", "clock", "push", "blur"];
const BACKDROPS = ["aurora", "grid", "particles", "sea"];
const ACCENTS = ["lantern", "ghost", "blood"];
const FLAGS = ["vignette", "grain", "glow", "leaks", "breathe", "clean_boxes", "hud"] as const;
const BLURS = ["light", "strong"];

/** The effects a tour asks for, keeping only names and values this video knows. */
export function fxOf(tour: PublishedContent["tour"]): TourFx {
  const raw = tour.fx ?? {};
  const fx: TourFx = {};
  if (typeof raw.backdrop === "string" && BACKDROPS.includes(raw.backdrop)) fx.backdrop = raw.backdrop as TourFx["backdrop"];
  if (typeof raw.accent === "string" && ACCENTS.includes(raw.accent)) fx.accent = raw.accent as TourFx["accent"];
  for (const flag of FLAGS) if (raw[flag] === true) fx[flag] = true;
  if (typeof raw.motion_blur === "string" && BLURS.includes(raw.motion_blur)) fx.motion_blur = raw.motion_blur as TourFx["motion_blur"];
  return fx;
}
const CAPTIONS = ["plain", "pop", "karaoke", "bold"];

export function transitionOf(tour: PublishedContent["tour"]): VideoTransition {
  const t = tour.transition;
  if (!t?.type || !TRANSITIONS.includes(t.type)) return { type: "cut", ms: 500 };
  return { type: t.type as VideoTransition["type"], ms: Number.isInteger(t.ms) ? (t.ms as number) : 500 };
}

/** The recording ids a published tour uses for narration, and the picture assets its layers show. For looking up addresses. */
export function mediaNeeds(content: PublishedContent, options: { designed?: boolean } = {}): { recordings: string[]; assets: string[] } {
  const recordings = new Set<string>();
  const assets = new Set<string>();
  for (const scene of content.tour.scenes) {
    if (scene.recording?.id) recordings.add(scene.recording.id);
    for (const layer of scene.layers ?? []) if (layer.kind === "image" && layer.asset) assets.add(layer.asset);
    // The pictures of a designed scene, only when designed scenes are wanted (the exporter).
    if (options.designed && scene.composition) for (const picture of Object.values(scene.composition.pictures ?? {})) if (picture.asset) assets.add(picture.asset);
  }
  return { recordings: [...recordings], assets: [...assets] };
}

/** A stored designed scene as the video draws it: its code decoded from base64. A damaged one is left out, so the scene shows its simple version. */
export function designedOf(stored: PublishedScene["composition"]): DesignedScene | null {
  if (!stored || typeof stored.js !== "string") return null;
  try {
    return { js: decodeCode(stored.js), facts: stored.facts ?? {}, pictures: stored.pictures ?? {} };
  } catch {
    return null;
  }
}
/** `designed: true` (the exporter only) keeps each scene's designed version, which then runs in a sandboxed iframe. Everywhere else it is left out. */
export function publishedToInput(published: { title: string; content: PublishedContent }, urls: MediaUrls, options: { designed?: boolean } = {}): TourInput {
  const { content } = published;
  const scenes: InputScene[] = content.tour.scenes.map((scene) => {
    const recording = scene.recording ?? null;
    return {
      key: scene.key,
      title: scene.title,
      diagram: scene.diagram_id ? (content.diagrams[scene.diagram_id]?.content ?? null) : null,
      highlights: scene.highlights ?? [],
      layers: scene.layers ?? [],
      camera: scene.camera ?? null,
      trim: scene.trim ?? null,
      cuts: scene.cuts ?? null,
      durationMs: recording && !scene.composition ? null : (scene.duration_ms ?? null),
      recordingMs: recording ? (recording.duration_ms ?? content.recordings[recording.id]?.duration_ms ?? null) : null,
      voiceUrl: recording ? (urls.voice[recording.id] ?? null) : null,
      segments: recording ? (content.transcripts[recording.id] ?? []) : [],
      // A camera recording: its picture is drawn too, in the layout the creator chose (the scene's own, else the tour's, else the default).
      face: recording && content.recordings[recording.id]?.kind === "video" && urls.voice[recording.id] ? (presenterFor(content.tour, scene) as FaceLayout) : null,
      annotations: recording ? (sanitizeAnnotations(content.annotations?.[recording.id]) as AnnotationEvent[]) : [],
      code: scene.code ?? null,
      composition: options.designed ? designedOf(scene.composition) : null,
    };
  });
  const style = content.tour.caption_style;
  return {
    title: published.title,
    style: content.tour.style,
    transition: transitionOf(content.tour),
    captionStyle: (style && CAPTIONS.includes(style) ? style : "plain") as CaptionStyle,
    fx: fxOf(content.tour),
    scenes,
    pictures: urls.pictures,
  };
}
