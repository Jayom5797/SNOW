import type { TourVideo, VideoScene } from "./types";

export const msToFrames = (ms: number, fps: number) => Math.round((ms * fps) / 1000);

export type SceneTiming = {
  /** Frames at the start that overlap the previous scene's transition. The scene's own time starts after them. */
  lead: number;
  /** The scene's own length, in frames. */
  main: number;
  /** Frames at the end that overlap the next scene's transition. */
  tail: number;
  /** lead + main + tail: how long the scene's sequence is. */
  total: number;
};

export type TimingPlan = {
  items: SceneTiming[];
  /** Overlap in frames between scene i and scene i + 1 (0 for a cut). */
  overlaps: number[];
  /** Length of the whole video in frames. */
  frames: number;
};

/**
 * A transition makes two scenes overlap. So that the narration is never spoken over the next scene's narration, and so that the
 * video is exactly as long as its scenes added together (as in the viewer), each overlap is split in two: the incoming scene
 * waits `lead` frames before its own time starts, and the outgoing scene is given `tail` extra frames. For every boundary
 * lead(next) + tail(this) = overlap, so the two voices meet in the middle of the transition and the total is the sum of the mains.
 */
export function planTiming(scenes: Pick<VideoScene, "durationMs">[], transition: TourVideo["transition"], fps: number): TimingPlan {
  const mains = scenes.map((scene) => Math.max(1, msToFrames(scene.durationMs, fps)));
  const wanted = transition.type === "cut" ? 0 : Math.max(0, msToFrames(transition.ms, fps));
  // A transition can't be longer than either scene.
  const overlaps = mains.slice(0, -1).map((main, i) => Math.min(wanted, main, mains[i + 1]));
  const leads = mains.map((_, i) => (i === 0 ? 0 : Math.floor(overlaps[i - 1] / 2)));
  const items: SceneTiming[] = mains.map((main, i) => {
    const tail = i < overlaps.length ? overlaps[i] - leads[i + 1] : 0;
    return { lead: leads[i], main, tail, total: leads[i] + main + tail };
  });
  const frames = items.reduce((sum, item) => sum + item.total, 0) - overlaps.reduce((sum, overlap) => sum + overlap, 0);
  return { items, overlaps, frames: Math.max(1, frames) };
}

/**
 * The frame each scene's sequence starts at (the same running total TourComposition uses), so a player can open on a given scene. The
 * scene's own time starts `lead` frames later, after the part it shares with the scene before.
 */
export function sceneStartFrames(video: Pick<TourVideo, "scenes" | "transition" | "fps">): number[] {
  const plan = planTiming(video.scenes, video.transition, video.fps);
  const starts: number[] = [];
  let at = 0;
  plan.items.forEach((item, i) => {
    starts.push(at);
    at += item.total - (plan.overlaps[i] ?? 0);
  });
  return starts;
}
/** Length of the whole video in frames, for the Player and for Remotion's composition. */
export const videoFrames = (video: Pick<TourVideo, "scenes" | "transition" | "fps">) => planTiming(video.scenes, video.transition, video.fps).frames;
