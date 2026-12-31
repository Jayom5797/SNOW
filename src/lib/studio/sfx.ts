/** Locally synthesized sound effects, mixed under the narration. No external samples. */
import type { Storyboard } from '../schemas';
import { arenaShots, arenaVariant } from './arena-timing';
import type { Pcm } from './audio';
import { resolveSfx, resolveStylePack } from './settings';

const RATE = 44100;

export function mixSoundtrack(storyboard: Storyboard, voice: Pcm | null): Pcm {
  const sfx = resolveSfx(storyboard);
  const duration = storyboard.scenes.reduce((sum, s) => sum + Math.max(4, s.durationSec), 0);
  const out = new Float32Array(Math.round(duration * RATE));
  let seed = 1;
  const noise = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed / 2147483647) * 2 - 1;
  };
  const add = (at: number, length: number, wave: (t: number) => number) => {
    const first = Math.max(0, Math.round(at * RATE));
    const last = Math.min(out.length, first + Math.round(length * RATE));
    for (let i = first; i < last; i++) out[i] += wave((i - first) / RATE);
  };

  const arena = resolveStylePack(storyboard) === 'arena-fps';
  const gunshot = (at: number) => {
    let low = 0;
    add(at, 0.16, (t) => {
      low += (noise() - low) * 0.45;
      return (low * 0.55 + Math.sin(2 * Math.PI * (160 - t * 600) * t) * 0.4) * Math.exp(-t * 32) * 0.5;
    });
  };
  const impact = (at: number) =>
    add(at, 1.1, (t) => Math.sin(2 * Math.PI * (70 * t - 18 * t * t)) * Math.exp(-t * 3.2) * 0.55 + noise() * Math.exp(-t * 18) * 0.2);
  const whoosh = (at: number) => {
    let low = 0;
    add(at - 0.3, 0.55, (t) => {
      const sweep = Math.sin((Math.PI * t) / 0.55);
      low += (noise() - low) * (0.03 + sweep * 0.2);
      return low * sweep * sweep * 0.5;
    });
  };

  let start = 0;
  storyboard.scenes.forEach((scene, i) => {
    const length = Math.max(4, scene.durationSec);
    if (i && sfx.whoosh) whoosh(start);
    if (arena) {
      impact(start + (i ? 0 : 0.9));
      for (const shot of arenaShots(arenaVariant(i, storyboard.scenes.length), length)) gunshot(start + shot);
    }
    if (sfx.chime && scene.layout === 'diagram-flow' && !arena) {
      (scene.diagramNodes || []).forEach((_, n) =>
        add(start + 0.4 + n * 0.45, 0.6, (t) => (Math.sin(2 * Math.PI * (660 + n * 110) * t) + 0.4 * Math.sin(2 * Math.PI * (990 + n * 165) * t)) * Math.exp(-t * 7) * 0.09)
      );
    }
    start += length;
  });

  if (sfx.bed === 'arena') {
    // Driving 128 BPM pulse with a bass drone that builds toward the end.
    const beat = 60 / 128;
    for (let at = 0.9, n = 0; at < duration - 0.4; at += beat, n++) {
      const build = 0.6 + (at / duration) * 0.6;
      add(at, 0.22, (t) => Math.sin(2 * Math.PI * (95 * t - 130 * t * t)) * Math.exp(-t * 16) * 0.3 * build);
      let low = 0;
      add(at + beat / 2, 0.05, (t) => {
        const n1 = noise();
        low += (n1 - low) * 0.3;
        return (n1 - low) * Math.exp(-t * 90) * 0.09 * build;
      });
      const note = [55, 55, 65.4, 49][Math.floor(n / 8) % 4];
      add(at, beat, (t) => Math.tanh(Math.sin(2 * Math.PI * note * t) * 2.5) * (1 - t / beat) * 0.09 * build);
    }
  } else if (sfx.bed !== 'none') {
    let low = 0;
    add(0, duration, (t) => {
      if (sfx.bed === 'surf') {
        low += (noise() - low) * 0.02;
        return low * (0.55 + 0.45 * Math.sin(t * 0.8)) * 0.5;
      }
      return (Math.sin(2 * Math.PI * 110 * t) + Math.sin(2 * Math.PI * 164.8 * t) * 0.6 + Math.sin(2 * Math.PI * 220.5 * t) * 0.35) * 0.025;
    });
  }

  if (voice) {
    const ratio = voice.rate / RATE;
    let envelope = 0;
    for (let i = 0; i < out.length; i++) {
      const at = i * ratio;
      const low = Math.floor(at);
      const sample = low + 1 < voice.samples.length ? voice.samples[low] + (voice.samples[low + 1] - voice.samples[low]) * (at - low) : 0;
      envelope = Math.max(Math.abs(sample), envelope * 0.9997);
      // Duck effects while the narrator speaks.
      out[i] = out[i] * (1 - Math.min(0.65, envelope * 3)) + sample * 1.15;
    }
  }

  for (let i = 0; i < out.length; i++) {
    const tail = Math.min(1, (out.length - i) / (RATE * 0.6));
    out[i] = Math.tanh(out[i]) * tail;
  }
  return { samples: out, rate: RATE };
}
