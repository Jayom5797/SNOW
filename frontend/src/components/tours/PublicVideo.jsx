import { useEffect, useRef } from "react";
/**
 * A published tour as the video file the exporter drew (the camera, the pointer, the captions and the transitions are in it). It tells the
 * page where the viewer is, the same way the interactive player does, so views are counted without identifying anyone. The interactive
 * player (code inspector, transcript, notes at a moment) stays one button away.
 */
export default function PublicVideo({ title, url, voiceLabel = null, onWatch = null, onOpenPlayer }) {
  const element = useRef(null);
  const report = () => {
    const video = element.current;
    if (!onWatch || !video) return;
    const total = Number.isFinite(video.duration) ? Math.round(video.duration * 1000) : 0;
    onWatch({ playing: !video.paused && !video.ended, overall: Math.round(video.currentTime * 1000), total });
  };
  // While it plays, once a second, as the interactive player does.
  useEffect(() => {
    if (!onWatch) return undefined;
    const timer = setInterval(report, 1000);
    return () => clearInterval(timer);
  });
  return (
    <section className="public-video" data-testid="public-video" aria-label="Video">
      <video
        ref={element}
        className="public-video__file"
        src={url}
        controls
        playsInline
        preload="metadata"
        aria-label={`Video: ${title}`}
        onPlay={report}
        onPause={report}
        onEnded={report}
        onSeeked={report}
        onLoadedMetadata={report}
      />
      {voiceLabel ? <p className="public-video__more" data-testid="voice-label">{voiceLabel}</p> : null}
      <p className="public-video__more">
        <button type="button" className="auth-button auth-button--ghost" onClick={onOpenPlayer} data-testid="open-interactive">
          Open the interactive player
        </button>{" "}
        It shows the code behind the diagram, the transcript, and lets you leave a note at a moment.
      </p>
    </section>
  );
}
