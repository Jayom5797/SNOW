// Pure parts of recording: which format to ask the browser for, what a failure means in plain
// words, the clock text, and the recorder's states. The browser parts live in
// hooks/useRecorder.js.

export const MAX_RECORD_MS = 5 * 60 * 1000;

const CANDIDATES = {
  video: ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"],
  audio: ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"],
};

/**
 * Picks the first format the browser can record. `isSupported` is MediaRecorder.isTypeSupported.
 * @returns {{mimeType: string, base: string} | null} base is the type without codecs, the form the API accepts
 */
export function pickMime(kind, isSupported) {
  const found = (CANDIDATES[kind] ?? []).find((candidate) => isSupported(candidate));
  return found ? { mimeType: found, base: found.split(";")[0] } : null;
}

/** "1:05" for 65000. Never rounds up, so the clock never reads past the real time. */
export function formatClock(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/**
 * Turns what getUserMedia threw into a sentence that says what to do.
 * @param {{name?: string} | null} error
 * @param {"microphone" | "camera"} device
 */
export function deviceErrorMessage(error, device = "microphone") {
  const name = error?.name ?? "";
  const what = device === "camera" ? "camera" : "microphone";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return `CodeTrail can't use your ${what}. Allow it in the address bar's site settings, then try again.`;
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError" || name === "OverconstrainedError") {
    return `No ${what} was found. Connect one, then try again.`;
  }
  if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") {
    return `Your ${what} is in use by another app or tab. Close it there, then try again.`;
  }
  if (name === "SecurityError") {
    return "Recording only works on a secure (https) page.";
  }
  if (name === "unsupported") {
    return "This browser can't record audio. Use a recent Chrome, Edge, Firefox or Safari.";
  }
  return `The ${what} couldn't be started. Reload the page and try again.`;
}

// The recorder's states:
//   idle       nothing open
//   asking     waiting for the browser's permission prompt
//   ready      devices are open, a self-view can be shown, not recording
//   recording  recording, with a running clock
//   review     a take exists and can be played, saved, or thrown away
//   uploading  the take is being sent
//   saved      the take is stored
//   error      something failed; `message` says what
export const initialRecorderState = { phase: "idle", elapsedMs: 0, message: "", camera: false, cameraProblem: "", blurProblem: "" };

export function recorderReducer(state, action) {
  switch (action.type) {
    case "ask":
      return { ...initialRecorderState, phase: "asking", camera: action.camera };
    case "opened":
      return state.phase === "asking" ? { ...state, phase: "ready", camera: action.camera, cameraProblem: action.cameraProblem ?? "", blurProblem: action.blurProblem ?? "" } : state;
    case "failed":
      return { ...state, phase: "error", message: action.message };
    case "start":
      return state.phase === "ready" ? { ...state, phase: "recording", elapsedMs: 0, message: "" } : state;
    case "tick":
      return state.phase === "recording" ? { ...state, elapsedMs: Math.min(action.elapsedMs, MAX_RECORD_MS) } : state;
    case "stopped":
      return state.phase === "recording" ? { ...state, phase: "review", elapsedMs: action.elapsedMs } : state;
    case "discard":
      return state.phase === "review" || state.phase === "error" ? { ...state, phase: state.camera !== undefined && action.reopen ? "ready" : "idle", elapsedMs: 0, message: "" } : state;
    case "upload":
      return state.phase === "review" ? { ...state, phase: "uploading", message: "" } : state;
    case "uploaded":
      return state.phase === "uploading" ? { ...state, phase: "saved" } : state;
    case "upload-failed":
      return state.phase === "uploading" ? { ...state, phase: "review", message: action.message } : state;
    case "close":
      return { ...initialRecorderState };
    default:
      return state;
  }
}
