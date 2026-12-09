import { useCallback, useEffect, useRef, useState } from "react";
import useMediaClock from "../../hooks/useMediaClock.js";
import { SPEEDS, activeHighlight, activeSegmentIndex, neighbour } from "../../lib/playback.js";
import { formatClock } from "../../lib/recorder.js";
import DiagramPreview from "./DiagramPreview.jsx";
import PresenterFrame from "./PresenterFrame.jsx";

const SKIP_MS = 5000;
const TYPING = /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/;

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
 */
export default function TourPlayer({ title, scenes, initialIndex = 0, onSceneShown }) {
  const [index, setIndex] = useState(Math.min(Math.max(initialIndex, 0), Math.max(scenes.length - 1, 0)));
  const [element, setElement] = useState(null);
  const [captions, setCaptions] = useState(true);
  const [autoNext, setAutoNext] = useState(true);
  const [speed, setSpeed] = useState(1);
  const wantPlay = useRef(false);
  const transcriptBox = useRef(null);
  const scene = scenes[index];
  const media = scene?.media ?? { status: "none" };
  const clock = useMediaClock(media.status === "ready" ? element : null, media.durationMs ?? 0);

  useEffect(() => {
    onSceneShown?.(index);
  }, [index]);

  // A new scene starts at its beginning. If the viewer was watching, it keeps playing.
  useEffect(() => {
    if (element && wantPlay.current && media.status === "ready") {
      element.playbackRate = speed;
      element.play().catch(() => {});
    }
  }, [element, media.status, media.url]);

  useEffect(() => {
    if (element) element.playbackRate = speed;
  }, [element, speed]);

  const go = useCallback(
    (direction, keepPlaying = false) => {
      wantPlay.current = keepPlaying;
      setIndex((current) => neighbour(current, scenes.length, direction));
    },
    [scenes.length],
  );

  useEffect(() => {
    if (!element) return undefined;
    const onEnded = () => {
      if (autoNext && index < scenes.length - 1) go(1, true);
      else wantPlay.current = false;
    };
    const onPlay = () => {
      wantPlay.current = true;
    };
    const onPause = () => {
      if (!element.ended) wantPlay.current = false;
    };
    element.addEventListener("ended", onEnded);
    element.addEventListener("play", onPlay);
    element.addEventListener("pause", onPause);
    return () => {
      element.removeEventListener("ended", onEnded);
      element.removeEventListener("play", onPlay);
      element.removeEventListener("pause", onPause);
    };
  }, [element, autoNext, index, scenes.length, go]);

  const segmentIndex = activeSegmentIndex(scene?.segments, clock.ms);
  const highlight = activeHighlight(scene?.highlights, clock.ms);
  const caption = segmentIndex >= 0 ? scene.segments[segmentIndex].text : "";

  // Keep the spoken line in view inside the transcript box, without moving the page.
  useEffect(() => {
    const box = transcriptBox.current;
    const row = box?.querySelector('[aria-current="true"]');
    if (box && row) box.scrollTop = row.offsetTop - box.clientHeight / 2 + row.clientHeight / 2;
  }, [segmentIndex, index]);

  function onKeyDown(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (TYPING.test(event.target.tagName) && event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    if (TYPING.test(event.target.tagName)) return;
    const key = event.key.toLowerCase();
    if (key === " " || key === "k") clock.toggle();
    else if (key === "arrowleft") clock.seek(clock.ms - SKIP_MS);
    else if (key === "arrowright") clock.seek(clock.ms + SKIP_MS);
    else if (key === "n") go(1, clock.playing);
    else if (key === "p") go(-1, clock.playing);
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

  const face = media.status === "ready" && media.kind === "video" ? <video key={media.url} ref={setElement} src={media.url} playsInline preload="auto" aria-label="The presenter's camera" /> : null;
  const total = Math.max(clock.durationMs || media.durationMs || 0, 1);
  const hasMedia = media.status === "ready";

  return (
    <div className="player" onKeyDown={onKeyDown} tabIndex={-1} data-testid="player">
      <header className="player__head">
        <h2>{title}</h2>
        <p role="status" aria-live="polite" data-testid="scene-announce">
          Scene {index + 1} of {scenes.length}: {scene.title}
        </p>
      </header>
      <div className="player__body">
        <div className="player__main">
          <div className="player__stage" tabIndex={0} aria-label="Player. Press space to play or pause." aria-keyshortcuts="Space K ArrowLeft ArrowRight N P C">
            <PresenterFrame layout={scene.layout} face={face}>
              <DiagramPreview diagram={scene.diagram} highlight={highlight} label={scene.title} />
            </PresenterFrame>
            {captions && caption && hasMedia ? (
              <p className="player__caption" data-testid="caption" aria-hidden="true">
                {caption}
              </p>
            ) : null}
          </div>
          {hasMedia && media.kind === "audio" ? <audio key={media.url} ref={setElement} src={media.url} preload="auto" /> : null}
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
            <button type="button" className="auth-button auth-button--ghost" onClick={() => go(-1, clock.playing)} disabled={index === 0}>
              Previous scene
            </button>
            <button type="button" className="auth-button auth-button--primary" onClick={clock.toggle} disabled={!hasMedia} aria-label={clock.playing ? "Pause" : "Play"}>
              {clock.playing ? "Pause" : "Play"}
            </button>
            <button type="button" className="auth-button auth-button--ghost" onClick={() => go(1, clock.playing)} disabled={index === scenes.length - 1}>
              Next scene
            </button>
            <label className="visually-hidden" htmlFor="player-seek">
              Position in this scene
            </label>
            <input id="player-seek" type="range" min="0" max={total} value={Math.min(clock.ms, total)} onChange={(event) => clock.seek(Number(event.target.value))} disabled={!hasMedia} />
            <span className="player__time" data-testid="time">
              {formatClock(clock.ms)} / {formatClock(total)}
            </span>
          </div>
          <div className="player__options">
            <button type="button" className="auth-button auth-button--ghost" aria-pressed={captions} onClick={() => setCaptions((on) => !on)}>
              Captions {captions ? "on" : "off"}
            </button>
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
            <label className="player__check">
              <input type="checkbox" checked={autoNext} onChange={(event) => setAutoNext(event.target.checked)} /> Play the next scene automatically
            </label>
          </div>
          <p className="acct-note">Keyboard: Space plays or pauses, the left and right arrows skip 5 seconds, N and P change scene, C turns captions on or off.</p>
        </div>
        <aside className="player__side">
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
          <section aria-label="Transcript">
            <h3>Transcript</h3>
            {scene.segments?.length ? (
              <ol className="player__transcript" ref={transcriptBox}>
                {scene.segments.map((segment, i) => (
                  <li key={`${segment.start_ms}-${i}`}>
                    <button type="button" onClick={() => clock.seek(segment.start_ms)} aria-current={i === segmentIndex ? "true" : undefined} disabled={!hasMedia}>
                      <span className="player__line-time">{formatClock(segment.start_ms)}</span>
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
    </div>
  );
}
