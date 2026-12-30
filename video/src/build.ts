import type { AnnotationEvent, Cut, Highlight, InputScene, Layer, TourInput, TourVideo, TranscriptSegment, VideoScene, VoicePart } from "./types";
import { FPS, HEIGHT, WIDTH } from "./theme";
import { resolveStyle } from "../../shared/styles.js";

// A scene with no voice and no length of its own stays this long, as in the viewer (frontend/src/lib/singleVideo.js).
export const DEFAULT_CARD_MS = 3000;
export const VIDEO_LIMIT_MS = 10 * 60 * 1000;

const sortedCuts = (cuts: Cut[] | null | undefined, from: number, to: number): Cut[] =>
  [...(cuts ?? [])]
    .sort((a, b) => a.start_ms - b.start_ms)
    .map((cut) => ({ start_ms: Math.max(cut.start_ms, from), end_ms: Math.min(cut.end_ms, to) }))
    .filter((cut) => cut.end_ms > cut.start_ms);

/** Recording time -> time in the scene as it is heard: before the trim is 0, and the cut parts take no time. */
function heardAt(ms: number, from: number, cuts: Cut[]): number {
  const clamped = Math.max(ms, from);
  const cut = cuts.reduce((sum, c) => sum + Math.max(0, Math.min(c.end_ms, clamped) - c.start_ms), 0);
  return Math.max(0, clamped - from - cut);
}

/**
 * The editor's playhead is a time in the recording. This is the matching time in the scene as the video plays it: before the trim is 0,
 * and the cut parts take no time. A scene with no recording is a card, whose times are already scene time.
 */
export function sceneTime(scene: Pick<InputScene, "trim" | "cuts" | "recordingMs">, recordingMs: number): number {
  if (scene.recordingMs == null) return Math.max(recordingMs, 0);
  const from = scene.trim?.start_ms ?? 0;
  const to = Math.min(scene.trim?.end_ms ?? scene.recordingMs, scene.recordingMs);
  return heardAt(recordingMs, from, sortedCuts(scene.cuts, from, to));
}
/** One scene, worked out for a video. Exported for tests. */
export function resolveScene(scene: InputScene): VideoScene {
  const hasVoice = scene.recordingMs != null && scene.voiceUrl != null;
  const base = {
    key: scene.key,
    title: scene.title,
    diagram: scene.diagram,
    camera: scene.camera,
    code: scene.code && scene.code.length > 0 ? scene.code : null,
    composition: scene.composition ?? null,
  };
  if (scene.recordingMs == null) {
    // A card: it lasts its own length, and times in it are already scene time.
    return { ...base, durationMs: scene.durationMs ?? DEFAULT_CARD_MS, highlights: scene.highlights, layers: scene.layers, voice: null, segments: scene.segments, face: null, annotations: [] };
  }
  const from = scene.trim?.start_ms ?? 0;
  const to = Math.min(scene.trim?.end_ms ?? scene.recordingMs, scene.recordingMs);
  const cuts = sortedCuts(scene.cuts, from, to);
  const parts: VoicePart[] = [];
  let at = 0;
  let cursor = from;
  for (const cut of [...cuts, { start_ms: to, end_ms: to }]) {
    if (cut.start_ms > cursor) {
      parts.push({ from: cursor, to: cut.start_ms, at });
      at += cut.start_ms - cursor;
    }
    cursor = Math.max(cursor, cut.end_ms);
  }
  // A scene written as code is timed for the length the director gave it (its entrances are spread over it), so a voice that is shorter than that
  // plays at the start and the scene still runs to its length; cutting it to the voice would stop it half way through its own animation.
  const durationMs = scene.composition && scene.durationMs ? Math.max(at, scene.durationMs, 1) : Math.max(at, 1);
  const heard = (ms: number) => heardAt(ms, from, cuts);
  const highlights: Highlight[] = scene.highlights.map((h) => ({ ...h, at_ms: heard(h.at_ms) }));
  const layers: Layer[] = scene.layers.map((layer) => ({
    ...layer,
    ...(layer.start_ms !== undefined ? { start_ms: heard(layer.start_ms) } : {}),
    ...(layer.end_ms !== undefined ? { end_ms: heard(layer.end_ms) } : {}),
  }));
  const segments: TranscriptSegment[] = scene.segments
    .filter((segment) => segment.end_ms > from && segment.start_ms < to)
    .map((segment) => ({ ...segment, start_ms: heard(segment.start_ms), end_ms: heard(segment.end_ms) }));
  // The pointer and pen were recorded in recording time. What happened before the trim, after its end, or inside a cut is not heard, so it goes.
  const inCut = (ms: number) => cuts.some((cut) => ms >= cut.start_ms && ms < cut.end_ms);
  const annotations: AnnotationEvent[] = (scene.annotations ?? [])
    .filter((event) => event[1] >= from && event[1] < to && !inCut(event[1]))
    .map((event) => [event[0], heard(event[1]), ...event.slice(2)] as AnnotationEvent);
  return { ...base, durationMs, highlights, layers, voice: hasVoice ? { src: scene.voiceUrl as string, parts } : null, segments, face: hasVoice && scene.face ? scene.face : null, annotations };
}

/** The whole tour, worked out for a video. */
export function resolveVideo(input: TourInput, options: { fps?: number; width?: number; height?: number } = {}): TourVideo {
  const scenes = input.scenes.map(resolveScene);
  // A video has a limit, so that one very long tour cannot occupy a renderer for ever.
  let total = 0;
  const kept = scenes.filter((scene) => {
    total += scene.durationMs;
    return total <= VIDEO_LIMIT_MS;
  });
  const style = resolveStyle(input.style as never) as { id: string; name: string; tokens: never } | null;
  return {
    title: input.title,
    ...(style ? { style: { id: style.id, name: style.name, tokens: style.tokens } } : {}),
    fps: options.fps ?? FPS,
    width: options.width ?? WIDTH,
    height: options.height ?? HEIGHT,
    transition: input.transition,
    captionStyle: input.captionStyle,
    fx: input.fx ?? {},
    pictures: input.pictures,
    designedPictures: input.designedPictures ?? {},
    scenes: kept,
  };
}
