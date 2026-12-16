import type { CodeStepData, TourVideo } from "./types";
import { tokenizeLines } from "./tokenize";

/** Anything that turns code into coloured words: one list of tokens per line. */
export type Highlighter = (text: string, language: string) => Promise<NonNullable<CodeStepData["tokens"]>>;

/**
 * Fills in the coloured words of every code step that has none. Run once before the video is rendered (the renderer passes a
 * Code Hike highlighter, see prepare-node.ts). A step the highlighter cannot read keeps the built-in colouring.
 */
export async function prepareVideo(video: TourVideo, highlighter?: Highlighter): Promise<TourVideo> {
  const scenes = await Promise.all(
    video.scenes.map(async (scene) => {
      if (!scene.code) return scene;
      const code = await Promise.all(
        scene.code.map(async (step): Promise<CodeStepData> => {
          if (step.tokens) return step;
          if (highlighter) {
            try {
              return { ...step, tokens: await highlighter(step.text, step.language) };
            } catch {
              // fall through to the built-in colouring
            }
          }
          return { ...step, tokens: tokenizeLines(step.text, step.language) };
        }),
      );
      return { ...scene, code };
    }),
  );
  return { ...video, scenes };
}
