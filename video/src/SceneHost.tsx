import React from "react";
import * as ReactJsxRuntime from "react/jsx-runtime";
import * as RemotionAll from "remotion";
import { staticFile } from "remotion";
import * as Kit from "./kit";
import { SceneClock, useSceneFrame } from "./kit/clock";
import { PaletteProvider } from "./palette";
import type { StyleTokens } from "./palette";

// The host that runs a scene a model WROTE as code (task 50). The scene arrives as compiled JavaScript (esbuild turns the TSX into a CommonJS
// module on the server) in the composition's input props. It is treated as untrusted:
//   1. before it gets here, shared/scene-code.js refused banned calls and imports in its text;
//   2. here it is run with `require` limited to react, remotion and the kit, and with the browser's dangerous globals shadowed;
//   3. a Content-Security-Policy meta tag stops fetch, XHR, WebSocket and form posts from this page, so code that got past 1 and 2
//      still cannot send anything anywhere;
//   4. the page holds no cookies, no session and no storage of the product (the exporter's browser opens only this bundle).
// Shadowing and the text check are defence in depth, not a boundary: the boundary is 3 and 4 here and, in the editor, a sandboxed iframe.

const MODULES: Record<string, unknown> = {
  react: React,
  "react/jsx-runtime": ReactJsxRuntime,
  // Scene code reads time through the scene clock: the editor drives it from the playhead, the export from the frame being drawn.
  remotion: { ...RemotionAll, useCurrentFrame: useSceneFrame },
  "../../../src/kit": Kit,
};
/** Names a scene must not reach. They are passed to the scene's function as undefined parameters, so the name resolves to nothing. */
const SHADOWED = [
  "fetch", "XMLHttpRequest", "WebSocket", "EventSource", "WebTransport", "navigator", "localStorage", "sessionStorage", "indexedDB", "caches",
  "document", "window", "self", "top", "parent", "frames", "opener", "globalThis", "location", "history", "Function", "importScripts",
  "Worker", "SharedWorker", "postMessage", "open", "close", "XMLHttpRequestUpload", "BroadcastChannel", "MessageChannel", "Image", "Audio",
  "setTimeout", "setInterval", "requestAnimationFrame", "queueMicrotask", "process", "WebAssembly", "Proxy", "Reflect",
] as const;

let policyApplied = false;
/**
 * Once per page: no network from here except the page's own origin and the `allow` origins (where the scene's pictures are kept).
 * `connect-src 'none'` stops fetch, XHR, WebSocket, EventSource and sendBeacon. The other lists stop a scene from loading an image, a
 * style sheet, a font, a script or a frame from anywhere else, which would also carry data out in the address.
 * Not covered by a meta policy: navigating the page away (location = ...) and window.open. That is why the checker runs where it has no
 * route to the internet at all (an isolated VPC, see infra), and why the editor runs a scene in a sandboxed iframe.
 */
export function applyScenePolicy(allow: string[] = []) {
  if (policyApplied || typeof document === "undefined") return;
  policyApplied = true;
  const from = ["'self'", "data:", "blob:", ...allow].join(" ");
  const meta = document.createElement("meta");
  meta.httpEquiv = "Content-Security-Policy";
  meta.content = [
    "connect-src 'none'",
    `img-src ${from}`,
    `media-src ${from}`,
    "font-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    "script-src 'self' 'unsafe-eval' 'unsafe-inline'",
    "frame-src 'none'",
    "object-src 'none'",
    "worker-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
  ].join("; ");
  document.head.appendChild(meta);
}
let locked = false;
/**
 * Takes away the ways a function can reach the global object without naming it. In strict mode a plain call has no `this`, but
 * `(() => {}).constructor("return this")()` and `Object.constructor(...)` build a sloppy function that returns the global object. Making
 * `constructor` of the function prototypes undefined closes that route; `new Function` used here by the host itself is not affected.
 * Called once, before the first scene is loaded.
 */
export function lockFunctionConstructors() {
  if (locked) return;
  locked = true;
  const prototypes = [Function.prototype, Object.getPrototypeOf(async function () {}), Object.getPrototypeOf(function* () {}), Object.getPrototypeOf(async function* () {})];
  for (const prototype of prototypes) {
    try {
      Object.defineProperty(prototype, "constructor", { value: undefined, writable: false, configurable: false });
    } catch {
      // already locked, or this engine refuses: the strict-mode and policy layers remain
    }
  }
}

/**
 * Turns compiled scene JavaScript into its `Scene` component. Throws with a plain message when the code does not load.
 * The code runs in strict mode (no implicit global `this`), with the dangerous names shadowed. `unsafe` turns strict mode and the lock off:
 * it exists only so the tests can prove that the page policy holds even for code that reached the global object. Nothing in the product sets it.
 */
export function loadScene(js: string, { unsafe = false }: { unsafe?: boolean } = {}): React.ComponentType<SceneProps> {
  if (!unsafe) lockFunctionConstructors();
  const module: { exports: { Scene?: unknown } } = { exports: {} };
  const requireModule = (name: string) => {
    if (!Object.prototype.hasOwnProperty.call(MODULES, name)) throw new Error(`import "${name}" is not allowed in a scene`);
    return MODULES[name];
  };
  // eslint-disable-next-line no-new-func
  const run = new Function("require", "module", "exports", ...SHADOWED, `${unsafe ? "" : '"use strict";\n'}${js}\n//# sourceURL=scene.js`);
  run(requireModule, module, module.exports, ...SHADOWED.map(() => undefined));
  const Scene = module.exports.Scene;
  if (typeof Scene !== "function") throw new Error("The scene did not export a component named Scene.");
  return Scene as React.ComponentType<SceneProps>;
}
export type SceneImages = Record<string, { url: string; aspect: number }>;
export type SceneImageInput = Record<string, { url?: string; file?: string; aspect: number }>;
export type SceneProps = { images: SceneImages; data: unknown };
export type SceneCodeInput = { style?: StyleTokens; js: string; images: SceneImageInput; data: unknown; frames: number; index: number; count: number; allow?: string[]; /** Tests only: run the code with the global object reachable, to prove the page policy holds. Never set by the product. */ unsafe?: boolean; /** The editor's clock: the frame to show. Without it the scene follows Remotion's own frame (the export). */ clock?: number };

export const SceneCodeStage: React.FC<SceneCodeInput> = ({ js, images, data, frames, index, count, allow, clock, unsafe, style }) => {
  applyScenePolicy(allow);
  const Scene = React.useMemo(() => loadScene(js, { unsafe }), [js, unsafe]);
  const made = React.useMemo<SceneImages>(() => Object.fromEntries(Object.entries(images ?? {}).map(([path, item]) => [path, { url: item.file ? staticFile(item.file) : (item.url ?? ""), aspect: item.aspect }])), [images]);
  return (
    <PaletteProvider style={style}>
      <SceneClock.Provider value={clock ?? null}>
        <Kit.SceneInfo.Provider value={{ index, count, frames }}>
          <Scene images={made} data={data} />
        </Kit.SceneInfo.Provider>
      </SceneClock.Provider>
    </PaletteProvider>
  );
};

/** What a scene looks like with no code yet: used as the composition's default so Studio can open it. */
export const EMPTY_SCENE_JS = "exports.Scene = function Scene() { return null; };";
