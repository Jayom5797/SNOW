import { describe, expect, it, vi } from "vitest";
import { MP4_TYPES, clock, exportSupport, pickMp4Type, startCapture, videoFileName } from "./exportVideo.js";

const recorderThatKnows = (...types) => ({ isTypeSupported: (type) => types.includes(type) });

describe("pickMp4Type", () => {
  it("takes the first MP4 type the browser can record", () => {
    expect(pickMp4Type(recorderThatKnows(MP4_TYPES[1], MP4_TYPES[3]))).toBe(MP4_TYPES[1]);
  });
  it("is null for a browser that records only WebM, or has no recorder", () => {
    expect(pickMp4Type(recorderThatKnows("video/webm"))).toBeNull();
    expect(pickMp4Type(undefined)).toBeNull();
    expect(pickMp4Type({})).toBeNull();
  });
});

describe("exportSupport", () => {
  const fake = (over = {}) => ({ navigator: { mediaDevices: { getDisplayMedia() {} } }, MediaRecorder: recorderThatKnows(MP4_TYPES[0]), CropTarget: { fromElement() {} }, ...over });
  it("is ok when the tab can be recorded and an MP4 can be written", () => {
    expect(exportSupport(fake())).toEqual({ ok: true, mime: MP4_TYPES[0], cropping: true, reason: "" });
  });
  it("still works without region capture, and says it records the whole tab then", () => {
    expect(exportSupport(fake({ CropTarget: undefined }))).toMatchObject({ ok: true, cropping: false });
  });
  it("says why when the browser can't record a tab", () => {
    const result = exportSupport(fake({ navigator: { mediaDevices: {} } }));
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/Chrome or Edge/);
  });
  it("says why when it can't write an MP4, and never offers WebM under an MP4 name", () => {
    const result = exportSupport(fake({ MediaRecorder: recorderThatKnows("video/webm") }));
    expect(result.ok).toBe(false);
    expect(result.mime).toBeNull();
    expect(result.reason).toMatch(/MP4/);
  });
});

describe("videoFileName", () => {
  it("makes a plain file name that ends in .mp4", () => {
    expect(videoFileName("Ghostlight Isles: A 3D Pirate Strategy Game")).toBe("ghostlight-isles-a-3d-pirate-strategy-game.mp4");
  });
  it("removes accents, slashes and dots, and never leaves a path", () => {
    expect(videoFileName("Café ../../évil\\name")).toBe("cafe-evil-name.mp4");
  });
  it("has a name when the title is empty or only symbols", () => {
    expect(videoFileName("")).toBe("codetrail-video.mp4");
    expect(videoFileName("???")).toBe("codetrail-video.mp4");
    expect(videoFileName(null)).toBe("codetrail-video.mp4");
  });
  it("keeps it short", () => {
    expect(videoFileName("a".repeat(200)).length).toBeLessThanOrEqual(64);
  });
});

describe("clock", () => {
  it("writes minutes and seconds", () => {
    expect(clock(7)).toBe("0:07");
    expect(clock(75)).toBe("1:15");
  });
});

describe("startCapture", () => {
  function environment({ deny = false, crop = true } = {}) {
    const track = { cropTo: vi.fn(async () => {}), stop: vi.fn(), addEventListener: vi.fn() };
    const audio = { stop: vi.fn() };
    const stream = { getVideoTracks: () => [track], getAudioTracks: () => [audio], getTracks: () => [track, audio] };
    const recorders = [];
    class Recorder {
      constructor(source, options) {
        this.options = options;
        this.state = "inactive";
        recorders.push(this);
      }
      start() {
        this.state = "recording";
      }
      stop() {
        this.state = "inactive";
        this.ondataavailable?.({ data: { size: 4 } });
        this.onstop?.();
      }
    }
    return {
      track,
      audio,
      recorders,
      env: {
        navigator: { mediaDevices: { getDisplayMedia: vi.fn(async () => { if (deny) throw Object.assign(new Error("no"), { name: "NotAllowedError" }); return stream; }) } },
        MediaRecorder: Recorder,
        Blob: class { constructor(parts, options) { this.parts = parts; this.type = options.type; } },
        CropTarget: crop ? { fromElement: vi.fn(async () => "target") } : undefined,
      },
    };
  }
  it("asks for this tab with sound and records with the MP4 type", async () => {
    const { env, recorders } = environment();
    const capture = await startCapture({ element: {}, mime: MP4_TYPES[0], env });
    const request = env.navigator.mediaDevices.getDisplayMedia.mock.calls[0][0];
    expect(request.preferCurrentTab).toBe(true);
    expect(request.audio).toBe(true);
    expect(request.video.cursor).toBe("never");
    expect(recorders[0].options.mimeType).toBe(MP4_TYPES[0]);
    expect(capture.hasAudio).toBe(true);
  });
  it("narrows the recording to the stage", async () => {
    const { env, track } = environment();
    const capture = await startCapture({ element: {}, mime: MP4_TYPES[0], env });
    expect(track.cropTo).toHaveBeenCalledWith("target");
    expect(capture.cropped).toBe(true);
  });
  it("records the whole tab when region capture is missing", async () => {
    const { env } = environment({ crop: false });
    expect((await startCapture({ element: {}, mime: MP4_TYPES[0], env })).cropped).toBe(false);
  });
  it("stop() gives one MP4 blob and lets go of the tab", async () => {
    const { env, track, audio } = environment();
    const capture = await startCapture({ element: {}, mime: MP4_TYPES[0], env });
    const blob = await capture.stop();
    expect(blob.type).toBe("video/mp4");
    expect(blob.parts).toHaveLength(1);
    expect(track.stop).toHaveBeenCalled();
    expect(audio.stop).toHaveBeenCalled();
  });
  it("cancel() throws the recording away and lets go of the tab", async () => {
    const { env, track } = environment();
    const capture = await startCapture({ element: {}, mime: MP4_TYPES[0], env });
    capture.cancel();
    expect(track.stop).toHaveBeenCalled();
  });
  it("explains in plain words when the person says no", async () => {
    const { env } = environment({ deny: true });
    await expect(startCapture({ element: {}, mime: MP4_TYPES[0], env })).rejects.toThrow(/was not allowed.*choose This tab/);
  });
});
