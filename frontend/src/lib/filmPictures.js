// The repository pictures a director chose for a film: each is copied into the new tour as the creator's own picture (the server checks the first
// bytes and the size), and the scene's plan remembers which copy it is. A picture that can't be copied is left out and the scene is drawn without it.
export const MAX_FILM_PICTURES = 3;

/**
 * @param {object} content the tour draft content from contentOf(plan)
 * @param {{tourId: string, snapshotId: string, apiFetch: Function}} options
 * @returns {Promise<{content: object, left: string[]}>} the content with `plan.picture.asset` set, and the names of pictures that were left out
 */
export async function attachPictures(content, { tourId, snapshotId, apiFetch }) {
  const left = [];
  const scenes = [];
  let copied = 0;
  for (const scene of content.scenes) {
    const path = scene.plan?.picture?.path;
    if (!path) {
      scenes.push(scene);
      continue;
    }
    const answer = copied < MAX_FILM_PICTURES && snapshotId ? await apiFetch("/api/recordings/from-snapshot", { method: "POST", body: { tourId, sceneKey: scene.key, snapshotId, path } }) : null;
    if (answer?.ok && answer.data?.id) {
      copied += 1;
      // The picture is also a layer of the scene, as in the outline flow: the designed version draws over it, and the published copy of the tour needs
      // the layer to carry the picture to viewers of the interactive player.
      const layer = { key: "picture", kind: "image", asset: answer.data.id, x: 1000, y: 500, w: 8000, alt: `A picture from the project: ${path.split("/").pop()}`.slice(0, 200) };
      scenes.push({ ...scene, layers: [...(scene.layers ?? []), layer], plan: { ...scene.plan, picture: { path, asset: answer.data.id } } });
    } else {
      left.push(`${path.split("/").pop()}: ${answer?.data?.error ?? "it could not be copied"}`);
      const { picture: _gone, ...plan } = scene.plan;
      scenes.push({ ...scene, plan });
    }
  }
  return { content: { ...content, scenes }, left };
}