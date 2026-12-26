import { describe, expect, it } from "vitest";
import { encodeCode } from "../../../shared/code-text.js";
import { BLANK_PICTURE, FRAME_CSP, POSTER_AT, SANDBOX_ATTRIBUTE, frameAt, isFrameMessage, pictureAsDataUrl, posterFrame, sceneMessage, shownFrame } from "./sceneSandbox.js";

const composition = { source: encodeCode("s"), js: encodeCode("exports.Scene = 1;"), facts: { name: "Glioma" }, pictures: { picture: { asset: "5b1f0d6e-0000-4000-8000-0000000000aa", aspect: 0.8 } } };

describe("the sandbox attributes", () => {
  it("allows scripts and nothing else, never the page's own origin", () => {
    expect(SANDBOX_ATTRIBUTE).toBe("allow-scripts");
    expect(SANDBOX_ATTRIBUTE).not.toMatch(/same-origin|top-navigation|popups|forms|modals|downloads/);
  });
  it("allows no network from the frame", () => {
    expect(FRAME_CSP).toMatch(/connect-src 'none'/);
    expect(FRAME_CSP).toMatch(/default-src 'none'/);
    expect(FRAME_CSP).toMatch(/frame-src 'none'/);
    expect(FRAME_CSP).toMatch(/form-action 'none'/);
    expect(FRAME_CSP).not.toMatch(/https?:|\*/);
  });
  it("is the same policy the sandbox page itself carries", async () => {
    const { readFileSync, existsSync } = await import("node:fs");
    const page = new URL("../../public/scene-sandbox/index.html", import.meta.url);
    if (!existsSync(page)) return; // the page is built by the frontend build; unit tests may run before it
    const meta = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(readFileSync(page, "utf8"))?.[1];
    expect(meta).toBe(FRAME_CSP);
  });
});

describe("frameAt", () => {
  it("turns a time in the scene into a frame at 30 fps, kept inside the scene", () => {
    expect(frameAt(0, 10000)).toBe(0);
    expect(frameAt(1000, 10000)).toBe(30);
    expect(frameAt(9999, 10000)).toBe(299);
    expect(frameAt(50000, 10000)).toBe(299);
    expect(frameAt(-5, 10000)).toBe(0);
  });
});

describe("sceneMessage", () => {
  it("carries the code, the facts, the length and the pictures that were given as data addresses", () => {
    const message = sceneMessage({ composition, pictures: { "5b1f0d6e-0000-4000-8000-0000000000aa": "data:image/png;base64,AAAA" }, durationMs: 8000, index: 3, count: 8 });
    expect(message).toEqual({ type: "scene", scene: { js: "exports.Scene = 1;", images: { picture: { url: "data:image/png;base64,AAAA", aspect: 0.8 } }, data: { name: "Glioma" }, frames: 240, index: 3, count: 8 } });
  });
  it("never passes an address that is not a data address, so the frame cannot be sent to load one", () => {
    for (const url of ["https://evil.example/x.png", "blob:abc", "javascript:alert(1)", "//evil.example/x.png", undefined]) {
      const message = sceneMessage({ composition, pictures: { "5b1f0d6e-0000-4000-8000-0000000000aa": url }, durationMs: 8000 });
      expect(message.scene.images).toEqual({ picture: { url: BLANK_PICTURE, aspect: 0.8 } });
    }
  });
  it("gives a picture that is still loading a blank stand-in, so the scene's code never reads a missing entry", () => {
    const message = sceneMessage({ composition, pictures: {}, durationMs: 4000 });
    expect(message.scene.images.picture).toEqual({ url: BLANK_PICTURE, aspect: 0.8 });
    expect(BLANK_PICTURE.startsWith("data:image/")).toBe(true);
  });  it("gives the frame the code as text, decoded from the stored base64", () => {
    const message = sceneMessage({ composition, pictures: {}, durationMs: 4000 });
    expect(message.scene.js).toBe("exports.Scene = 1;");
  });
  it("refuses a scene whose stored code is not base64, so damaged code is never sent to run", () => {
    expect(() => sceneMessage({ composition: { ...composition, js: "exports.Scene = 1;" }, pictures: {}, durationMs: 4000 })).toThrow(/not stored in the expected form/);
  });
  it("copes with a scene with no pictures or no length", () => {
    const { pictures: _p, ...bare } = composition;
    expect(sceneMessage({ composition: bare, durationMs: 0 }).scene).toMatchObject({ images: {}, frames: 2 });
  });
});

