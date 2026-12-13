// Getting the next scenes' narration ready while the current scene plays, so the scenes run into each other as one video and no
// scene waits to be fetched when its turn comes.

/**
 * The narration of the next `count` scenes after `index` that has a ready address, once each. A scene that shares its address with the
 * one playing (a split scene) or with an earlier one is left out, and so is anything that is not sound or picture.
 */
export function upcomingMedia(scenes, index, count = 2) {
  const seen = new Set([scenes[index]?.media?.url]);
  const list = [];
  for (let i = index + 1; i < scenes.length && list.length < count; i += 1) {
    const media = scenes[i]?.media;
    if (media?.status !== "ready" || !media.url || (media.kind !== "audio" && media.kind !== "video") || seen.has(media.url)) continue;
    seen.add(media.url);
    list.push({ key: scenes[i].key, url: media.url, kind: media.kind });
  }
  return list;
}