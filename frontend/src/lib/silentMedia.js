// A stand-in for an <audio> element that plays nothing. A scene with no recording but a length of
// its own (a title card, an end card) runs on this, so the same clock code drives the layers'
// times, the progress bar and "next scene" as for a narrated scene. It has the small part of the
// media element that useMediaClock and the player use: currentTime, duration, paused, ended,
// playbackRate, play, pause, and the events play, pause, ended, timeupdate, seeked.
const STEP_MS = 33;

export default class SilentMedia extends EventTarget {
  constructor(durationMs, { now = () => performance.now(), setTimer = (fn, ms) => setInterval(fn, ms), clearTimer = (id) => clearInterval(id) } = {}) {
    super();
    this.duration = durationMs / 1000;
    this.paused = true;
    this.ended = false;
    this.playbackRate = 1;
    this._time = 0;
    this._now = now;
    this._setTimer = setTimer;
    this._clearTimer = clearTimer;
    this._timer = null;
    this._last = 0;
  }

  get currentTime() {
    return this._time;
  }

  set currentTime(seconds) {
    const next = Math.min(Math.max(Number(seconds) || 0, 0), this.duration);
    this._time = next;
    if (next < this.duration) this.ended = false;
    this.dispatchEvent(new Event("seeked"));
    this.dispatchEvent(new Event("timeupdate"));
  }

  play() {
    if (this.ended || this._time >= this.duration) {
      this._time = 0;
      this.ended = false;
    }
    if (this.paused) {
      this.paused = false;
      this._last = this._now();
      this._timer = this._setTimer(() => this._tick(), STEP_MS);
      this.dispatchEvent(new Event("play"));
    }
    return Promise.resolve();
  }

  pause() {
    if (this.paused) return;
    this._stop();
    this.dispatchEvent(new Event("pause"));
  }

  /** Stops the timer without telling anyone. For when the scene goes away. */
  dispose() {
    this._stop();
  }

  _stop() {
    this.paused = true;
    if (this._timer !== null) this._clearTimer(this._timer);
    this._timer = null;
  }

  _tick() {
    const now = this._now();
    this._time = Math.min(this._time + ((now - this._last) / 1000) * this.playbackRate, this.duration);
    this._last = now;
    if (this._time >= this.duration) {
      this._stop();
      this.ended = true;
      this.dispatchEvent(new Event("timeupdate"));
      this.dispatchEvent(new Event("pause"));
      this.dispatchEvent(new Event("ended"));
    } else this.dispatchEvent(new Event("timeupdate"));
  }
}
