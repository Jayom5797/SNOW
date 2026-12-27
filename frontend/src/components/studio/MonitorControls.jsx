/** Play this scene and Play all, under the stage. `recorded` is whether the scene has a recording to play. */
export default function MonitorControls({ recorded, playing, onTogglePlay = null, onPlayAll = null }) {
  return (
    <div className="monitor__controls" role="group" aria-label="Play">
      <button type="button" className="monitor__btn" onClick={onTogglePlay ?? undefined} disabled={!onTogglePlay || !recorded} aria-pressed={Boolean(playing)} title={recorded ? (playing ? "Pause this scene" : "Play this scene") : "This scene has no recording to play. Play all plays every scene."} data-testid="monitor-play">
        <svg viewBox="0 0 24 24" aria-hidden="true">{playing ? <path d="M8 5v14M16 5v14" /> : <path d="M7 4.5v15l12-7.5z" />}</svg>
        {playing ? "Pause" : "Play"}
      </button>
      <button type="button" className="monitor__btn" onClick={onPlayAll ?? undefined} disabled={!onPlayAll} title="Play the whole video from the first scene" data-testid="monitor-play-all">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4.5v15l9-7.5zM13 4.5v15l9-7.5z" /></svg>
        Play all
      </button>
    </div>
  );
}
