import { useEffect, useMemo, useRef, useState } from "react";
import useMediaClock from "../../hooks/useMediaClock.js";
import { wordsOfSegment } from "../../lib/captions.js";
import { barsFor } from "../../lib/waveform.js";
import { cutWithin } from "../../lib/pauses.js";
import { clipAt, dropIndex, fitScale, layoutClips, moveClip, playWindow, playedLength, playedOffset, resetTrim, snapPoints, snapTo, splitAtCuts, splitScene, trimEnd, trimStart } from "../../lib/timeline.js";
import { mediaTimeAt } from "../../lib/singleVideo.js";
import { formatClock } from "../../lib/recorder.js";
import { playableRecording } from "../../lib/recordings.js";

const MIN_SCALE = 6;
const MAX_SCALE = 120;
const SNAP_PX = 8;
const DRAG_PX = 5;
const STEPS_S = [1, 2, 5, 10, 15, 30, 60, 120];

const asSeconds = (ms) => `${(ms / 1000).toFixed(1)} s`;
const GUTTER = 108;
// The extra tracks under the scenes. Each can be hidden, like the layers of a video editor.
const TRACKS = [
  { id: "highlights", label: "Highlights" },
  { id: "captions", label: "Captions" },
  { id: "media", label: "Media" },
  { id: "narration", label: "Narration" },
];
const EyeIcon = ({ on }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12z" />
    <circle cx="12" cy="12" r="2.6" />
    {on ? null : <path d="M4 4l16 16" />}
  </svg>
);
const SpeakerIcon = ({ on }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M4 9v6h4l5 4V5L8 9H4z" />
    {on ? <path d="M16 9a4 4 0 010 6M18.5 6.5a8 8 0 010 11" /> : <path d="M16 9l5 6M21 9l-5 6" />}
  </svg>
);

/**
 * The tour as clips on a timeline: scenes in order, each as wide as the part of its recording that
 * plays. Click to place the playhead, drag a clip to reorder, drag its edges to trim, split at the
 * playhead. The selected scene's recording plays underneath, so the playhead and the marks you set
 * come from what you hear.
 *
 * Nothing here changes a recording. A trim only chooses which part plays, and a split makes a
 * second scene that plays the other part of the same recording.
 *
 * `edit(change, group)` is the draft's edit function. `change` gets the tour content.
 */
