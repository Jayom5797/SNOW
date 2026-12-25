import "./storage-shim";
import React from "react";
import { createRoot } from "react-dom/client";
import { Player } from "@remotion/player";
import { FPS, HEIGHT, WIDTH } from "../theme";
import { SceneCodeStage, type SceneCodeInput } from "../SceneHost";

// The page that runs a designed scene inside the editor's sandboxed iframe (task 50). The editor's page never runs scene code: it sends this
// page the scene's compiled code, its pictures and facts, and then the frame to show, by postMessage. This page draws it with the video's
// own kit inside Remotion's Player (one frame wide, the editor owns the clock), and reports back when it is ready, drew a frame, or failed.
//
// The iframe is sandboxed without allow-same-origin: this page has no cookies, no storage of the product and no way to reach the parent's
// page. Its Content-Security-Policy (index.html) allows no network. Messages are only accepted from the parent window.

type ToChild = { type: "scene"; scene: Omit<SceneCodeInput, "clock"> } | { type: "frame"; frame: number; seq?: number };
type ToParent = { type: "ready" } | { type: "drawn"; frame: number; seq?: number } | { type: "error"; message: string };

const send = (message: ToParent) => window.parent.postMessage(message, "*");

class Boundary extends React.Component<{ children: React.ReactNode }, { failed: string | null }> {
  state = { failed: null as string | null };
  static getDerivedStateFromError(error: unknown) {
    return { failed: String((error as Error)?.message ?? error).slice(0, 300) };
  }
  componentDidCatch(error: unknown) {
    send({ type: "error", message: String((error as Error)?.message ?? error).slice(0, 300) });
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const Stage: React.FC<SceneCodeInput> = (props) => <SceneCodeStage {...props} />;

function App() {
  const [scene, setScene] = React.useState<Omit<SceneCodeInput, "clock"> | null>(null);
  const [frame, setFrame] = React.useState(0);
  // A request for a frame carries a number the parent chose; the answer repeats it, so the parent knows WHICH request was drawn.
  const [seq, setSeq] = React.useState<number | undefined>(undefined);
  const [tick, setTick] = React.useState(0);
  React.useEffect(() => {
    const onMessage = (event: MessageEvent<ToChild>) => {
      if (event.source !== window.parent) return;
      const data = event.data;
      if (data?.type === "scene" && data.scene && typeof data.scene.js === "string") setScene(data.scene);
      else if (data?.type === "frame" && Number.isFinite(data.frame)) {
        setFrame(Math.max(0, Math.round(data.frame)));
        setSeq(typeof data.seq === "number" ? data.seq : undefined);
        setTick((count) => count + 1);
      }
    };
    window.addEventListener("message", onMessage);
    send({ type: "ready" });
    return () => window.removeEventListener("message", onMessage);
  }, []);
  React.useEffect(() => {
    if (!scene) return undefined;
    // Two animation frames: the Player has committed and the browser has painted what the scene drew.
    const id = requestAnimationFrame(() => requestAnimationFrame(() => send({ type: "drawn", frame, ...(seq !== undefined ? { seq } : {}) })));
    return () => cancelAnimationFrame(id);
  }, [scene, frame, seq, tick]);
  if (!scene) return null;
  return (
    <Boundary key={scene.js}>
      <Player
        component={Stage}
        inputProps={{ ...scene, clock: frame }}
        durationInFrames={Math.max(scene.frames, 2)}
        fps={FPS}
        compositionWidth={WIDTH}
        compositionHeight={HEIGHT}
        controls={false}
        // Remotion's Player catches a scene that throws while drawing and shows this instead of letting the error reach the boundary above,
        // so the failure is reported to the editor from here.
        errorFallback={({ error }) => {
          send({ type: "error", message: String(error?.message ?? error).slice(0, 300) });
          return <></>;
        }}
        numberOfSharedAudioTags={0}
        acknowledgeRemotionLicense
        style={{ width: "100%", height: "100%" }}
      />
    </Boundary>
  );
}

window.addEventListener("error", (event) => send({ type: "error", message: String(event.message).slice(0, 300) }));
createRoot(document.getElementById("root") as HTMLElement).render(<App />);
