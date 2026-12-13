// Reads the length of an MP3 from its frame headers, so a made voice has an exact duration without a media library.
// Polly's MP3 is MPEG audio layer III. Each frame holds 1152 samples (MPEG 1) or 576 (MPEG 2 and 2.5).
const BITRATES = {
  1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};
const RATES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
/** The length in milliseconds, or null if there are no readable frames. */
export function mp3DurationMs(buffer) {
  let at = 0;
  if (buffer.length > 10 && buffer.toString("latin1", 0, 3) === "ID3") at = 10 + ((buffer[6] & 0x7f) << 21 | (buffer[7] & 0x7f) << 14 | (buffer[8] & 0x7f) << 7 | (buffer[9] & 0x7f));
  let samples = 0;
  let rate = 0;
  let frames = 0;
  while (at + 4 <= buffer.length) {
    if (buffer[at] !== 0xff || (buffer[at + 1] & 0xe0) !== 0xe0) {
      at += 1;
      continue;
    }
    const version = (buffer[at + 1] >> 3) & 3; // 3 = MPEG 1, 2 = MPEG 2, 0 = MPEG 2.5
    const layer = (buffer[at + 1] >> 1) & 3; // 1 = layer III
    const bitrateIndex = (buffer[at + 2] >> 4) & 15;
    const rateIndex = (buffer[at + 2] >> 2) & 3;
    const padding = (buffer[at + 2] >> 1) & 1;
    if (version === 1 || layer !== 1 || bitrateIndex === 0 || bitrateIndex === 15 || rateIndex === 3) {
      at += 1;
      continue;
    }
    const bitrate = BITRATES[version === 3 ? 1 : 2][bitrateIndex] * 1000;
    const sampleRate = RATES[version][rateIndex];
    const perFrame = version === 3 ? 1152 : 576;
    const size = Math.floor(((version === 3 ? 144 : 72) * bitrate) / sampleRate) + padding;
    if (size < 4) {
      at += 1;
      continue;
    }
    samples += perFrame;
    rate = sampleRate;
    frames += 1;
    at += size;
  }
  return frames > 0 ? Math.round((samples / rate) * 1000) : null;
}
/** A silent MP3 of about `ms` milliseconds (MPEG 2, layer III, 24 kHz, 32 kbps). Used only by the local stand-in. */
export function silentMp3(ms) {
  // 4 byte header: sync, MPEG 2 layer III no CRC, 32 kbps at 24 kHz (index 1), no padding, mono. Frame = 72 * 32000 / 24000 = 96 bytes.
  const frame = Buffer.alloc(96);
  frame.set([0xff, 0xf3, 0x44, 0xc4], 0);
  const count = Math.max(1, Math.ceil(ms / 24));
  return Buffer.concat(Array.from({ length: count }, () => frame));
}