// The voice being recorded, drawn as it comes in from the start of the selected scene.
function LiveVoice({ live, at, px }) {
  const width = Math.max(px(live.elapsedMs), 4);
  const count = Math.max(1, Math.floor(width / 3));
  const bars = Array.from({ length: count }, (_, i) => live.samples[Math.min(live.samples.length - 1, Math.floor((i / count) * live.samples.length))] ?? 0);
  return (
    <div className="timeline__live" data-testid="live-wave" style={{ left: px(at), width }}>
      <svg className="timeline__wave" viewBox={`0 0 ${bars.length} 1`} preserveAspectRatio="none">
        {bars.map((value, i) => <rect key={i} x={i + 0.15} y={0.5 - Math.max(value, 0.04) / 2} width="0.7" height={Math.max(value, 0.04)} />)}
      </svg>
    </div>
  );
}
export default function TourTimeline({ live = null, scenes, edit, disabled = false, selectedKey: chosenKey, onSelect, diagrams = [], extra = { segments: new Map(), peaks: new Map() }, onPlayback, transportRef = null }) {
  const box = useRef(null);
  const [scale, setScale] = useState(40);
  const [fitted, setFitted] = useState(false);
  const [snap, setSnap] = useState(true);
  // The page may own the selection (so the scene list and the stage follow it); alone, the timeline keeps its own.
  const [ownKey, setOwnKey] = useState(scenes[0]?.key ?? null);
  const selectedKey = onSelect ? (chosenKey ?? scenes[0]?.key ?? null) : ownKey;
  const setSelectedKey = onSelect ?? setOwnKey;
  const [cursor, setCursor] = useState(0);
  const [pendingSeek, setPendingSeek] = useState(null);
  const [drag, setDrag] = useState(null);
  const [note, setNote] = useState("");
  const [element, setElement] = useState(null);
  const [media, setMedia] = useState({ status: "none" });
  const hasLayers = scenes.some((scene) => (scene.layers ?? []).length > 0);
  const [shownTracks, setShownTracks] = useState({ highlights: true, captions: true, media: true, narration: true });
  const [muted, setMuted] = useState(false);

  const layout = useMemo(() => layoutClips(scenes), [scenes]);
  const labelsOf = (scene, highlight) => {
    const diagram = diagrams.find((item) => item.id === scene.diagram_id)?.content;
    const names = highlight.nodes.map((key) => diagram?.nodes.find((node) => node.key === key)?.label ?? key);
    const links = highlight.edges.map((key) => diagram?.edges.find((edge) => edge.key === key)?.label ?? "connection");
    return [...names, ...links].join(", ");
  };
  const points = useMemo(() => snapPoints(layout, scenes), [layout, scenes]);
  const selected = scenes.find((scene) => scene.key === selectedKey) ?? null;
  const selectedClip = layout.clips.find((clip) => clip.key === selectedKey) ?? null;
  const recordingId = selected?.recording?.id ?? null;

  // Fit the whole tour to the width once, then leave the zoom to the user.
  useEffect(() => {
    if (fitted || !box.current || layout.total === 0) return;
    setScale(Math.round(fitScale(layout.total, box.current.clientWidth - 24 - GUTTER)));
    setFitted(true);
  }, [layout.total, fitted]);

  // A deleted or merged scene can no longer be selected.
  useEffect(() => {
    if (selectedKey && !scenes.some((scene) => scene.key === selectedKey)) setSelectedKey(scenes[0]?.key ?? null);
  }, [scenes, selectedKey]);

  // The selected scene's recording, ready to play.
  useEffect(() => {
    setMedia({ status: recordingId ? "loading" : "none" });
    setElement(null);
    if (!recordingId) return undefined;
    let stale = false;
    let release = () => {};
    playableRecording(recordingId).then((result) => {
      if (stale) {
        if (result.ok) result.release();
        return;
      }
      if (result.ok) {
        release = result.release;
        setMedia({ status: "ready", url: result.url, kind: result.kind });
      } else setMedia({ status: "error", message: result.message });
    });
    return () => {
      stale = true;
      release();
    };
  }, [recordingId]);

  const clock = useMediaClock(media.status === "ready" ? element : null, selected?.recording?.duration_ms ?? 0);

  useEffect(() => {
    if (pendingSeek !== null && element && media.status === "ready") {
      clock.seek(pendingSeek);
      setPendingSeek(null);
    }
  }, [pendingSeek, element, media.status]);

  useEffect(() => {
    onPlayback?.({ sceneKey: selectedKey, ms: media.status === "ready" ? clock.ms : null, playing: clock.playing });
  }, [selectedKey, media.status, clock.ms, clock.playing]);
  const window_ = selectedClip?.window ?? null;
  const ready = media.status === "ready" && Boolean(element);
  // The play button on the stage drives the same clock as the one in the timeline bar.
  if (transportRef) transportRef.current = { toggle: clock.toggle, ready };
  // Where the playhead is drawn: from the playing recording when there is one, else the last click.
  const playheadMs = ready && selectedClip && window_ ? selectedClip.at + Math.min(playedOffset(selected, clock.ms), selectedClip.length) : cursor;
  const px = (ms) => (ms / 1000) * scale;
  const ms = (pixels) => (pixels / scale) * 1000;

  function select(key, seekRaw = null) {
    setSelectedKey(key);
    if (seekRaw !== null) setPendingSeek(seekRaw);
  }

  function placePlayhead(timelineMs) {
    const found = clipAt(layout, timelineMs);
    if (!found) return;
    setCursor(Math.round(layout.clips[found.clip.index].at + found.offset));
    select(found.clip.key, found.clip.window.recorded ? mediaTimeAt(scenes[found.clip.index], found.offset) : null);
  }

  function onRulerClick(event) {
    const rect = event.currentTarget.getBoundingClientRect();
    placePlayhead(ms(event.clientX - rect.left));
  }

  const apply = (change, group = null, message = "") => {
    edit((content) => ({ ...content, scenes: change(content.scenes) }), group);
    if (message) setNote(message);
  };
  const changeSelected = (change, group = null, message = "") => apply((list) => list.map((scene) => (scene.key === selectedKey ? change(scene) : scene)), group, message);
  const labelOf = (scene, index) => scene.title || `Scene ${index + 1}`;

  function markStart() {
    changeSelected((scene) => trimStart(scene, clock.ms), null, `Scene starts at ${formatClock(clock.ms)} of its recording.`);
  }
  function markEnd() {
    changeSelected((scene) => trimEnd(scene, clock.ms), null, `Scene ends at ${formatClock(clock.ms)} of its recording.`);
  }
  function split() {
    const result = splitScene(scenes, selectedKey, clock.ms);
    if (!result.ok) {
      setNote(result.message);
      return;
    }
    apply(() => result.scenes, null, `Split at ${formatClock(clock.ms)}. The new scene plays the rest of the recording.`);
  }

  function splitAtSkipped() {
    const result = splitAtCuts(scenes, selectedKey);
    if (!result.ok) {
      setNote(result.message);
      return;
    }
    apply(() => result.scenes, null, `Cut into ${result.keys.length} ${result.keys.length === 1 ? "scene" : "scenes"}: each kept part is its own scene now.`);
  }

  // Dragging works on the element that was pressed (pointer capture), so no listeners are left
  // on the document when the button is released somewhere else.
  function startClipDrag(event, clip) {
    if (disabled || event.button !== 0 || event.target.dataset.handle) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({ kind: "move", key: clip.key, startX: event.clientX, dx: 0, moved: false, offset: event.clientX - event.currentTarget.getBoundingClientRect().left });
  }
  function startHandleDrag(event, clip, edge) {
    if (disabled || event.button !== 0 || !clip.window.recorded) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({ kind: edge, key: clip.key, startX: event.clientX, base: edge === "start" ? clip.window.start : clip.window.end, value: edge === "start" ? clip.window.start : clip.window.end });
  }
  function onPointerMove(event) {
    if (!drag) return;
    if (drag.kind === "move") {
      const dx = event.clientX - drag.startX;
      setDrag({ ...drag, dx, moved: drag.moved || Math.abs(dx) > DRAG_PX });
      return;
    }
    const clip = layout.clips.find((item) => item.key === drag.key);
    // The drag is in played time (the timeline is drawn without the cuts), so it is turned back into recording time.
    const dragged = ms(event.clientX - drag.startX);
    const dragScene = scenes[clip?.index ?? 0];
    let value = !clip || !(dragScene.cuts?.length > 0) ? drag.base + dragged : drag.kind === "start" ? (dragged < 0 ? drag.base + dragged : mediaTimeAt(dragScene, dragged)) : mediaTimeAt(dragScene, playedLength(dragScene) + dragged);
    if (snap && clip) {
      const raw = [0, clip.window.raw, ...(scenes[clip.index].highlights ?? []).map((item) => item.at_ms)];
      value = snapTo(value, raw, ms(SNAP_PX));
    }
    setDrag({ ...drag, value });
  }
  function onPointerUp(event, clip) {
    if (!drag) return;
    const finished = drag;
    setDrag(null);
    if (finished.kind === "move") {
      if (!finished.moved) {
        const rect = event.currentTarget.getBoundingClientRect();
        const offset = Math.min(Math.max(ms(event.clientX - rect.left), 0), clip.length);
        setCursor(Math.round(clip.at + offset));
        select(clip.key, clip.window.recorded ? mediaTimeAt(scenes[clip.index], offset) : null);
        return;
      }
      const middle = clip.at + clip.length / 2 + ms(finished.dx);
      const to = dropIndex(layout, clip.key, middle);
      if (to !== clip.index) apply((list) => moveClip(list, clip.index, to), null, `Moved ${labelOf(scenes[clip.index], clip.index)} to position ${to + 1}.`);
      return;
    }
    const edge = finished.kind;
    changeSelectedKey(clip.key, (scene) => (edge === "start" ? trimStart(scene, finished.value) : trimEnd(scene, finished.value)));
    setNote(`${edge === "start" ? "Start" : "End"} of ${labelOf(scenes[clip.index], clip.index)} set to ${formatClock(finished.value)}.`);
  }
  function changeSelectedKey(key, change, group = null) {
    apply((list) => list.map((scene) => (scene.key === key ? change(scene) : scene)), group);
  }

  function onHandleKey(event, clip, edge) {
    if (disabled || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    event.preventDefault();
    const step = (event.shiftKey ? 1000 : 100) * (event.key === "ArrowLeft" ? -1 : 1);
    const current = edge === "start" ? clip.window.start : clip.window.end;
    changeSelectedKey(clip.key, (scene) => (edge === "start" ? trimStart(scene, current + step) : trimEnd(scene, current + step)), `trim:${clip.key}:${edge}`);
  }

  function onClipKey(event, clip) {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setCursor(clip.at);
      select(clip.key, clip.window.recorded ? clip.window.start : null);
    } else if (event.altKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      event.preventDefault();
      if (disabled) return;
      const to = clip.index + (event.key === "ArrowLeft" ? -1 : 1);
      if (to >= 0 && to < scenes.length) apply((list) => moveClip(list, clip.index, to), null, `Moved ${labelOf(scenes[clip.index], clip.index)} to position ${to + 1}.`);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const delta = (event.shiftKey ? 5000 : 500) * (event.key === "ArrowLeft" ? -1 : 1);
      if (clip.key === selectedKey && ready) clock.seek(clock.ms + delta);
    }
  }

  const step = STEPS_S.find((seconds) => seconds * scale >= 64) ?? STEPS_S[STEPS_S.length - 1];
  const ticks = [];
  for (let t = 0; t * 1000 <= layout.total + step * 1000; t += step) ticks.push(t);
  const width = Math.max(px(layout.total), 1);
  const trimmed = Boolean(selected?.trim);
  const markable = ready && !disabled;
  const insideWindow = ready && window_ && clock.ms >= window_.start && clock.ms <= window_.end;

  return (
    <div className="timeline" data-testid="timeline">
      <div className="timeline__bar" role="toolbar" aria-label="Timeline tools">
        <button type="button" className="tl-btn tl-btn--play" onClick={clock.toggle} disabled={!ready} aria-label={clock.playing ? "Pause" : "Play"} title={clock.playing ? "Pause" : "Play the selected scene"}>
          <svg viewBox="0 0 24 24" aria-hidden="true">{clock.playing ? <path d="M8 5v14M16 5v14" /> : <path d="M7 4.5v15l12-7.5z" />}</svg>
        </button>
        <span className="timeline__time" data-testid="timeline-time" aria-label="Playhead">
          {formatClock(playheadMs)} <i>/</i> {formatClock(layout.total)}
        </span>
        <span className="timeline__sep" aria-hidden="true" />
        <button type="button" className="tl-btn" onClick={split} disabled={!markable || !insideWindow} aria-label="Split at playhead" title="Split at playhead: cut the selected scene in two">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18M7 7l5 4M17 7l-5 4" /></svg>
          Split
        </button>
        <button type="button" className="tl-btn" onClick={splitAtSkipped} disabled={!markable || !(selected?.cuts?.length > 0)} aria-label="Cut out: split at the skipped parts" title="Split at the skipped parts: make each part that is kept its own scene, and remove the skipped parts">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4v16M19 4v16M9 8l6 8M15 8l-6 8" /></svg>
          Cut out
        </button>
        <button type="button" className="tl-btn" onClick={markStart} disabled={!markable} aria-label="Start here: the scene begins at the playhead" title="Start scene here: the selected scene begins at the playhead">
          Start here
        </button>
        <button type="button" className="tl-btn" onClick={markEnd} disabled={!markable} aria-label="End here: the scene ends at the playhead" title="End scene here: the selected scene ends at the playhead">
          End here
        </button>
        <button type="button" className="tl-btn" onClick={() => changeSelected(resetTrim, null, "Trim removed. The whole recording plays.")} disabled={disabled || !trimmed} aria-label="Reset trim" title="Reset trim: play the whole recording again">
          Reset
        </button>
        {ready ? (
          <span className="timeline__source" title="Where the playhead is in the whole recording of the selected scene">
            Source <strong data-testid="raw-time">{formatClock(clock.ms)}</strong>
          </span>
        ) : null}
        <span className="timeline__spacer" />
        <label className="timeline__snap">
          <input type="checkbox" checked={snap} onChange={(event) => setSnap(event.target.checked)} /> Snap
        </label>
        <span className="timeline__zoom" role="group" aria-label="Zoom">
          <button type="button" className="tl-btn tl-btn--icon" onClick={() => setScale((value) => Math.max(MIN_SCALE, Math.round(value / 1.5)))} aria-label="Zoom out" disabled={scale <= MIN_SCALE}>
            -
          </button>
          <button type="button" className="tl-btn tl-btn--icon" onClick={() => setScale((value) => Math.min(MAX_SCALE, Math.round(value * 1.5)))} aria-label="Zoom in" disabled={scale >= MAX_SCALE}>
            +
          </button>
          <button type="button" className="tl-btn" onClick={() => box.current && setScale(Math.round(fitScale(layout.total, box.current.clientWidth - 24 - GUTTER)))} title="Fit the whole tour in the window">
            Fit
          </button>
        </span>
      </div>
      <p className="timeline__note" role="status" data-testid="timeline-note">
        {note}
      </p>

      <div className="timeline__scroll" ref={box}>
        <div className="timeline__grid">
        <div className="timeline__gutter" style={{ width: GUTTER }}>
          <div className="timeline__gutter-ruler" />
          <div className="timeline__gutter-row timeline__gutter-row--scenes">
            <span>Scenes</span>
          </div>
          {TRACKS.map((track) => (
            <div key={track.id} className="timeline__gutter-row" data-track={track.id} data-hidden={shownTracks[track.id] ? "false" : "true"} data-empty={track.id === "media" && !hasLayers ? "true" : "false"}>
              <span>{track.label}</span>
              <button type="button" aria-pressed={shownTracks[track.id]} aria-label={`${shownTracks[track.id] ? "Hide" : "Show"} the ${track.label.toLowerCase()} track`} onClick={() => setShownTracks((current) => ({ ...current, [track.id]: !current[track.id] }))}>
                <EyeIcon on={shownTracks[track.id]} />
              </button>
              {track.id === "narration" ? (
                <button type="button" aria-pressed={muted} aria-label={muted ? "Unmute the narration" : "Mute the narration"} onClick={() => setMuted((value) => !value)}>
                  <SpeakerIcon on={!muted} />
                </button>
              ) : null}
            </div>
          ))}
        </div>
        <div className="timeline__canvas" style={{ width: width + 24 }}>
          <div className="timeline__ruler" onClick={onRulerClick} data-testid="timeline-ruler" aria-hidden="true">
            {ticks.map((seconds) => (
              <span key={seconds} className="timeline__tick" style={{ left: px(seconds * 1000) }}>
                {formatClock(seconds * 1000)}
              </span>
            ))}
          </div>
          <ol className="timeline__track" aria-label="Scenes on the timeline">
            {layout.clips.map((clip) => {
              const scene = scenes[clip.index];
              const live = drag && drag.key === clip.key ? drag : null;
              const shown = live && live.kind !== "move" ? playWindow(live.kind === "start" ? trimStart(scene, live.value) : trimEnd(scene, live.value)) : clip.window;
              const left = px(clip.at) + (live && live.kind === "start" ? px(shown.start - clip.window.start) : 0);
              const shownScene = live && live.kind !== "move" ? (live.kind === "start" ? trimStart(scene, live.value) : trimEnd(scene, live.value)) : scene;
              const shownPlayed = playedLength(shownScene);
              const clipWidth = Math.max(px(shownPlayed), 2);
              const moving = live && live.kind === "move" && live.moved;
              const label = labelOf(scene, clip.index);
              const isSelected = clip.key === selectedKey;
              return (
                <li
                  key={clip.key}
                  className="timeline__clip"
                  data-selected={isSelected ? "true" : "false"}
                  data-empty={clip.window.recorded ? "false" : "true"}
                  data-moving={moving ? "true" : "false"}
                  data-testid={`clip-${clip.key}`}
                  style={{ left: left + (moving ? live.dx : 0), width: clipWidth }}
                  tabIndex={0}
                  aria-label={`Scene ${clip.index + 1}: ${label}, ${asSeconds(shownPlayed)}${scene.trim ? ", trimmed" : ""}${scene.cuts?.length ? `, ${scene.cuts.length} ${scene.cuts.length === 1 ? "part" : "parts"} cut` : ""}${clip.window.recorded ? "" : ", no recording"}. Enter selects it. Alt with the arrow keys moves it.`}
                  aria-current={isSelected ? "true" : undefined}
                  onPointerDown={(event) => startClipDrag(event, clip)}
                  onPointerMove={onPointerMove}
                  onPointerUp={(event) => onPointerUp(event, clip)}
                  onPointerCancel={() => setDrag(null)}
                  onKeyDown={(event) => onClipKey(event, clip)}
                >
                  <span className="timeline__clip-title">
                    <span className="timeline__clip-number">{clip.index + 1}</span> {label}
                  </span>
                  <span className="timeline__clip-meta">
                    {clip.window.recorded ? (scene.cuts?.length ? `${asSeconds(shownPlayed)} played, ${asSeconds(cutWithin(scene.cuts, shown.start, shown.end))} cut out` : asSeconds(shown.length)) : "No recording"}
                  </span>
                  {(scene.cuts ?? []).map((cut) =>
                    cut.end_ms > shown.start && cut.start_ms < shown.end ? (
                      <span key={`cut-${cut.start_ms}`} className="timeline__cut" data-testid="timeline-cut" style={{ left: px(playedOffset(shownScene, cut.start_ms)) }} title={`Cut out: ${formatClock(cut.start_ms)} to ${formatClock(cut.end_ms)}`} aria-hidden="true" />
                    ) : null,
                  )}
                  {(scene.highlights ?? []).map((highlight, i) =>
                    highlight.at_ms >= shown.start && highlight.at_ms <= shown.end ? <span key={`${highlight.at_ms}-${i}`} className="timeline__mark" style={{ left: px(playedOffset(shownScene, highlight.at_ms)) }} title={`Highlight at ${formatClock(highlight.at_ms)}`} aria-hidden="true" /> : null,
                  )}
                  {clip.window.recorded
                    ? ["start", "end"].map((edge) => (
                        <span
                          key={edge}
                          className={`timeline__handle timeline__handle--${edge}`}
                          data-handle={edge}
                          data-testid={`handle-${edge}-${clip.key}`}
                          role="slider"
                          tabIndex={0}
                          aria-label={`${edge === "start" ? "Start" : "End"} of ${label}`}
                          aria-orientation="horizontal"
                          aria-valuemin={0}
                          aria-valuemax={clip.window.raw}
                          aria-valuenow={edge === "start" ? shown.start : shown.end}
                          aria-valuetext={formatClock(edge === "start" ? shown.start : shown.end)}
                          onPointerDown={(event) => startHandleDrag(event, clip, edge)}
                          onKeyDown={(event) => onHandleKey(event, clip, edge)}
                        />
                      ))
                    : null}
                </li>
              );
            })}
          </ol>
          {TRACKS.map((track) => (
            <div key={track.id} className={`timeline__lane timeline__lane--${track.id}`} data-track={track.id} data-hidden={shownTracks[track.id] ? "false" : "true"} data-empty={track.id === "media" && !hasLayers ? "true" : "false"} data-testid={`lane-${track.id}`} aria-hidden="true">
              {shownTracks[track.id]
                ? layout.clips.map((clip) => {
                    const scene = scenes[clip.index];
                    const w = clip.window;
                    if (!w.recorded && !(w.timed && track.id === "media")) return null;
                    const lane = { left: px(clip.at), width: Math.max(px(clip.length), 2) };
                    if (track.id === "highlights") {
                      const inside = (scene.highlights ?? []).filter((highlight) => highlight.at_ms >= w.start && highlight.at_ms < w.end);
                      return (
                        <div key={clip.key} className="timeline__lane-clip" style={lane}>
                          {inside.map((highlight, i) => {
                            const next = inside[i + 1]?.at_ms ?? w.end;
                            return (
                              <span key={highlight.at_ms} className="timeline__chip timeline__chip--highlight" data-testid="highlight-chip" style={{ left: px(playedOffset(scene, highlight.at_ms)), width: Math.max(px(playedOffset(scene, next) - playedOffset(scene, highlight.at_ms)) - 2, 8) }} title={`${formatClock(highlight.at_ms)}: ${labelsOf(scene, highlight)}`}>
                                {labelsOf(scene, highlight)}
                              </span>
                            );
                          })}
                        </div>
                      );
                    }
                    if (track.id === "media") {
                      const items = (scene.layers ?? []).filter((layer) => (layer.end_ms === undefined || layer.end_ms > w.start) && (layer.start_ms === undefined || layer.start_ms < w.end));
                      return (
                        <div key={clip.key} className="timeline__lane-clip" style={lane}>
                          {items.map((layer, i) => {
                            const from = Math.max(layer.start_ms ?? w.start, w.start);
                            const to = Math.min(layer.end_ms ?? w.end, w.end);
                            const name = layer.kind === "image" ? layer.alt || "Picture" : layer.kind === "shape" ? (layer.shape === "ellipse" ? "Oval" : "Box") : layer.text;
                            return (
                              <span key={layer.key} className="timeline__chip timeline__chip--media" data-testid="media-chip" data-kind={layer.kind} style={{ left: px(playedOffset(scene, from)), width: Math.max(px(playedOffset(scene, to) - playedOffset(scene, from)) - 1, 6), top: 2 + (i % 2) * 19, bottom: "auto", height: 17, lineHeight: "15px" }} title={`${layer.kind === "image" ? "Picture" : "Text"}: ${name}`}>
                                {name}
                              </span>
                            );
                          })}
                        </div>
                      );
                    }
                    if (track.id === "captions") {
                      const lines = scene.recording ? (extra.segments.get(scene.recording.id) ?? []) : [];
                      const words = lines.flatMap((line) => wordsOfSegment(line)).filter((word) => word.end > w.start && word.start < w.end);
                      return (
                        <div key={clip.key} className="timeline__lane-clip" style={lane}>
                          {words.map((word, i) => {
                            const from = Math.max(word.start, w.start);
                            const to = Math.min(word.end, w.end);
                            const wide = px(playedOffset(scene, to) - playedOffset(scene, from));
                            return (
                              <span key={`${word.start}-${i}`} className="timeline__chip timeline__chip--word" data-testid="word-chip" style={{ left: px(playedOffset(scene, from)), width: Math.max(wide - 1, 2) }} title={word.text}>
                                {wide >= 26 ? word.text : ""}
                              </span>
                            );
                          })}
                        </div>
                      );
                    }
                    // One bar for each few pixels of the whole playing part, then the bars that fall in a cut are dropped, so the wave closes up like the clips.
                    const cutList = scene.cuts ?? [];
                    const allBars = barsFor(extra.peaks.get(scene.recording.id), w.raw, w.start, w.end, Math.max(1, Math.floor(px(w.length) / 3)));
                    const bars = cutList.length === 0 ? allBars : allBars.filter((_, i) => { const at = w.start + ((i + 0.5) / allBars.length) * w.length; return !cutList.some((cut) => at >= cut.start_ms && at < cut.end_ms); });
                    return (
                      <div key={clip.key} className="timeline__lane-clip" style={lane}>
                        <svg className="timeline__wave" data-testid="wave" viewBox={`0 0 ${Math.max(bars.length, 1)} 1`} preserveAspectRatio="none">
                          {bars.length === 0 ? <rect x="0" y="0.48" width="1" height="0.04" /> : bars.map((value, i) => <rect key={i} x={i + 0.15} y={0.5 - Math.max(value, 0.04) / 2} width="0.7" height={Math.max(value, 0.04)} />)}
                        </svg>
                      </div>
                    );
                  })
                : null}
              {track.id === "narration" && live?.active && shownTracks.narration ? <LiveVoice live={live} at={layout.clips.find((clip) => clip.key === selected?.key)?.at ?? 0} px={px} /> : null}
            </div>
          ))}
          <div className="timeline__playhead" style={{ left: px(playheadMs) }} data-testid="playhead" aria-hidden="true" />
        </div>
        </div>
      </div>

      <div className="timeline__monitor" data-state={media.status}>
        {media.status === "loading" ? <p role="status">Loading the recording...</p> : null}
        {media.status === "error" ? <p role="alert">{media.message}</p> : null}
        {media.status === "ready" && selected?.recording ? (
          media.kind === "video" ? (
            <video key={media.url} ref={setElement} src={media.url} muted={muted} playsInline preload="metadata" aria-label="The selected scene's recording" />
          ) : (
            <audio key={media.url} ref={setElement} src={media.url} muted={muted} preload="metadata" aria-label="The selected scene's recording" />
          )
        ) : null}
      </div>
      <p className="visually-hidden">Drag a scene to move it, or drag its edges to trim. Keyboard: Tab to a scene, Alt with an arrow key moves it; Tab to an edge and use the arrow keys (Shift for 1 second). Trimming never changes the recording.</p>
    </div>
  );
}
