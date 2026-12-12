// Background blur for the camera, done in the browser. Nothing is sent anywhere: a small segmentation model
// (MediaPipe's selfie segmenter, Apache 2.0, served from our own site) finds the person in each frame, and the
// picture is drawn with everything else blurred. The recording is made from that drawing, so the blur is part of the
// video (unlike the camera look, which is only styling and can change later).

/** The person-probability of each pixel into the alpha channel of RGBA pixels, sharpened and smoothed over time. */
export function personAlpha(mask, rgba, smooth) {
  for (let i = 0; i < mask.length; i += 1) {
    // Below 0.3 is background, above 0.7 is person, and a short ramp in between keeps the edge soft.
    const sharp = Math.min(1, Math.max(0, (mask[i] - 0.3) / 0.4));
    const value = smooth ? smooth[i] * 0.4 + sharp * 0.6 : sharp;
    if (smooth) smooth[i] = value;
    rgba[i * 4 + 3] = Math.round(value * 255);
  }
  return rgba;
}

/** Which of the model's masks is the person, from its labels. A model with one mask and a "background" label is inverted. */
export function pickPersonMask(labels, count) {
  const person = labels.findIndex((label) => /person|foreground|selfie/i.test(label));
  if (person >= 0 && person < count) return { index: person, invert: false };
  if (count === 1) return { index: 0, invert: labels.length > 0 && /background/i.test(labels[0]) };
  return { index: Math.min(1, count - 1), invert: false };
}

/** How big the drawn picture is: at most 960 wide, same shape as the camera. */
export function outputSize(width, height, maxWidth = 960) {
  const w = Math.min(maxWidth, width);
  return { width: w, height: Math.max(2, Math.round((w * height) / width)) };
}

const BASE = () => (import.meta.env?.BASE_URL ?? "/").replace(/\/?$/, "/");
const MODEL_WIDTH = 256;
const MODEL_HEIGHT = 144;
const BLUR_DOWN = 14; // the background is drawn at 1/14 size and scaled back up, which is a strong, cheap blur

/**
 * Takes the camera's video track and returns { track, stop, stats }: a new video track in which the background is blurred.
 * It rejects (so the caller can record without blur) if the model or the browser features are missing.
 */
export async function startBackgroundBlur(sourceTrack) {
  if (typeof document === "undefined" || !HTMLCanvasElement.prototype.captureStream) throw new Error("This browser can't draw the blurred picture.");
  const vision = await import("@mediapipe/tasks-vision");
  const fileset = await vision.FilesetResolver.forVisionTasks(`${BASE()}mediapipe/wasm`);
  const segmenter = await vision.ImageSegmenter.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: `${BASE()}mediapipe/selfie_segmenter_landscape.tflite`, delegate: "CPU" },
    runningMode: "VIDEO",
    outputConfidenceMasks: true,
    outputCategoryMask: false,
  });
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.srcObject = new MediaStream([sourceTrack]);
  try {
    await video.play();
    for (let i = 0; i < 100 && !(video.videoWidth > 0); i += 1) await new Promise((resolve) => setTimeout(resolve, 50));
    if (!(video.videoWidth > 0)) throw new Error("The camera gave no picture.");
  } catch (error) {
    segmenter.close();
    video.srcObject = null;
    throw error;
  }

  const size = outputSize(video.videoWidth, video.videoHeight);
  const make = (width, height) => Object.assign(document.createElement("canvas"), { width, height });
  const out = make(size.width, size.height);
  const outContext = out.getContext("2d");
  const work = make(MODEL_WIDTH, MODEL_HEIGHT);
  const workContext = work.getContext("2d", { willReadFrequently: true });
  const small = make(Math.max(2, Math.round(size.width / BLUR_DOWN)), Math.max(2, Math.round(size.height / BLUR_DOWN)));
  const smallContext = small.getContext("2d");
  const maskCanvas = make(MODEL_WIDTH, MODEL_HEIGHT);
  const maskContext = maskCanvas.getContext("2d");
  const maskPixels = maskContext.createImageData(MODEL_WIDTH, MODEL_HEIGHT);
  const person = make(size.width, size.height);
  const personContext = person.getContext("2d");
  const smooth = new Float32Array(MODEL_WIDTH * MODEL_HEIGHT);
  const labels = segmenter.getLabels?.() ?? [];
  const stats = { frames: 0, failed: 0 };
  let running = true;
  let handle = 0;

  const draw = () => {
    if (!running) return;
    try {
      workContext.drawImage(video, 0, 0, MODEL_WIDTH, MODEL_HEIGHT);
      const result = segmenter.segmentForVideo(work, performance.now());
      const masks = result.confidenceMasks ?? [];
      if (masks.length > 0) {
        const pick = pickPersonMask(labels, masks.length);
        const values = masks[pick.index].getAsFloat32Array();
        const probability = pick.invert ? values.map((value) => 1 - value) : values;
        personAlpha(probability, maskPixels.data, smooth);
        maskContext.putImageData(maskPixels, 0, 0);
      }
      result.close?.();

      // 1. the background: the camera picture, shrunk and scaled back up
      smallContext.drawImage(video, 0, 0, small.width, small.height);
      outContext.imageSmoothingEnabled = true;
      outContext.imageSmoothingQuality = "high";
      outContext.drawImage(small, 0, 0, size.width, size.height);
      // 2. the person: the camera picture, kept only where the mask says person
      personContext.globalCompositeOperation = "source-over";
      personContext.clearRect(0, 0, size.width, size.height);
      personContext.drawImage(video, 0, 0, size.width, size.height);
      personContext.globalCompositeOperation = "destination-in";
      personContext.imageSmoothingEnabled = true;
      personContext.imageSmoothingQuality = "high";
      personContext.drawImage(maskCanvas, 0, 0, size.width, size.height);
      // 3. the person on top of the blurred background
      outContext.drawImage(person, 0, 0);
      stats.frames += 1;
    } catch {
      stats.failed += 1;
      // One bad frame is skipped. If the camera picture itself is drawn plain, the take is not lost.
      try {
        outContext.drawImage(video, 0, 0, size.width, size.height);
      } catch {
        // Nothing more to try for this frame.
      }
    }
    schedule();
  };
  const schedule = () => {
    if (!running) return;
    if (typeof video.requestVideoFrameCallback === "function") handle = video.requestVideoFrameCallback(draw);
    else handle = setTimeout(draw, 33);
  };
  // The first frames are drawn before anyone reads the track, so it never starts blank.
  draw();

  const track = out.captureStream(30).getVideoTracks()[0];
  return {
    track,
    stats,
    stop() {
      running = false;
      if (typeof video.cancelVideoFrameCallback === "function") video.cancelVideoFrameCallback(handle);
      clearTimeout(handle);
      track.stop();
      video.pause();
      video.srcObject = null;
      try {
        segmenter.close();
      } catch {
        // Already closed.
      }
    },
  };
}
