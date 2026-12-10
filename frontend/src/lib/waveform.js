// Turns decoded audio into a picture of loudness, for the narration track of the timeline.

/** One loudness value (0 to 1) for each of `buckets` equal parts of the samples. */
export function computePeaks(samples, buckets = 600) {
  const count = Math.max(1, Math.min(buckets, samples.length));
  const size = samples.length / count;
  const peaks = new Array(count).fill(0);
  let loudest = 0;
  for (let i = 0; i < count; i += 1) {
    const from = Math.floor(i * size);
    const to = Math.min(samples.length, Math.floor((i + 1) * size) || from + 1);
    let max = 0;
    for (let j = from; j < to; j += 1) {
      const value = Math.abs(samples[j]);
      if (value > max) max = value;
    }
    peaks[i] = max;
    if (max > loudest) loudest = max;
  }
  // Scaled so the loudest part fills the lane. Silence stays flat.
  return loudest > 0 ? peaks.map((value) => value / loudest) : peaks;
}

/**
 * `count` bars for the part of a recording from startMs to endMs. `peaks` covers the whole
 * recording of `totalMs`. Each bar is the loudest value in its slice.
 */
export function barsFor(peaks, totalMs, startMs, endMs, count) {
  if (!peaks || peaks.length === 0 || totalMs <= 0 || count <= 0 || endMs <= startMs) return [];
  const bars = [];
  for (let i = 0; i < count; i += 1) {
    const a = ((startMs + ((endMs - startMs) * i) / count) / totalMs) * peaks.length;
    const b = ((startMs + ((endMs - startMs) * (i + 1)) / count) / totalMs) * peaks.length;
    const from = Math.max(0, Math.min(peaks.length - 1, Math.floor(a)));
    const to = Math.max(from + 1, Math.min(peaks.length, Math.ceil(b)));
    let max = 0;
    for (let j = from; j < to; j += 1) if (peaks[j] > max) max = peaks[j];
    bars.push(max);
  }
  return bars;
}
