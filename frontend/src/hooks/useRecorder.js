import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { startBackgroundBlur } from "../lib/blur.js";
import { MAX_RECORD_MS, deviceErrorMessage, initialRecorderState, pickMime, recorderReducer } from "../lib/recorder.js";

// A test can shorten the limit (never lengthen it) to check that the recorder stops by itself.
function limitMs() {
  try {
    const shorter = Number(window.localStorage.getItem("codetrail.maxRecordMs"));
    return Number.isFinite(shorter) && shorter >= 500 && shorter < MAX_RECORD_MS ? shorter : MAX_RECORD_MS;
  } catch {
    return MAX_RECORD_MS;
  }
}

// A voice polish for the take: a high-pass filter below the voice (rumble, desk knocks), a gentle compressor so loud and
// quiet words sit closer, and a lift in level. It is done in the browser before the recording, and the camera track is untouched.
function polishVoice(media, holder, videoTracks = media.getVideoTracks()) {
  const context = new AudioContext();
  const source = context.createMediaStreamSource(new MediaStream(media.getAudioTracks()));
  const highpass = context.createBiquadFilter();
  highpass.type = "highpass";
  highpass.frequency.value = 90;
  const compressor = context.createDynamicsCompressor();
  compressor.threshold.value = -26;
  compressor.knee.value = 24;
  compressor.ratio.value = 3;
  compressor.attack.value = 0.01;
  compressor.release.value = 0.2;
  const lift = context.createGain();
  lift.gain.value = 1.4;
  const destination = context.createMediaStreamDestination();
  source.connect(highpass).connect(compressor).connect(lift).connect(destination);
  holder.polish = context;
  return new MediaStream([...videoTracks, ...destination.stream.getAudioTracks()]);
}

/**
 * Records the microphone, and optionally the camera, in the browser.
 *
 *   open({camera, clean, polish})  asks for the devices. `stream` is then available for a self-view.
 *                   `clean` (default on) keeps the browser's own noise suppression, echo cancellation and gain control on;
 *                   off asks for the raw microphone. `polish` (default off) adds a high-pass filter, a gentle compressor and
 *                   a level lift before the recording, so a quiet or boomy voice comes out even.
 *   record()        starts a take. It stops by itself at the time limit.
 *   stop()          ends the take. `take` then holds { blob, url, mime, kind, durationMs }.
 *   discard()       throws the take away and reopens the devices for another.
 *   close()         releases the camera and microphone.
 *
 * A camera that can't start does not stop the recording: the microphone still opens and the
 * state carries `cameraProblem` to say why there is no picture.
 */
