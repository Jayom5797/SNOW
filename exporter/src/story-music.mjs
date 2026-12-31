// The background music of a story video. It is generated here, from sine waves, so there is nothing to license and nothing to download:
// a slow chord progression for each look. It is mixed quietly under the narration when the video is exported (musicFilter).
import { writeFileSync } from "node:fs";

const RATE = 22050;
// Each look: beats per chord in seconds, the chords as frequencies in hertz, and a gentle pulse.
export const TRACKS = {
  "late-night": { bar: 4, pulse: 2, chords: [[110, 164.81, 261.63], [87.31, 130.81, 220], [130.81, 196, 329.63], [98, 146.83, 246.94]] },
  notebook: { bar: 5, pulse: 0.5, chords: [[130.81, 196, 329.63], [110, 164.81, 261.63], [87.31, 174.61, 261.63], [98, 196, 293.66]] },
  launch: { bar: 2, pulse: 4, chords: [[146.83, 220, 369.99], [196, 293.66, 392], [164.81, 246.94, 415.3], [220, 277.18, 440]] },
};

/** A mono 16 bit WAV of one full turn of the chords (ffmpeg loops it to the video's length). */
export function musicWav(vibe) {
  const track = TRACKS[vibe] ?? TRACKS.notebook;
  const perChord = Math.round(track.bar * RATE);
  const total = perChord * track.chords.length;
  const buffer = Buffer.alloc(44 + total * 2);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + total * 2, 4);
  buffer.write("WAVEfmt ", 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(RATE, 24);
  buffer.writeUInt32LE(RATE * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(total * 2, 40);
  for (let i = 0; i < total; i += 1) {
    const chord = track.chords[Math.floor(i / perChord)];
    const within = (i % perChord) / perChord;
    // Each chord swells in and out, so the changes never click.
    const swell = Math.sin(Math.PI * within) ** 0.6;
    const beat = 0.8 + 0.2 * Math.sin((2 * Math.PI * track.pulse * i) / RATE);
    let value = 0;
    for (const hz of chord) value += Math.sin((2 * Math.PI * hz * i) / RATE) + 0.25 * Math.sin((4 * Math.PI * hz * i) / RATE);
    buffer.writeInt16LE(Math.round((value / (chord.length * 1.25)) * swell * beat * 0.5 * 32767), 44 + i * 2);
  }
  return buffer;
}

export function writeMusic(path, vibe) {
  writeFileSync(path, musicWav(vibe));
  return path;
}