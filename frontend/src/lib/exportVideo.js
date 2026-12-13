// Exporting the whole video as one MP4 file from the browser.
//
// The video is played once from the first scene to the last, in one piece, and the browser records exactly the stage of the player
// (picture, captions, transitions, motion) together with the sound of the tab. The result is one file, not one file per scene.
//
// How it works and what it needs:
//  - `getDisplayMedia` with `preferCurrentTab`: Chrome asks the person to share THIS tab. Nothing leaves the computer.
//  - Region Capture (`CropTarget`): only the stage is recorded, not the rest of the page.
//  - `MediaRecorder` with an MP4 type (H.264 and AAC): Chrome and Edge 126 or newer. Browsers that can only record WebM are told so
//    and are not given a WebM file under an MP4 name.
//  - It runs in real time: a 10 second video takes about 10 seconds, and the tab has to stay open and in front until it ends.

export const MP4_TYPES = [
  // avc3 keeps the video settings inside the stream, so the file stays valid if the picture size ever changes while recording.
  'video/mp4;codecs="avc3.640028,mp4a.40.2"',
  'video/mp4;codecs="avc1.640028,mp4a.40.2"',
  'video/mp4;codecs="avc1.42E01E,mp4a.40.2"',
  "video/mp4;codecs=avc1,mp4a.40.2",
  "video/mp4",
];

/** The first MP4 type this browser can record, or null. */
export function pickMp4Type(Recorder) {
  if (!Recorder || typeof Recorder.isTypeSupported !== "function") return null;
  return MP4_TYPES.find((type) => Recorder.isTypeSupported(type)) ?? null;
}

/**
 * Can this browser export an MP4? `env` is the browser's own objects (so a test can give others).
 * Returns { ok, mime, cropping, reason }: `reason` is a sentence for the person when `ok` is false.
 */
export function exportSupport(env = globalThis) {
  const media = env.navigator?.mediaDevices;
  if (!media || typeof media.getDisplayMedia !== "function") {
    return { ok: false, mime: null, cropping: false, reason: "This browser can't record its own tab. Use Chrome or Edge on a computer." };
  }
  const mime = pickMp4Type(env.MediaRecorder);
  if (!mime) {
    return { ok: false, mime: null, cropping: false, reason: "This browser can't record an MP4 file. Chrome or Edge version 126 or newer can." };
  }
  return { ok: true, mime, cropping: Boolean(env.CropTarget && typeof env.CropTarget.fromElement === "function"), reason: "" };
}

/** A safe file name for a video: letters and numbers, dashes between words, at most 60 characters, always ending in .mp4. */
export function videoFileName(title) {
  const base = String(title ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return `${base || "codetrail-video"}.mp4`;
}

/** "0:07" for 7 seconds. */
export const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/**
 * Asks to share this tab, narrows the recording to `element`, and starts recording. Throws a short, plain Error if the person says
 * no or the browser refuses. Returns { stop, cancel, hasAudio, cropped, onStopped }.
 *  - `stop()` ends the recording and resolves to the MP4 Blob.
 *  - `cancel()` ends it and throws the recording away.
 *  - `onStopped(fn)` calls `fn` if the person ends the sharing from the browser's own bar.
 */
export async function startCapture({ element, mime, env = globalThis }) {
  const media = env.navigator.mediaDevices;
  let stream;
  try {
    stream = await media.getDisplayMedia({
      video: { displaySurface: "browser", cursor: "never", frameRate: 30 },
      audio: true,
      preferCurrentTab: true,
      selfBrowserSurface: "include",
      surfaceSwitching: "exclude",
      systemAudio: "exclude",
    });
  } catch (error) {
    if (error?.name === "NotAllowedError") throw new Error("Sharing the tab was not allowed, so nothing was recorded. Press Export MP4 again and choose This tab.");
    throw new Error("The browser could not start recording this tab.");
  }
  const video = stream.getVideoTracks()[0];
  let cropped = false;
  if (element && env.CropTarget && typeof video?.cropTo === "function") {
    try {
      await video.cropTo(await env.CropTarget.fromElement(element));
      cropped = true;
    } catch {
      cropped = false;
    }
  }
  const chunks = [];
  const recorder = new env.MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000, audioBitsPerSecond: 160_000 });
  recorder.ondataavailable = (event) => {
    if (event.data?.size) chunks.push(event.data);
  };
  let finished = false;
  const release = () => stream.getTracks().forEach((track) => track.stop());
  recorder.start(1000);
  return {
    hasAudio: stream.getAudioTracks().length > 0,
    cropped,
    onStopped(fn) {
      video?.addEventListener("ended", () => {
        if (!finished) fn();
      });
    },
    stop() {
      return new Promise((done) => {
        finished = true;
        recorder.onstop = () => {
          release();
          done(new env.Blob(chunks, { type: "video/mp4" }));
        };
        if (recorder.state === "inactive") recorder.onstop();
        else recorder.stop();
      });
    },
    cancel() {
      finished = true;
      recorder.onstop = release;
      if (recorder.state !== "inactive") recorder.stop();
      else release();
    },
  };
}
