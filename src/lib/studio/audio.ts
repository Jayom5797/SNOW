/** WAV parsing, speech alignment and waveform peaks. Pure functions, no Node APIs. */
import type { TimedWord } from './settings';

export interface Pcm {
  samples: Float32Array;
  rate: number;
}

export function parseWav(data: Uint8Array): Pcm {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const tag = (at: number) => String.fromCharCode(...data.subarray(at, at + 4));
  if (data.length < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('Not a WAV file.');
  let rate = 24000;
  let channels = 1;
  for (let at = 12; at + 8 <= data.length; ) {
    const size = view.getUint32(at + 4, true);
    if (tag(at) === 'fmt ') {
      channels = view.getUint16(at + 10, true);
      rate = view.getUint32(at + 12, true);
      if (view.getUint16(at + 22, true) !== 16) throw new Error('Only 16-bit WAV is supported.');
    } else if (tag(at) === 'data') {
      const count = Math.floor(Math.min(size, data.length - at - 8) / 2 / channels);
      const samples = new Float32Array(count);
      for (let i = 0; i < count; i++) samples[i] = view.getInt16(at + 8 + i * 2 * channels, true) / 32768;
      return { samples, rate };
    }
    at += 8 + size + (size % 2);
  }
  throw new Error('WAV has no data chunk.');
}

export function encodeWav({ samples, rate }: Pcm): Uint8Array {
  const out = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(out.buffer);
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), true);
  }
  return out;
}

export function peaks(pcm: Pcm, count = 240): number[] {
  const step = Math.max(1, Math.floor(pcm.samples.length / count));
  const result: number[] = [];
  for (let i = 0; i < count; i++) {
    let max = 0;
    for (let j = i * step; j < Math.min(pcm.samples.length, (i + 1) * step); j++) max = Math.max(max, Math.abs(pcm.samples[j]));
    result.push(max);
  }
  const top = Math.max(...result, 0.01);
  return result.map((v) => Math.round((v / top) * 1000) / 1000);
}

const FRAME = 0.02;

/** One flag per 20 ms: is somebody speaking? */
function voiced(pcm: Pcm): boolean[] {
  const size = Math.round(pcm.rate * FRAME);
  const rms: number[] = [];
  for (let at = 0; at < pcm.samples.length; at += size) {
    let sum = 0;
    const end = Math.min(pcm.samples.length, at + size);
    for (let i = at; i < end; i++) sum += pcm.samples[i] ** 2;
    rms.push(Math.sqrt(sum / Math.max(1, end - at)));
  }
  const loud = [...rms].sort((a, b) => a - b)[Math.floor(rms.length * 0.95)] || 0;
  return rms.map((v) => v > Math.max(0.006, loud * 0.1));
}

const weight = (word: string) => word.replace(/[^\p{L}\p{N}]/gu, '').length + 2;

/** Spreads words over the voiced frames between `from` and `to`, skipping silence. */
function timeWords(words: string[], flags: boolean[], from: number, to: number): TimedWord[] {
  const spoken: number[] = [];
  for (let i = from; i < to; i++) if (flags[i]) spoken.push(i);
  if (!spoken.length || !words.length) return [];
  const total = words.reduce((sum, w) => sum + weight(w), 0);
  let used = 0;
  return words.map((w) => {
    const first = spoken[Math.min(spoken.length - 1, Math.floor((used / total) * spoken.length))];
    used += weight(w);
    const last = spoken[Math.max(0, Math.min(spoken.length - 1, Math.ceil((used / total) * spoken.length) - 1))];
    return { w, s: (first - from) * FRAME, e: (last - from + 1) * FRAME };
  });
}

/**
 * Cuts one continuous narration into per-scene parts at the best pauses, places each part
 * inside its scene, and returns the new track (exactly the video length) with word timings.
 */
export function alignNarration(
  pcm: Pcm,
  scenes: Array<{ id: string; narration: string; durationSec: number }>
): { pcm: Pcm; words: Record<string, TimedWord[]> } {
  const flags = voiced(pcm);
  const texts = scenes.map((s) => s.narration.trim().split(/\s+/).filter(Boolean));
  const weights = texts.map((t) => t.reduce((sum, w) => sum + weight(w), 0));
  const allWeight = weights.reduce((a, b) => a + b, 0) || 1;
  const spoken: number[] = [];
  flags.forEach((v, i) => v && spoken.push(i));

  const pauses: Array<{ mid: number; length: number }> = [];
  for (let i = 1; i < spoken.length; i++) {
    const length = spoken[i] - spoken[i - 1] - 1;
    if (length >= 6) pauses.push({ mid: spoken[i - 1] + 1 + Math.floor(length / 2), length });
  }

  const bounds = [0];
  let cumulative = 0;
  for (let i = 0; i < scenes.length - 1; i++) {
    cumulative += weights[i];
    const expected = spoken[Math.floor((cumulative / allWeight) * (spoken.length - 1))] ?? 0;
    const prev = bounds[bounds.length - 1];
    const best = pauses
      .filter((p) => p.mid > prev && Math.abs(p.mid - expected) * FRAME < 3)
      .sort((a, b) => b.length - Math.abs(b.mid - expected) * 0.25 - (a.length - Math.abs(a.mid - expected) * 0.25))[0];
    bounds.push(Math.max(prev, best?.mid ?? expected));
  }
  bounds.push(flags.length);

  const videoSamples = Math.round(scenes.reduce((sum, s) => sum + s.durationSec, 0) * pcm.rate);
  const track = new Float32Array(videoSamples);
  const words: Record<string, TimedWord[]> = {};
  let sceneStart = 0;
  let busyUntil = 0;
  scenes.forEach((scene, i) => {
    let from = bounds[i];
    let to = bounds[i + 1];
    while (from < to && !flags[from]) from++;
    while (to > from && !flags[to - 1]) to--;
    const at = Math.max(sceneStart + 0.45, busyUntil + 0.12);
    const first = Math.max(0, Math.round((from * FRAME - 0.03) * pcm.rate));
    const part = pcm.samples.subarray(first, Math.min(pcm.samples.length, Math.round((to * FRAME + 0.05) * pcm.rate)));
    const offset = Math.round(at * pcm.rate);
    if (offset < videoSamples) track.set(part.subarray(0, videoSamples - offset), offset);
    busyUntil = at + part.length / pcm.rate;
    words[scene.id] = timeWords(texts[i], flags, from, to).map((w) => ({
      w: w.w,
      s: Math.round((w.s + at - sceneStart) * 100) / 100,
      e: Math.round((w.e + at - sceneStart) * 100) / 100,
    }));
    sceneStart += scene.durationSec;
  });
  return { pcm: { samples: track, rate: pcm.rate }, words };
}
