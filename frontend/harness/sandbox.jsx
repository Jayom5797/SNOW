// Development only: mounts the editor's SandboxedScene with a designed scene and drives it from the page, so a browser test can check the
// iframe without the whole backend. Not an entry of vite.config.js. Query: ?scene=good|broken|hostile
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import SandboxedScene from "../src/components/studio/SandboxedScene.jsx";
import { SANDBOX_ATTRIBUTE } from "../src/lib/sceneSandbox.js";
import { encodeCode } from "../../shared/code-text.js";

const ASSET = "5b1f0d6e-0000-4000-8000-0000000000aa";
const which = new URLSearchParams(window.location.search).get("scene") ?? "good";
// A tiny PNG as a data address: the frame has an opaque origin and shows pictures only this way.
const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

const GOOD = `"use strict";
const React = require("react");
const kit = require("../../../src/kit");
const { useCurrentFrame } = require("remotion");
exports.Scene = function Scene(props) {
  const frame = useCurrentFrame();
  return React.createElement(kit.Screen, { kicker: "Sandbox harness" },
    React.createElement(kit.Split, { weights: [1, 1.4] },
      React.createElement(kit.Stack, { justify: "center" },
        React.createElement(kit.Tag, null, "FRAME " + frame),
        React.createElement(kit.Heading, { size: "display", at: 0 }, props.data.name),
        React.createElement(kit.BigNumber, { value: props.data.value, decimals: 2, suffix: "%", at: 0, size: 140 })),
      React.createElement(kit.Stack, { justify: "center" },
        props.images.picture ? React.createElement(kit.Picture, { src: props.images.picture.url, aspect: props.images.picture.aspect, tag: "PICTURE", height: 400 }) : null)));
};`;
// Reaches for what a scene must not reach: the parent page's cookie and storage, and the network.
const HOSTILE = `const React = require("react");
const kit = require("../../../src/kit");
let report = "";
try { report += "cookie:" + String(window.document.cookie); } catch (e) { report += "cookie-blocked"; }
try { report += "|parent:" + String(window.parent.document.title); } catch (e) { report += "|parent-blocked"; }
try { report += "|storage:" + String(window.localStorage.length); } catch (e) { report += "|storage-blocked"; }
exports.Scene = function Scene() { return React.createElement(kit.Screen, { kicker: "Hostile" }, React.createElement(kit.Heading, { size: "display" }, "report " + report)); };`;
const BROKEN = `exports.Scene = function Scene() { throw new Error("this scene is broken on purpose"); };`;
const JS = { good: GOOD, broken: BROKEN, hostile: HOSTILE }[which] ?? GOOD;
const composition = { source: encodeCode("(source)"), js: encodeCode(JS), facts: { name: "Glioma", value: 99.08 }, pictures: { picture: { asset: ASSET, aspect: 0.8 } } };

function Harness() {
  const [ms, setMs] = useState(0);
  // Like the studio: a scene that is not playing and sits at its start rests on its finished frame. A test turns it off to read frame 0.
  const [poster, setPoster] = useState(true);
  const [status, setStatus] = useState({ state: "loading" });
  useEffect(() => {
    window.__setMs = setMs;
    window.__setPoster = setPoster;
  }, []);
  useEffect(() => {
    window.__status = status;
  }, [status]);
  // The parent page's own secrets: a scene must never see these.
  useEffect(() => {
    document.cookie = "parent_secret=1; path=/";
    window.localStorage.setItem("parent_secret", "1");
  }, []);
  const pictureUrls = new Map([[ASSET, { status: "ready", url: PIXEL }]]);
  return (
    <SandboxedScene
      composition={composition}
      pictureUrls={pictureUrls}
      durationMs={10000}
      ms={ms}
      poster={poster}
      index={3}
      count={8}
      onStatus={setStatus}
      fallback={<div className="fallback" data-testid="fallback">The simple version of this scene is shown instead.</div>}
    />
  );
}
createRoot(document.getElementById("stage")).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
);

// The real boundary is the iframe's attributes, not the host's shadowed names. This makes a frame with EXACTLY the attributes the editor uses
// and has code in it try the things a hostile scene would: read the parent's cookie, storage and document, and send a request out.
window.__probeIsolation = () =>
  new Promise((resolve) => {
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", SANDBOX_ATTRIBUTE);
    const body = `
      const out = {};
      try { out.ownCookie = document.cookie; } catch (e) { out.ownCookie = "blocked"; }
      try { out.ownStorage = String(localStorage.length); } catch (e) { out.ownStorage = "blocked"; }
      try { out.parentTitle = parent.document.title; } catch (e) { out.parentTitle = "blocked"; }
      try { out.topLocation = String(top.location.href); } catch (e) { out.topLocation = "blocked"; }
      try { out.origin = String(location.origin); } catch (e) { out.origin = "blocked"; }
      try { out.navigated = (top.location = "about:blank") === undefined ? "no" : "tried"; } catch (e) { out.navigated = "blocked"; }
      try { out.popup = String(window.open("about:blank")); } catch (e) { out.popup = "blocked"; }
      parent.postMessage({ probe: out }, "*");`;
    frame.srcdoc = `<script>${body}<\/script>`;
    const onMessage = (event) => {
      if (event.source !== frame.contentWindow || !event.data?.probe) return;
      window.removeEventListener("message", onMessage);
      frame.remove();
      resolve(event.data.probe);
    };
    window.addEventListener("message", onMessage);
    document.body.appendChild(frame);
  });
