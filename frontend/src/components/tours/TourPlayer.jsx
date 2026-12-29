import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { DEFAULT_CARD_MS, layoutScenes, mediaTimeAt, sceneAtTime } from "../../lib/singleVideo.js";
import { markersFor } from "../../lib/feedback.js";
import FeedbackPrompt from "./FeedbackPrompt.jsx";
import useMediaClock from "../../hooks/useMediaClock.js";
import { loadInspectorState, defaultRect, clampRect, nodesWithCode, referencesFor, saveInspectorState } from "../../lib/inspector.js";
import { activeWordIndex, wordsOfSegment } from "../../lib/captions.js";
import { SPEEDS, activeHighlight, activeSegmentIndex, neighbour } from "../../lib/playback.js";
import { formatClock } from "../../lib/recorder.js";
import StageLayers from "../studio/StageLayers.jsx";
// A designed scene (code a model wrote) runs only in a sandboxed iframe, never in this page (lib/sceneSandbox.js).
const SandboxedScene = lazy(() => import("../studio/SandboxedScene.jsx"));
import useLayerImages from "../../hooks/useLayerImages.js";
import { imageAssets } from "../../lib/layers.js";
import { playableRecording } from "../../lib/recordings.js";
import SilentMedia from "../../lib/silentMedia.js";
import { resolveStyle } from "../../../../shared/styles.js";
import AnnotationLayer from "./AnnotationLayer.jsx";
import CodeInspector from "./CodeInspector.jsx";
import DiagramPreview from "./DiagramPreview.jsx";
const CodeSteps = lazy(() => import("./CodeSteps.jsx"));
import PresenterFrame from "./PresenterFrame.jsx";
import { cameraLook, cameraStyle } from "../../lib/motion.js";
import { upcomingMedia } from "../../lib/preload.js";
import { playEnter } from "../../lib/transitions.js";

const SKIP_MS = 5000;
const TYPING = /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/;

// True on a phone-sized screen, where the code inspector becomes a sheet from the bottom.
function useCompact() {
  const query = "(max-width: 860px)";
  const [compact, setCompact] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    const change = () => setCompact(list.matches);
    list.addEventListener("change", change);
    return () => list.removeEventListener("change", change);
  }, []);
  return compact;
}

/**
 * Plays a tour: one scene at a time, with the narration over its diagram, a face if the creator
 * recorded one, captions, the transcript line being spoken, and highlights that point at the
 * part of the diagram being discussed.
 *
 * It only draws what it is given, so the owner's preview and (later) the public page use the
 * same player. Each scene is
 *   { key, title, diagram, layout, highlights, segments,
 *     media: { status: "none" | "loading" | "ready" | "error", url, kind, durationMs, message } }
 * `onSceneShown(index)` lets the page load the recording for that scene.
 * With `chapters` false the tour plays as one video: no scene list, no Previous or Next scene, one progress bar and
 * one clock for the whole tour. `backHref` and `editHref(scene, index)` add a way back to the editor.
 */
