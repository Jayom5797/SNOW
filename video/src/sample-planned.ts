import { checkStoryboard, storyboardToScenes, tourSettingsFor } from "../../shared/storyboard.js";
import type { InputScene, TourInput } from "./types";

// A video as the helper's planner makes it: a storyboard (what the model writes) turned into scenes by shared/storyboard.js, with no
// hand-placed layer. This is the check that title and end scenes look designed when nobody laid them out by hand.
const PLAN = {
  title: "SNOW",
  look: "punchy",
  scenes: [
    { layout: "title", seconds: 5, lines: ["SNOW", "Walk through code, out loud"] },
    { layout: "statement", seconds: 5, lines: ["Reading code alone is slow", "Say it out loud and it sticks", "Your walkthrough becomes a tour"] },
    { layout: "end", seconds: 5, lines: ["SNOW", "Turn a repository into a tour you can talk through", "snow.amplify.app"] },
  ],
};

const checked = checkStoryboard(PLAN) as { ok: boolean; problems: string[]; storyboard: { look: string } };
if (!checked.ok) throw new Error(`The planned sample is not a valid storyboard: ${checked.problems.join(" ")}`);
const settings = tourSettingsFor(checked.storyboard.look) as { transition?: TourInput["transition"]; caption_style?: TourInput["captionStyle"]; fx?: TourInput["fx"] };

const scenes: InputScene[] = storyboardToScenes(checked.storyboard, [], {}).map((scene: Record<string, any>) => ({
  key: scene.key,
  title: scene.title,
  diagram: null,
  highlights: [],
  layers: scene.layers ?? [],
  camera: scene.camera ?? null,
  trim: null,
  cuts: null,
  durationMs: scene.duration_ms ?? 4000,
  recordingMs: null,
  voiceUrl: null,
  segments: [],
  code: null,
}));

export const PLANNED_TOUR: TourInput = {
  title: PLAN.title,
  transition: settings.transition ?? { type: "cut", ms: 0 },
  captionStyle: settings.caption_style ?? "plain",
  // The same night sea as the Ghostlight trailer, so the lockup is judged on a backdrop it will really sit on.
  fx: { ...settings.fx, backdrop: "sea", accent: "lantern" },
  pictures: {},
  scenes,
};
