// Development only: mounts the outline editor and the build board with sample data, so a browser test can drive them without the
// backend. Not part of the production build (it is not an entry of vite.config.js).
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import "../src/styles/living-ui.css";
import "../src/styles/app.css";
import "../src/styles/account.css";
import "../src/styles/studio.css";
import BuildBoard from "../src/components/create/BuildBoard.jsx";
import OutlineEditor from "../src/components/create/OutlineEditor.jsx";
import { summarize } from "../src/lib/outline.js";

const OUTLINE = {
  title: "NeuroSight",
  look: "calm",
  scenes: [
    { layout: "title", seconds: 4, purpose: "Open with the name of the platform and what it is" },
    { layout: "statement", seconds: 5, purpose: "Say what a bare classifier cannot tell you" },
    { layout: "diagram", seconds: 8, purpose: "Show how the models feed one meta learner", hints: ["README.md"] },
    { layout: "result", seconds: 6, purpose: "Show one sample scan with its confidence", picture: { path: "data/samples/glioma_sample.jpg" } },
    { layout: "end", seconds: 4, purpose: "Close with the name, using the creator's line exactly" },
  ],
};

function Harness() {
  const [outline, setOutline] = useState(OUTLINE);
  const [confirmed, setConfirmed] = useState(0);
  const [retried, setRetried] = useState([]);
  const [mode, setMode] = useState(new URLSearchParams(window.location.search).get("view") === "build" ? "build" : "outline");
  const states = [{ status: "ready" }, { status: "ready", note: "glioma.png: That picture is too big. The scene keeps its words." }, { status: "building", placing: false }, { status: "failed", message: "The helper stopped before it built this scene." }, { status: "waiting" }];
  window.__create = { outline, confirmed, retried, mode };
  return (
    <MemoryRouter>
      <div style={{ maxWidth: 900, margin: "0 auto", padding: 16 }}>
        {mode === "outline" ? (
          <OutlineEditor outline={outline} onChange={setOutline} onConfirm={() => setConfirmed((n) => n + 1)} />
        ) : (
          <BuildBoard outline={outline} states={states} summary={summarize(states)} tourId="tour-1" onRetry={(index) => setRetried((list) => [...list, index])} editorHref="/tours/tour-1" />
        )}
      </div>
    </MemoryRouter>
  );
}
createRoot(document.getElementById("root")).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
);