/** The tour's name. An h2 inside a page that has its own h1 (the owner's preview, a dialog), an h1 on the public page, where it is the page's main heading. */
function Heading({ level = "h2", ...props }) {
  const Tag = level === "h1" ? "h1" : level === "h3" ? "h3" : "h2";
  return <Tag {...props} />;
}
export default function TourPlayer({ title, headingLevel = "h2", tourKey = "tour", scenes, files = new Map(), publicFilesUrl = null, initialIndex = 0, onSceneShown, resolveImage = playableRecording, renderMode = false, autoPlay = false, playSignal = 0, onFinished = null, transition = null, captionStyle = "plain", style = null, feedback = null, pins = [], chapters = true, backHref = null, editHref = null, onWatch = null }) {
  const single = !chapters && !renderMode;
  // The sections inside the player sit one level under its title, so the page's headings never skip a level.
  const sectionLevel = headingLevel === "h1" ? "h2" : "h3";
  const [index, setIndex] = useState(Math.min(Math.max(initialIndex, 0), Math.max(scenes.length - 1, 0)));
  const [element, setElement] = useState(null);
  const [captions, setCaptions] = useState(true);
  const [autoNext, setAutoNext] = useState(true);
  const [showPointer, setShowPointer] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [note, setNote] = useState(null); // where a viewer is pinning a note: { sceneKey, sceneNumber, sceneTitle, atMs }
  const wantPlay = useRef(autoPlay);
  const finished = useRef(onFinished);
  const lastSignal = useRef(0);
  const upcoming = useMemo(() => upcomingMedia(scenes, index), [scenes, index]);
  finished.current = onFinished;
  const compact = useCompact();
  const opener = useRef(null);
  const remembered = useRef(loadInspectorState(window.localStorage, tourKey));
  const [inspector, setInspector] = useState({ open: false, nodeKey: null, index: 0 });
  const [mode, setMode] = useState(remembered.current.mode);
  const [rect, setRect] = useState(remembered.current.rect);
  const [tall, setTall] = useState(false);
  const transcriptBox = useRef(null);
  const scene = scenes[index];
  // The next scene comes in with the tour's transition. Not on the first scene shown, not for a cut, not while the export tool
  // takes its exact frames, and not for people who asked their system for less motion.
  const stageBox = useRef(null);
  const shownKey = useRef(scene?.key ?? null);
  useEffect(() => {
    const key = scene?.key ?? null;
    if (key === shownKey.current) return;
    shownKey.current = key;
    if (renderMode) return;
    playEnter(stageBox.current, transition, { reduced: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches });
  }, [scene?.key]);
  // A scene with no recording but a length of its own runs on a silent clock, so its layers, its progress and
  // "next scene" work the same as for a narrated one.
  const silentMs = scene && (scene.media?.status ?? "none") === "none" ? scene.durationMs ?? (single ? DEFAULT_CARD_MS : null) : null;
  const silent = useMemo(() => (silentMs ? new SilentMedia(silentMs) : null), [scene?.key, silentMs]);
  useEffect(() => () => silent?.dispose(), [silent]);
  const media = silent ? { status: "ready", kind: "silent", url: `silent:${scene.key}`, durationMs: silentMs } : (scene?.media ?? { status: "none" });
  const mediaElement = silent ?? element;
  // What the sandboxed frame of a designed scene reports (below): "failed" shows the scene's ordinary version instead.
  const [designedStatus, setDesignedStatus] = useState({ state: "loading" });
  useEffect(() => setDesignedStatus({ state: "loading" }), [scene?.key]);
  const pictures = useLayerImages(scene ? imageAssets(scene) : [], resolveImage);
  const clock = useMediaClock(media.status === "ready" ? mediaElement : null, media.durationMs ?? 0, scene?.trim ?? null, scene?.cuts ?? null);

  useEffect(() => {
    onSceneShown?.(index);
  }, [index]);
  // A raised `playSignal` presses Play once, on this same player (the export needs the stage to stay the same element).
  useEffect(() => {
    if (playSignal > lastSignal.current) {
      lastSignal.current = playSignal;
      wantPlay.current = true;
      if (!clock.playing) clock.toggle();
    }
  }, [playSignal]);

  // One video: where the viewer is in the whole tour, and moving to any point of it, in this scene or another.
  const layout = useMemo(() => layoutScenes(scenes), [scenes]);
  const pendingSeek = useRef(null);
  const seekOverall = (ms) => {
    const target = sceneAtTime(layout, ms);
    if (target.index === index) {
      clock.seek(mediaTimeAt(scene, target.heard));
      return;
    }
    wantPlay.current = clock.playing;
    pendingSeek.current = target;
    setIndex(target.index);
  };
  // After a jump into another scene, wait until its recording knows its length, then move to the spot.
  useEffect(() => {
    const wanted = pendingSeek.current;
    if (!wanted || wanted.index !== index || !mediaElement || media.status !== "ready") return;
    if (media.kind !== "silent" && !(Number.isFinite(mediaElement.duration) && mediaElement.readyState >= 1)) return;
    pendingSeek.current = null;
    clock.seek(mediaTimeAt(scene, wanted.heard));
  });

  // Render mode is for the video export tool (backend/scripts/export-tour.mjs). The tool steps through the
  // tour one still frame at a time, so it needs to choose the scene and the moment itself. Nothing here
  // changes what a viewer sees; it only lets a script read the same facts and move the clock.
  const live = useRef({});
  live.current = { index, scenes, media, mediaElement, clock, transition };
  useEffect(() => {
    if (!renderMode) return undefined;
    window.__render = {
      transition: () => live.current.transition,
      scenes: () => live.current.scenes.map((item) => ({ key: item.key, title: item.title, trim: item.trim ?? null, cuts: item.cuts ?? null, silentMs: item.durationMs ?? null, recorded: item.media?.status !== "none" })),
      go: (target) => {
        wantPlay.current = false;
        setIndex(Math.min(Math.max(target, 0), live.current.scenes.length - 1));
      },
      state: () => {
        const { index: i, media: m, mediaElement: el, clock: c } = live.current;
        const ready = (m.status === "none" && !el) || (m.status === "ready" && Boolean(el) && Number.isFinite(el.duration) && (m.kind === "silent" || el.readyState >= 1));
        return { index: i, ready, status: m.status, kind: m.kind ?? "none", durationMs: Number.isFinite(c.durationMs) ? c.durationMs : 0, ms: c.ms, url: m.kind === "audio" || m.kind === "video" ? m.url : null };
      },
      seek: (ms) =>
        new Promise((done) => {
          const el = live.current.mediaElement;
          if (!el || Math.abs(el.currentTime - ms / 1000) < 0.0005) return done();
          const finish = () => {
            el.removeEventListener("seeked", finish);
            done();
          };
          el.addEventListener("seeked", finish);
          el.currentTime = ms / 1000;
          setTimeout(finish, 3000);
        }),
    };
    return () => {
      delete window.__render;
    };
  }, [renderMode]);

  // A new scene starts at its beginning. If the viewer was watching, it keeps playing.
  useEffect(() => {
    if (mediaElement && wantPlay.current && media.status === "ready") {
      mediaElement.playbackRate = speed;
      mediaElement.play().catch(() => {});
    }
  }, [mediaElement, media.status, media.url]);

  useEffect(() => {
    if (mediaElement) mediaElement.playbackRate = speed;
  }, [mediaElement, speed]);

  const go = useCallback(
    (direction, keepPlaying = false) => {
      wantPlay.current = keepPlaying;
      setIndex((current) => neighbour(current, scenes.length, direction));
    },
    [scenes.length],
  );

  useEffect(() => {
    if (!mediaElement) return undefined;
    const onEnded = () => {
      if ((autoNext || single) && index < scenes.length - 1) go(1, true);
      else {
        wantPlay.current = false;
        // The end of the last scene is the end of the video (the export waits for this).
        if (index === scenes.length - 1) finished.current?.();
      }
    };
    const onPlay = () => {
      wantPlay.current = true;
    };
    const onPause = () => {
      if (!mediaElement.ended) wantPlay.current = false;
    };
    mediaElement.addEventListener("ended", onEnded);
    mediaElement.addEventListener("play", onPlay);
    mediaElement.addEventListener("pause", onPause);
    return () => {
      mediaElement.removeEventListener("ended", onEnded);
      mediaElement.removeEventListener("play", onPlay);
      mediaElement.removeEventListener("pause", onPause);
    };
  }, [mediaElement, autoNext, single, index, scenes.length, go]);

  const codeNodes = nodesWithCode(scene?.diagram);
  const inspectorRefs = inspector.open ? referencesFor(scene?.diagram, [inspector.nodeKey]) : [];

  function openInspector(nodeKey) {
    const list = referencesFor(scene?.diagram, [nodeKey]);
    if (list.length === 0) return;
    opener.current = document.activeElement;
    const last = remembered.current.last;
    const found = last && last.nodeKey === nodeKey ? list.findIndex((item) => item.path === last.path && item.start_line === last.start_line) : -1;
    if (mode === "floating" && !rect) setRect(defaultRect({ width: window.innerWidth, height: window.innerHeight }));
    setInspector({ open: true, nodeKey, index: Math.max(found, 0) });
  }
  function closeInspector() {
    setInspector((current) => ({ ...current, open: false }));
    opener.current?.focus?.();
  }
  function changeMode(next) {
    if (next === "floating" && !rect) setRect(defaultRect({ width: window.innerWidth, height: window.innerHeight }));
    setMode(next);
  }

  // Leaving a scene whose node is gone closes the inspector.
  useEffect(() => {
    if (inspector.open && referencesFor(scene?.diagram, [inspector.nodeKey]).length === 0) setInspector((current) => ({ ...current, open: false }));
  }, [index]);

  // Remember the mode, the window and the last code looked at, for the next visit to this tour.
  useEffect(() => {
    const current = inspectorRefs[Math.min(inspector.index, inspectorRefs.length - 1)];
    const last = current ? { path: current.path, start_line: current.start_line, end_line: current.end_line, nodeKey: current.nodeKey } : remembered.current.last;
    remembered.current = { mode, rect, last };
    saveInspectorState(window.localStorage, tourKey, remembered.current);
  }, [mode, rect, inspector.open, inspector.index, inspector.nodeKey]);

  // A smaller browser window must not leave the floating panel off screen.
  useEffect(() => {
    const onResize = () => setRect((current) => (current ? clampRect(current, { width: window.innerWidth, height: window.innerHeight }) : current));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Transcript lines that fall inside the part of the recording that plays.
  const lines = useMemo(() => (scene?.segments ?? []).filter((segment) => !scene.trim || (segment.end_ms ?? segment.start_ms) > scene.trim.start_ms && segment.start_ms < scene.trim.end_ms), [scene]);
  const segmentIndex = activeSegmentIndex(lines, clock.ms);
  const highlight = activeHighlight(scene?.highlights, clock.ms);
  const captionWords = useMemo(() => (segmentIndex >= 0 ? wordsOfSegment(lines[segmentIndex]) : []), [lines, segmentIndex]);
  const wordIndex = activeWordIndex(captionWords, clock.ms);
  const caption = captionWords.length > 0;

  // Keep the spoken line in view inside the transcript box, without moving the page.
  useEffect(() => {
    const box = transcriptBox.current;
    const row = box?.querySelector('[aria-current="true"]');
    if (box && row) box.scrollTop = row.offsetTop - box.clientHeight / 2 + row.clientHeight / 2;
  }, [segmentIndex, index]);

  // Playing again after the end of the whole tour starts it from the beginning.
  function togglePlay() {
    if (single && !clock.playing && layout.total > 0 && overall >= layout.total - 120 && index === scenes.length - 1) {
      wantPlay.current = true;
      if (index === 0) clock.toggle();
      else seekOverall(0);
      return;
    }
    clock.toggle();
  }
  function onKeyDown(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (TYPING.test(event.target.tagName) && event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    if (TYPING.test(event.target.tagName)) return;
    const key = event.key.toLowerCase();
    if (key === " " || key === "k") togglePlay();
    else if (key === "arrowleft") single ? seekOverall(overall - SKIP_MS) : clock.seek(clock.ms - SKIP_MS);
    else if (key === "arrowright") single ? seekOverall(overall + SKIP_MS) : clock.seek(clock.ms + SKIP_MS);
    else if (key === "n" && !single) go(1, clock.playing);
    else if (key === "p" && !single) go(-1, clock.playing);
    else if (key === "c") setCaptions((on) => !on);
    else return;
    event.preventDefault();
  }

  if (!scene) {
    return (
      <div className="acct-empty">
        <p>This tour has no scenes yet.</p>
      </div>
    );
  }

  const face = media.status === "ready" && media.kind === "video" ? <video key={`${scene.key}-${media.url}`} ref={setElement} src={media.url} playsInline preload="auto" aria-label="The presenter's camera" /> : null;
  const from = clock.startMs ?? 0;
  const to = Math.max(clock.endMs || clock.durationMs || media.durationMs || 0, from + 1);
  // The poster frame: paused at the very start of a scene, every line is shown settled, so the scene is not blank before it plays.
  // Anywhere else a paused scene shows exactly what the playhead is on, entrance or exit included, so scrubbing shows the motion.
  const poster = !renderMode && !clock.playing && !wantPlay.current && (clock.ms ?? 0) <= from + 150;
  // A designed scene is shown in the sandbox, except for the export tool's page (render mode takes exact frames and has no way to wait for the frame),
  // and when the sandbox fails: then the scene's ordinary version (its layers and diagram) is shown, as it always is without a designed one.
  const designedHere = Boolean(scene?.composition) && !renderMode && designedStatus.state !== "failed";
  const total = Math.max(to - from - (clock.cutTotal ?? 0), 1);
  const heard = Math.max(clock.ms - from - (clock.skipped ?? 0), 0);
  const hasMedia = media.status === "ready";
  const overall = (layout.offsets[index] ?? 0) + heard;
  // The page may want to know how far the viewer got (the public page counts views without identifying anyone). It is told when playing
  // starts or stops, and once a second while it plays.
  const watching = useRef({ playing: false, overall: 0, total: 0 });
  watching.current = { playing: Boolean(clock.playing), overall, total: layout.total };
  useEffect(() => {
    if (onWatch) onWatch(watching.current);
  }, [onWatch, clock.playing]);
  useEffect(() => {
    if (!onWatch) return undefined;
    const timer = setInterval(() => onWatch(watching.current), 1000);
    return () => clearInterval(timer);
  }, [onWatch]);
  const allMarkers = single ? scenes.flatMap((item, i) => markersFor(pins, item.key, layout.lengths[i]).map((marker) => ({ ...marker, percent: ((layout.offsets[i] + marker.atMs) / Math.max(layout.total, 1)) * 100 }))) : markersFor(pins, scene.key, total);

  const inspectorPanel = inspector.open ? (
    <CodeInspector
      references={inspectorRefs}
      index={inspector.index}
      onIndex={(next) => setInspector((current) => ({ ...current, index: next }))}
      mode={mode}
      rect={rect}
      onMode={changeMode}
      onRect={setRect}
      onClose={closeInspector}
      snapshotId={scene.snapshotId}
      files={files}
      publicFilesUrl={publicFilesUrl}
      compact={compact}
      expanded={tall}
      onExpand={() => setTall((value) => !value)}
    />
  ) : null;

  return (
    <div className={`player${renderMode ? " player--render" : ""}${single ? " player--single" : ""}`} onKeyDown={onKeyDown} tabIndex={-1} data-testid="player">
      <header className="player__head">
        <Heading level={headingLevel} className="player__title">{title}</Heading>
        {single ? (
          <span className="player__head-actions">
            {editHref ? (
              <Link className="auth-button auth-button--ghost" to={editHref(scene, index)} data-testid="player-edit">
                Edit this part
              </Link>
            ) : null}
            {backHref ? (
              <Link className="auth-button auth-button--ghost" to={backHref} data-testid="player-back">
                Back to the editor
              </Link>
            ) : null}
          </span>
        ) : null}
        <p role="status" aria-live="polite" data-testid="scene-announce" className={single ? "visually-hidden" : undefined}>
          Scene {index + 1} of {scenes.length}: {scene.title}
        </p>
      </header>
      <div className="player__body">
        <div className="player__main">
          <div className="player__stage" ref={stageBox} tabIndex={0} aria-label="Player. Press space to play or pause." aria-keyshortcuts="Space K ArrowLeft ArrowRight N P C">
            <PresenterFrame layout={scene.layout} face={face} camera={scene.camera ? cameraStyle(cameraLook(scene.camera, hasMedia ? clock.ms : 0, from, to)) : null}>
              {designedHere ? (
                <Suspense fallback={null}>
                  <SandboxedScene composition={scene.composition} pictureUrls={pictures} durationMs={Math.max(total, 1000)} ms={hasMedia ? heard : 0} poster={poster} index={index + 1} count={scenes.length} style={resolveStyle(style)?.tokens ?? null} onStatus={setDesignedStatus} />
                </Suspense>
              ) : null}
              {designedHere ? null : <StageLayers layers={scene.layers ?? []} where="behind" settled={poster} urls={pictures} ms={hasMedia ? clock.ms : 0} from={from} to={to} />}
              {designedHere ? null : scene.code?.length ? (
                <Suspense fallback={null}>
                  <CodeSteps steps={scene.code} ms={Math.max(0, (hasMedia ? clock.ms : 0) - from)} durationMs={Number.isFinite(to - from) ? to - from : 0} />
                </Suspense>
              ) : (
                <DiagramPreview diagram={scene.diagram} quiet={(scene.layers ?? []).length > 0} highlight={highlight} label={scene.title} onNodeClick={codeNodes.length ? openInspector : null} />
              )}
              {designedHere ? null : <StageLayers layers={scene.layers ?? []} where="front" settled={poster} urls={pictures} ms={hasMedia ? clock.ms : 0} from={from} to={to} />}
              {hasMedia && showPointer ? <AnnotationLayer events={scene.annotations} ms={clock.ms} /> : null}
            </PresenterFrame>
            {captions && caption && hasMedia ? (
              <p className="player__caption" data-testid="caption" data-caption-style={captionStyle} aria-hidden="true">
                {captionWords.map((word, i) => (
                  <span key={`${word.start}-${i}`} className="cap-word" data-active={i === wordIndex ? "true" : "false"} data-spoken={i < wordIndex ? "true" : "false"}>
                    {word.text}{" "}
                  </span>
                ))}
              </p>
            ) : null}
          </div>
          {scene.voice ? <p className="acct-note" data-testid="voice-label">The voice in this scene is made by AI ({scene.voice.name}).</p> : null}
          {hasMedia && media.kind === "audio" ? <audio key={`${scene.key}-${media.url}`} ref={setElement} src={media.url} preload="auto" /> : null}
          {!renderMode && upcoming.length > 0 ? (
            <div hidden aria-hidden="true" data-testid="preload">
              {upcoming.map((item) => (item.kind === "video" ? <video key={item.url} src={item.url} preload="auto" muted playsInline /> : <audio key={item.url} src={item.url} preload="auto" />))}
            </div>
          ) : null}
          {media.status === "loading" ? <p role="status">Loading the narration...</p> : null}
          {media.status === "error" ? (
            <p className="auth-message auth-message--error" role="alert">
              {media.message || "The narration couldn't be loaded."}
            </p>
          ) : null}
          {media.status === "none" ? <p className="acct-note">This scene has no narration. Use Next scene to continue.</p> : null}
          {clock.failed ? (
            <p className="auth-message auth-message--error" role="alert">
              This recording couldn't be played in your browser.
            </p>
          ) : null}
          <div className="player__controls">
            {single ? null : (
              <button type="button" className="auth-button auth-button--ghost" onClick={() => go(-1, clock.playing)} disabled={index === 0}>
                Previous scene
              </button>
            )}
            <button type="button" className="auth-button auth-button--primary" onClick={togglePlay} disabled={!hasMedia} aria-label={clock.playing ? "Pause" : "Play"}>
              {clock.playing ? "Pause" : "Play"}
            </button>
            {single ? null : (
              <button type="button" className="auth-button auth-button--ghost" onClick={() => go(1, clock.playing)} disabled={index === scenes.length - 1}>
                Next scene
              </button>
            )}
            <label className="visually-hidden" htmlFor="player-seek">
              {single ? "Position in the tour" : "Position in this scene"}
            </label>
            <span className="player__seekwrap">
              {single ? (
                <input id="player-seek" type="range" min={0} max={Math.max(layout.total, 1)} value={Math.min(Math.max(overall, 0), Math.max(layout.total, 1))} onChange={(event) => seekOverall(Number(event.target.value))} disabled={!hasMedia} />
              ) : (
                <input id="player-seek" type="range" min={from} max={to} value={Math.min(Math.max(clock.ms, from), to)} onChange={(event) => clock.seek(Number(event.target.value))} disabled={!hasMedia} />
              )}
              {allMarkers.map((marker) => (
                <span key={marker.id} className="player__pin" style={{ left: `${marker.percent}%` }} title={`Note at ${formatClock(marker.atMs)}: ${marker.body}`} data-testid="pin-marker" aria-hidden="true" />
              ))}
            </span>
            <span className="player__time" data-testid="time">
              {single ? `${formatClock(overall)} / ${formatClock(layout.total)}` : `${formatClock(heard)} / ${formatClock(total)}`}
            </span>
          </div>
          <div className="player__options">
            <button type="button" className="auth-button auth-button--ghost" aria-pressed={captions} onClick={() => setCaptions((on) => !on)}>
              Captions {captions ? "on" : "off"}
            </button>
            {scene.annotations?.length ? (
              <button type="button" className="auth-button auth-button--ghost" aria-pressed={showPointer} onClick={() => setShowPointer((on) => !on)}>
                Presenter's pointer {showPointer ? "on" : "off"}
              </button>
            ) : null}
            <div className="auth-field">
              <label htmlFor="player-speed">Speed</label>
              <select id="player-speed" value={speed} onChange={(event) => setSpeed(Number(event.target.value))}>
                {SPEEDS.map((value) => (
                  <option key={value} value={value}>
                    {value}x
                  </option>
                ))}
              </select>
            </div>
            {feedback ? (
              <button
                type="button"
                className="auth-button auth-button--ghost"
                data-testid="note-button"
                onClick={() => {
                  if (clock.playing) clock.toggle();
                  setNote({ sceneKey: scene.key, sceneNumber: index + 1, sceneTitle: scene.title, atMs: Math.round(heard) });
                }}
              >
                Leave a note at {formatClock(heard)}
              </button>
            ) : null}
            {single ? null : (
              <label className="player__check">
                <input type="checkbox" checked={autoNext} onChange={(event) => setAutoNext(event.target.checked)} /> Play the next scene automatically
              </label>
            )}
          </div>
          {feedback && note ? (
            <FeedbackPrompt
              target={note}
              sent={feedback.sent}
              onClose={() => setNote(null)}
              onSend={(body, name) => feedback.send({ sceneKey: note.sceneKey, sceneNumber: note.sceneNumber, atMs: note.atMs, body, name })}
            />
          ) : null}
          {codeNodes.length > 0 ? (
            <section className="player__code" aria-label="Code behind the diagram">
              <Heading level={sectionLevel}>Code behind the diagram</Heading>
              <p className="acct-note">Click a node in the diagram, or choose one here. The narration keeps playing.</p>
              <ul>
                {codeNodes.map((node) => (
                  <li key={node.key}>
                    <button type="button" className="auth-button auth-button--ghost" aria-pressed={inspector.open && inspector.nodeKey === node.key} data-discussed={highlight?.nodes.includes(node.key) ? "true" : "false"} onClick={() => openInspector(node.key)}>
                      {node.label}
                      <span>{node.count === 1 ? "1 reference" : `${node.count} references`}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <p className="acct-note">{single ? "Keyboard: Space plays or pauses, the left and right arrows skip 5 seconds, C turns captions on or off." : "Keyboard: Space plays or pauses, the left and right arrows skip 5 seconds, N and P change scene, C turns captions on or off."}</p>
        </div>
        <aside className="player__side">
          {inspector.open && !compact && mode === "docked" ? inspectorPanel : null}
          {single ? null : (
            <nav aria-label="Scenes">
              <ol className="player__scenes">
                {scenes.map((item, i) => (
                  <li key={item.key}>
                    <button type="button" onClick={() => go(i - index, clock.playing)} aria-current={i === index ? "true" : undefined}>
                      <span className="player__scene-number">{i + 1}</span>
                      {item.title}
                    </button>
                  </li>
                ))}
              </ol>
            </nav>
          )}
          <section aria-label="Transcript">
            <Heading level={sectionLevel}>Transcript</Heading>
            {lines.length ? (
              <ol className="player__transcript" ref={transcriptBox}>
                {lines.map((segment, i) => (
                  <li key={`${segment.start_ms}-${i}`}>
                    <button type="button" onClick={() => clock.seek(segment.start_ms)} aria-current={i === segmentIndex ? "true" : undefined} disabled={!hasMedia}>
                      <span className="player__line-time">{formatClock(Math.max(segment.start_ms - from, 0))}</span>
                      {segment.text}
                    </button>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="acct-note">{media.status === "none" ? "This scene has no narration, so there is no transcript." : "There is no transcript for this scene yet."}</p>
            )}
          </section>
        </aside>
      </div>
      {inspector.open && (compact || mode !== "docked") ? inspectorPanel : null}
    </div>
  );
}
