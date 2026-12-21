// The width and height of a PNG, JPEG or WebP file, read from its first bytes. No dependencies. Null when the format is none of those or the
// header is damaged. Used to give a designed scene the aspect ratio of its pictures (width divided by height).
export function imageSize(buffer) {
  if (!buffer || buffer.length < 24) return null;
  if (buffer.readUInt32BE(0) === 0x89504e47) {
    const width = buffer.readUInt32BE(16);
    const height = buffer.readUInt32BE(20);
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    let at = 2;
    while (at + 9 < buffer.length) {
      if (buffer[at] !== 0xff) {
        at += 1;
        continue;
      }
      const marker = buffer[at + 1];
      // A start-of-frame marker holds the size (not 0xC4, 0xC8 or 0xCC, which share the range).
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        const height = buffer.readUInt16BE(at + 5);
        const width = buffer.readUInt16BE(at + 7);
        return width > 0 && height > 0 ? { width, height } : null;
      }
      at += 2 + buffer.readUInt16BE(at + 2);
    }
    return null;
  }
  if (buffer.length > 30 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") {
    const kind = buffer.toString("ascii", 12, 16);
    if (kind === "VP8X") return { width: 1 + buffer.readUIntLE(24, 3), height: 1 + buffer.readUIntLE(27, 3) };
    if (kind === "VP8 ") return { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff };
    if (kind === "VP8L") {
      const bits = buffer.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
  }
  return null;
}

/** Width divided by height of a picture, rounded to 4 places, or null when its size cannot be read. */
export function aspectOf(buffer) {
  const size = imageSize(buffer);
  return size ? Math.round((size.width / size.height) * 10000) / 10000 : null;
}
