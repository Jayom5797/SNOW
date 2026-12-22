// The pictures of a designed scene, for the export (task 50). The scene runs in a sandboxed iframe that has no network, so it cannot fetch a
// picture itself; this downloads each one here, in Node (no CORS), checks that it really is a small image by its first bytes, and returns it as
// a data address. Only the pictures the scenes name are fetched, and only from the signed addresses the exporter made for the owner's own files.
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_PICTURES = 40;

/** The image type of some bytes by their first bytes, or null. SVG and anything else is refused. */
export function imageType(bytes) {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  if (bytes.length >= 6 && /^GIF8[79]a$/.test(bytes.toString("ascii", 0, 6))) return "image/gif";
  return null;
}

/** The asset ids that designed scenes use, in a TourInput's scenes. */
export function designedAssets(scenes) {
  const ids = new Set();
  for (const scene of scenes) for (const picture of Object.values(scene.composition?.pictures ?? {})) if (typeof picture?.asset === "string") ids.add(picture.asset);
  return [...ids].slice(0, MAX_PICTURES);
}

/**
 * @param {string[]} assets  asset ids
 * @param {Record<string,string>} urls  asset id -> signed address
 * @returns {Promise<Record<string,string>>} asset id -> data address (a picture that cannot be fetched or is not an image is left out)
 */
export async function inlineDesignedPictures(assets, urls, { fetchImpl = fetch, log = () => {} } = {}) {
  const out = {};
  for (const id of assets) {
    const url = urls[id];
    if (!url) continue;
    try {
      const response = await fetchImpl(url);
      if (!response.ok) {
        log(`designed picture ${id}: answered ${response.status}`);
        continue;
      }
      const bytes = Buffer.from(await response.arrayBuffer());
      const type = imageType(bytes);
      if (!type || bytes.length > MAX_BYTES) {
        log(`designed picture ${id}: not a small image (${bytes.length} bytes)`);
        continue;
      }
      out[id] = `data:${type};base64,${bytes.toString("base64")}`;
    } catch (error) {
      log(`designed picture ${id}: ${String(error?.message ?? error).slice(0, 120)}`);
    }
  }
  return out;
}