export default function useRecorder() {
  const [state, dispatch] = useReducer(recorderReducer, initialRecorderState);
  const [stream, setStream] = useState(null);
  const [take, setTake] = useState(null);
  const [level, setLevel] = useState(0);
  const refs = useRef({ openId: 0, queue: Promise.resolve(), raw: null, polish: null, blur: null, stream: null, recorder: null, chunks: [], startedAt: 0, timer: null, audio: null, takeUrl: null, mime: null, kind: "audio" });

  const stopMeter = useCallback(() => {
    const { audio } = refs.current;
    if (audio) {
      cancelAnimationFrame(audio.frame);
      audio.context.close().catch(() => {});
      refs.current.audio = null;
    }
    setLevel(0);
  }, []);

  const release = useCallback(() => {
    clearInterval(refs.current.timer);
    refs.current.timer = null;
    refs.current.stream?.getTracks().forEach((track) => track.stop());
    refs.current.raw?.getTracks().forEach((track) => track.stop());
    refs.current.polish?.close().catch(() => {});
    refs.current.blur?.stop();
    refs.current.stream = null;
    refs.current.raw = null;
    refs.current.polish = null;
    refs.current.blur = null;
    stopMeter();
    setStream(null);
  }, [stopMeter]);

  const clearTake = useCallback(() => {
    if (refs.current.takeUrl) URL.revokeObjectURL(refs.current.takeUrl);
    refs.current.takeUrl = null;
    setTake(null);
  }, []);

  const startMeter = useCallback(
    (mediaStream) => {
      stopMeter();
      if (!mediaStream.getAudioTracks().length || !window.AudioContext) return;
      try {
        const context = new AudioContext();
        const analyser = context.createAnalyser();
        analyser.fftSize = 256;
        context.createMediaStreamSource(mediaStream).connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        const audio = { context, frame: 0 };
        const draw = () => {
          analyser.getByteTimeDomainData(data);
          let peak = 0;
          for (const value of data) peak = Math.max(peak, Math.abs(value - 128));
          setLevel(Math.min(1, peak / 64));
          audio.frame = requestAnimationFrame(draw);
        };
        audio.frame = requestAnimationFrame(draw);
        refs.current.audio = audio;
      } catch {
        // The meter is a nicety. Recording works without it.
      }
    },
    [stopMeter],
  );

  const openNow = useCallback(
    async ({ camera, clean = true, polish = false, blur = false, studio = "none", autoRetry = false }, mine) => {
      clearTake();
      release();
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        dispatch({ type: "failed", message: deviceErrorMessage({ name: "unsupported" }) });
        return;
      }
      dispatch({ type: "ask", camera });
      let media = null;
      let cameraProblem = "";
      const audio = clean ? true : { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
      if (camera) {
        try {
          media = await navigator.mediaDevices.getUserMedia({ audio, video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" } });
        } catch (error) {
          // Try without the picture, so a missing or blocked camera still leaves audio.
          cameraProblem = deviceErrorMessage(error, "camera");
        }
      }
      if (!media) {
        try {
          media = await navigator.mediaDevices.getUserMedia({ audio });
        } catch (error) {
          if (mine === refs.current.openId) dispatch({ type: "failed", message: deviceErrorMessage(error, "microphone") });
          return;
        }
      }
      if (mine !== refs.current.openId) {
        media.getTracks().forEach((track) => track.stop());
        return;
      }
      refs.current.raw = media;
      // With the blur on, the take is made from a drawing of the camera with the background blurred. If that cannot start,
      // the plain camera is used and the state says why, so the take is never lost to a missing model.
      let videoTracks = media.getVideoTracks();
      let blurProblem = "";
      // A studio look (rim light, golden silhouette) uses the same person finder as the blur, and replaces it.
      const effect = studio !== "none" ? studio : blur ? "blur" : null;
      if (effect && videoTracks.length > 0) {
        try {
          const blurred = await startBackgroundBlur(videoTracks[0], { mode: effect });
          if (mine !== refs.current.openId) {
            blurred.stop();
            media.getTracks().forEach((track) => track.stop());
            return;
          }
          refs.current.blur = blurred;
          videoTracks = [blurred.track];
        } catch (error) {
          blurProblem = `The ${effect === "blur" ? "background blur" : "studio light"} could not start (${String(error?.message ?? error).slice(0, 120)}).`;
        }
      }
      let sent = refs.current.blur ? new MediaStream([...videoTracks, ...media.getAudioTracks()]) : media;
      if (polish && window.AudioContext && media.getAudioTracks().length > 0) {
        try {
          sent = polishVoice(media, refs.current, videoTracks);
        } catch {
          // Without the polish the take is still fine.
        }
      }
      refs.current.stream = sent;
      setStream(sent);
      startMeter(sent);
      dispatch({ type: "opened", camera: media.getVideoTracks().length > 0, cameraProblem, blurProblem });
      // A camera can end by itself (another program takes it, the system revokes it, or the device closes while a new
      // request opens it again). Before a take, ask once more; if it ends again, say so, because the picture would be frozen.
      const watched = media.getVideoTracks()[0];
      watched?.addEventListener("ended", () => {
        if (refs.current.openId !== mine || refs.current.recorder?.state === "recording") return;
        if (autoRetry) {
          dispatch({ type: "failed", message: "The camera stopped by itself. Check that no other program is using it, then try again." });
          return;
        }
        setTimeout(() => refs.current.again?.({ camera, clean, polish, blur, studio, autoRetry: true }), 400);
      });
    },
    [clearTake, release, startMeter],
  );
  // Asking for devices one request at a time. Two requests at once (a camera switch while the first is still asking) can
  // make a real camera report "busy" or end a track that was just given. A request that has been replaced by a newer
  // one before its turn comes does nothing; only the latest one takes effect.
  const open = useCallback(
    (options) => {
      refs.current.openId += 1;
      const mine = refs.current.openId;
      const run = refs.current.queue.then(() => (mine === refs.current.openId ? openNow(options, mine) : undefined));
      refs.current.queue = run.catch(() => {});
      return run;
    },
    [openNow],
  );
  refs.current.again = open;

  const stop = useCallback(() => {
    const { recorder } = refs.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
  }, []);

  const record = useCallback(() => {
    const media = refs.current.stream;
    if (!media) return;
    const kind = media.getVideoTracks().length > 0 ? "video" : "audio";
    const chosen = pickMime(kind, (type) => MediaRecorder.isTypeSupported(type));
    if (!chosen) {
      dispatch({ type: "failed", message: deviceErrorMessage({ name: "unsupported" }) });
      return;
    }
    clearTake();
    const recorder = new MediaRecorder(media, { mimeType: chosen.mimeType, audioBitsPerSecond: 64_000, ...(kind === "video" ? { videoBitsPerSecond: 1_000_000 } : {}) });
    refs.current.chunks = [];
    refs.current.recorder = recorder;
    refs.current.mime = chosen.base;
    refs.current.kind = kind;
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) refs.current.chunks.push(event.data);
    };
    recorder.onstop = () => {
      clearInterval(refs.current.timer);
      refs.current.timer = null;
      const durationMs = Math.min(Date.now() - refs.current.startedAt, MAX_RECORD_MS);
      const blob = new Blob(refs.current.chunks, { type: refs.current.mime });
      refs.current.chunks = [];
      if (blob.size === 0) {
        dispatch({ type: "failed", message: "Nothing was recorded. Check that your microphone is working and try again." });
        return;
      }
      const url = URL.createObjectURL(blob);
      refs.current.takeUrl = url;
      setTake({ blob, url, mime: refs.current.mime, kind: refs.current.kind, durationMs });
      stopMeter();
      refs.current.stream?.getTracks().forEach((track) => track.stop());
      refs.current.raw?.getTracks().forEach((track) => track.stop());
      refs.current.polish?.close().catch(() => {});
      refs.current.stream = null;
      refs.current.raw = null;
      refs.current.polish = null;
      setStream(null);
      dispatch({ type: "stopped", elapsedMs: durationMs });
    };
    const max = limitMs();
    refs.current.startedAt = Date.now();
    recorder.start(1000);
    dispatch({ type: "start" });
    refs.current.timer = setInterval(() => {
      const elapsedMs = Date.now() - refs.current.startedAt;
      dispatch({ type: "tick", elapsedMs });
      if (elapsedMs >= max) stop();
    }, 200);
  }, [clearTake, stop, stopMeter]);

  const discard = useCallback(
    (reopen = true) => {
      const camera = state.camera;
      clearTake();
      dispatch({ type: "discard", reopen: false });
      if (reopen) open({ camera });
    },
    [clearTake, open, state.camera],
  );

  const close = useCallback(() => {
    const { recorder } = refs.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.onstop = null;
      recorder.stop();
    }
    release();
    clearTake();
    dispatch({ type: "close" });
  }, [clearTake, release]);

  const setPhase = useCallback((action) => dispatch(action), []);

  // Leaving the page must release the camera and microphone and free the take.
  useEffect(
    () => () => {
      const { recorder } = refs.current;
      if (recorder && recorder.state !== "inactive") {
        recorder.onstop = null;
        recorder.stop();
      }
      clearInterval(refs.current.timer);
      refs.current.stream?.getTracks().forEach((track) => track.stop());
      refs.current.raw?.getTracks().forEach((track) => track.stop());
      refs.current.polish?.close().catch(() => {});
      const { audio } = refs.current;
      if (audio) {
        cancelAnimationFrame(audio.frame);
        audio.context.close().catch(() => {});
      }
      if (refs.current.takeUrl) URL.revokeObjectURL(refs.current.takeUrl);
    },
    [],
  );

  // Milliseconds since the take began, for stamping the pointer events.
  const getElapsedMs = useCallback(() => Date.now() - refs.current.startedAt, []);

  return { state, stream, take, level, open, record, stop, discard, close, setPhase, getElapsedMs };
}
