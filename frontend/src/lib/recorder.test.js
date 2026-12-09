import { describe, expect, it } from "vitest";
import { MAX_RECORD_MS, deviceErrorMessage, formatClock, initialRecorderState, pickMime, recorderReducer } from "./recorder.js";

const run = (...actions) => actions.reduce((state, action) => recorderReducer(state, action), initialRecorderState);

describe("pickMime", () => {
  it("takes the first format the browser supports and strips the codecs", () => {
    const chrome = (type) => type.startsWith("video/webm") || type.startsWith("audio/webm");
    expect(pickMime("video", chrome)).toEqual({ mimeType: "video/webm;codecs=vp9,opus", base: "video/webm" });
    expect(pickMime("audio", chrome)).toEqual({ mimeType: "audio/webm;codecs=opus", base: "audio/webm" });
  });
  it("falls back to MP4 for Safari", () => {
    const safari = (type) => type === "video/mp4" || type === "audio/mp4";
    expect(pickMime("video", safari)?.base).toBe("video/mp4");
    expect(pickMime("audio", safari)?.base).toBe("audio/mp4");
  });
  it("answers null when nothing is supported or the kind is unknown", () => {
    expect(pickMime("audio", () => false)).toBeNull();
    expect(pickMime("film", () => true)).toBeNull();
  });
});

describe("formatClock", () => {
  it("shows minutes and seconds without rounding up", () => {
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(999)).toBe("0:00");
    expect(formatClock(65_000)).toBe("1:05");
    expect(formatClock(MAX_RECORD_MS)).toBe("5:00");
    expect(formatClock(-5)).toBe("0:00");
  });
});

describe("deviceErrorMessage", () => {
  it("explains each failure in words that say what to do", () => {
    expect(deviceErrorMessage({ name: "NotAllowedError" })).toMatch(/Allow it in the address bar/);
    expect(deviceErrorMessage({ name: "NotFoundError" })).toMatch(/No microphone was found/);
    expect(deviceErrorMessage({ name: "NotReadableError" }, "camera")).toMatch(/camera is in use by another app/);
    expect(deviceErrorMessage({ name: "SecurityError" })).toMatch(/secure \(https\)/);
    expect(deviceErrorMessage({ name: "unsupported" })).toMatch(/can't record audio/);
    expect(deviceErrorMessage(new Error("odd"), "camera")).toMatch(/camera couldn't be started/);
    expect(deviceErrorMessage(null)).toMatch(/microphone couldn't be started/);
  });
});

describe("recorderReducer", () => {
  it("goes through a full take: ask, open, record, stop, upload, saved", () => {
    const states = [];
    let state = initialRecorderState;
    for (const action of [{ type: "ask", camera: true }, { type: "opened", camera: true }, { type: "start" }, { type: "tick", elapsedMs: 4000 }, { type: "stopped", elapsedMs: 4100 }, { type: "upload" }, { type: "uploaded" }]) {
      state = recorderReducer(state, action);
      states.push(state.phase);
    }
    expect(states).toEqual(["asking", "ready", "recording", "recording", "review", "uploading", "saved"]);
    expect(state.elapsedMs).toBe(4100);
  });

  it("ignores actions that make no sense in the current state", () => {
    expect(run({ type: "start" }).phase).toBe("idle");
    expect(run({ type: "stopped", elapsedMs: 5 }).phase).toBe("idle");
    expect(run({ type: "ask", camera: false }, { type: "upload" }).phase).toBe("asking");
    expect(run({ type: "ask", camera: false }, { type: "opened", camera: false }, { type: "tick", elapsedMs: 5 }).elapsedMs).toBe(0);
  });

  it("never lets the clock pass five minutes", () => {
    const state = run({ type: "ask", camera: false }, { type: "opened", camera: false }, { type: "start" }, { type: "tick", elapsedMs: MAX_RECORD_MS + 9000 });
    expect(state.elapsedMs).toBe(MAX_RECORD_MS);
  });

  it("keeps the take when an upload fails, with the reason", () => {
    const state = run({ type: "ask", camera: false }, { type: "opened", camera: false }, { type: "start" }, { type: "stopped", elapsedMs: 1000 }, { type: "upload" }, { type: "upload-failed", message: "Offline." });
    expect(state.phase).toBe("review");
    expect(state.message).toBe("Offline.");
    expect(state.elapsedMs).toBe(1000);
  });

  it("returns to ready after throwing a take away, or to idle when asked not to reopen", () => {
    const review = run({ type: "ask", camera: true }, { type: "opened", camera: true }, { type: "start" }, { type: "stopped", elapsedMs: 800 });
    expect(recorderReducer(review, { type: "discard", reopen: true }).phase).toBe("ready");
    expect(recorderReducer(review, { type: "discard", reopen: false }).phase).toBe("idle");
    expect(recorderReducer(review, { type: "discard", reopen: true }).elapsedMs).toBe(0);
  });

  it("shows a failure and can start over", () => {
    const failed = run({ type: "ask", camera: false }, { type: "failed", message: "Blocked." });
    expect(failed).toMatchObject({ phase: "error", message: "Blocked." });
    expect(recorderReducer(failed, { type: "close" })).toEqual(initialRecorderState);
  });

  it("remembers when the camera could not start but audio did", () => {
    const state = run({ type: "ask", camera: true }, { type: "opened", camera: false, cameraProblem: "No camera was found." });
    expect(state).toMatchObject({ phase: "ready", camera: false, cameraProblem: "No camera was found." });
  });
});