describe("isFrameMessage", () => {
  const frame = {};
  const from = (data, source = frame) => ({ data, source });
  it("accepts the three messages the frame sends, from the frame only", () => {
    expect(isFrameMessage(from({ type: "ready" }), frame)).toBe(true);
    expect(isFrameMessage(from({ type: "drawn", frame: 12 }), frame)).toBe(true);
    expect(isFrameMessage(from({ type: "error", message: "boom" }), frame)).toBe(true);
    expect(isFrameMessage(from({ type: "ready" }, {}), frame)).toBe(false);
  });
  it("ignores anything else, whoever sent it", () => {
    expect(isFrameMessage(from({ type: "drawn", frame: "x" }), frame)).toBe(false);
    expect(isFrameMessage(from({ type: "error", message: 5 }), frame)).toBe(false);
    expect(isFrameMessage(from({ type: "scene" }), frame)).toBe(false);
    expect(isFrameMessage(from("ready"), frame)).toBe(false);
    expect(isFrameMessage(from(null), frame)).toBe(false);
    expect(isFrameMessage(from({ type: "ready" }), null)).toBe(false);
  });
});

describe("pictureAsDataUrl", () => {
  const blobOf = (type, size = 10) => ({ type, size });
  const fetchOf = (blob, ok = true) => async () => ({ ok, blob: async () => blob });
  const reader = async (blob) => `data:${blob.type};base64,AAAA`;
  it("turns a small image into a data address", async () => {
    expect(await pictureAsDataUrl("/x", fetchOf(blobOf("image/png")), reader)).toBe("data:image/png;base64,AAAA");
  });
  it("refuses a file that is not an image, an SVG, a huge file, a failed request, or a thrown error", async () => {
    expect(await pictureAsDataUrl("/x", fetchOf(blobOf("text/html")), reader)).toBeNull();
    expect(await pictureAsDataUrl("/x", fetchOf(blobOf("image/svg+xml")), reader)).toBeNull();
    expect(await pictureAsDataUrl("/x", fetchOf(blobOf("image/png", 6 * 1024 * 1024)), reader)).toBeNull();
    expect(await pictureAsDataUrl("/x", fetchOf(blobOf("image/png"), false), reader)).toBeNull();
    expect(await pictureAsDataUrl("/x", async () => { throw new Error("offline"); }, reader)).toBeNull();
  });
});
describe("the frame a paused scene rests on", () => {
  it("is a finished frame, 85 percent in, so every entrance has played", () => {
    expect(POSTER_AT).toBe(0.85);
    expect(posterFrame(10000)).toBe(255);
    expect(posterFrame(4000)).toBe(102);
  });
  it("shows the finished frame when the scene is paused at its start", () => {
    expect(shownFrame({ ms: 0, durationMs: 10000, poster: true })).toBe(255);
    expect(shownFrame({ ms: 150, durationMs: 10000, poster: true })).toBe(255);
  });
  it("follows the playhead once it has moved, or while playing, so motion can be seen", () => {
    expect(shownFrame({ ms: 2000, durationMs: 10000, poster: true })).toBe(60);
    expect(shownFrame({ ms: 0, durationMs: 10000, poster: false })).toBe(0);
    expect(shownFrame({ ms: 151, durationMs: 10000, poster: true })).toBe(5);
  });
  it("never goes past the last frame", () => {
    expect(shownFrame({ ms: 999999, durationMs: 10000, poster: true })).toBe(299);
    expect(posterFrame(0)).toBe(0);
  });
});
