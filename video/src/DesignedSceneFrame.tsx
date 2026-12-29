import React, { useEffect, useLayoutEffect, useRef } from "react";
import { cancelRender, continueRender, delayRender, staticFile, useVideoConfig } from "remotion";
import type { DesignedScene } from "./types";
import { useColors, useStyleTokens } from "./palette";
import type { StyleTokens } from "./palette";

// A designed scene in the EXPORT (task 50). The scene's code was written by a model and is untrusted, so it never runs in this page: it runs
// in the same sandboxed iframe the editor uses (/scene-sandbox/, built by scripts/build-sandbox.mjs into this bundle's public folder), which has
// an opaque origin (no allow-same-origin: no cookies, no storage, no way into this page) and a Content-Security-Policy with no network.
// This component hands the frame the scene and the frame number, and holds Remotion's render (delayRender) until the frame reports that it has
// drawn that exact frame, so every exported frame shows the scene at the right moment.
//
// Only a video built with `designed: true` (the exporter) contains a composition, so the app's own players never reach this component.

type Props = { composition: DesignedScene; pictures: Record<string, string>; ms: number; durationMs: number; index: number; count: number };
const SANDBOX_FILE = "scene-sandbox/index.html";
const WAIT_MS = 60_000;

/** The scene message the sandbox page expects: the code, the facts, and the pictures that were given as data addresses. */
export function sceneMessage(composition: DesignedScene, pictures: Record<string, string>, frames: number, index: number, count: number, style?: StyleTokens) {
  const images: Record<string, { url: string; aspect: number }> = {};
  for (const [name, item] of Object.entries(composition.pictures ?? {})) {
    const url = pictures[item.asset];
    if (typeof url === "string" && url.startsWith("data:image/")) images[name] = { url, aspect: item.aspect };
  }
  return { type: "scene", scene: { js: composition.js, images, data: composition.facts ?? {}, frames: Math.max(frames, 2), index, count, ...(style ? { style } : {}) } };
}

export const DesignedSceneFrame: React.FC<Props> = ({ composition, pictures, ms, durationMs, index, count }) => {
  const { fps } = useVideoConfig();
  // The tour's style, with the colours in force (so an accent the tour chose still wins), goes to the sandbox with the scene.
  const tokens = useStyleTokens();
  const palette = useColors();
  const style = React.useMemo(() => ({ ...tokens, palette: { ...tokens.palette, ...palette } }) as StyleTokens, [tokens, palette]);
  const frames = Math.max(Math.round((durationMs / 1000) * fps), 2);
  const frame = Math.min(Math.max(Math.round((ms / 1000) * fps), 0), frames - 1);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const state = useRef({ ready: false, handle: null as number | null, waiting: 0, seq: 0 });
  const message = React.useMemo(() => sceneMessage(composition, pictures, frames, index, count, style), [composition, pictures, frames, index, count, style]);
  const latest = useRef({ message, frame });
  latest.current = { message, frame };

  const release = () => {
    if (state.current.handle !== null) {
      continueRender(state.current.handle);
      state.current.handle = null;
    }
  };
  const post = (payload: unknown) => frameRef.current?.contentWindow?.postMessage(payload, "*");
  const sendFrame = () => {
    state.current.seq += 1;
    state.current.waiting = state.current.seq;
    post({ type: "frame", frame: latest.current.frame, seq: state.current.seq });
  };

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frameRef.current?.contentWindow) return;
      const data = event.data;
      if (data?.type === "ready") {
        state.current.ready = true;
        post(latest.current.message);
        sendFrame();
      } else if (data?.type === "drawn" && data.seq === state.current.waiting) {
        release();
      } else if (data?.type === "error") {
        release();
        cancelRender(new Error(`A designed scene could not be drawn: ${String(data.message).slice(0, 200)}`));
      }
    };
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      release();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Every change of frame (or of the scene itself) holds the render until the frame has drawn it.
  useLayoutEffect(() => {
    if (state.current.handle === null) state.current.handle = delayRender(`designed scene, frame ${frame}`, { timeoutInMilliseconds: WAIT_MS });
    if (state.current.ready) {
      post(message);
      sendFrame();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame, message]);

  return <iframe ref={frameRef} title="Designed scene" src={staticFile(SANDBOX_FILE)} sandbox="allow-scripts" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0, background: "#070b11" }} />;
};
