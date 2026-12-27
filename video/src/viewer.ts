// The viewer's rules for motion, layers, captions and highlights are plain functions of time (no React, no DOM), so the video uses
// them as they are. A layer then moves in the video exactly as it moves in the studio and on the public page.
// If these are ever moved into /shared, this is the only file that changes.
// @ts-nocheck
export { layerMotion, motionStyle, driftStyle, revealedText, cameraLook, cameraStyle } from "../../frontend/src/lib/motion.js";
export { layerVisible, isBehind } from "../../frontend/src/lib/layers.js";
export { activeHighlight } from "../../frontend/src/lib/playback.js";
export { wordsOfSegment, activeWordIndex, captionWindow } from "../../frontend/src/lib/captions.js";
export { SHAPE_STYLE } from "../../frontend/src/lib/layers.js";
export { arrowBetween, focalKeys, edgeSlots } from "../../frontend/src/lib/diagram.js";
