// What the exporter (Node) needs from the video package, as one file: esbuild turns this into exporter/src/video-node.mjs when the
// image is built. Lighter (Code Hike's highlighter) stays a separate package because it reads its grammar files from disk.
export { resolveVideo, videoFrames, planTiming, sceneStartFrames, prepareVideo, publishedToInput, mediaNeeds } from "./index";
export { lighterHighlighter } from "./prepare-node";
export { SAMPLE_FX_TOUR } from "./sample";
