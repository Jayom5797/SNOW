// Images kept from a repository. Only four raster formats are accepted, and a file is an
// image only if BOTH its extension and its first bytes say so. A file named logo.png that
// is really text or an executable is skipped, and an image saved under another extension is
// skipped too, so nothing is trusted on its name alone.
//
// SVG is deliberately not here: it is text that can carry scripts, so it stays a text file
// and is never drawn as a picture.
const MIME_BY_EXTENSION = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
};

/** The image type a path's extension claims, or null. */
export function imageMimeForPath(path) {
  const dot = path.lastIndexOf(".");
  if (dot < 0) return null;
  return MIME_BY_EXTENSION[path.slice(dot + 1).toLowerCase()] ?? null;
}

/** The image type the bytes really are, or null. */
export function detectImageMime(buffer) {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer.length >= 6 && (buffer.toString("latin1", 0, 6) === "GIF87a" || buffer.toString("latin1", 0, 6) === "GIF89a")) return "image/gif";
  if (buffer.length >= 12 && buffer.toString("latin1", 0, 4) === "RIFF" && buffer.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return null;
}
