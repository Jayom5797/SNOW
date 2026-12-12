// What the dashboard shows, worked out from rows the person already owns. Nothing is stored for it.

const first = (value) => (Array.isArray(value) ? (value[0] ?? null) : (value ?? null));

/** A repository can be used once one of its imports is ready. */
export const isReady = (repository) => (repository.snapshots ?? []).some((snapshot) => snapshot.status === "ready");

/** Scenes, and how many of them have a recording, from a tour draft's content. */
export function tourProgress(content) {
  const scenes = content?.scenes ?? [];
  const recorded = scenes.filter((scene) => Boolean(scene.recording)).length;
  const firstUnrecorded = scenes.find((scene) => !scene.recording) ?? null;
  return { total: scenes.length, recorded, firstUnrecordedKey: firstUnrecorded?.key ?? null };
}

/** The newest published version number per tour, from rows of { tour_id, version }. */
export function latestVersions(rows) {
  const latest = new Map();
  for (const row of rows ?? []) latest.set(row.tour_id, Math.max(latest.get(row.tour_id) ?? 0, row.version));
  return latest;
}

/** Tours as the dashboard draws them: progress and publishing next to the row's own fields. */
export function describeTours(rows, versionRows) {
  const versions = latestVersions(versionRows);
  return (rows ?? []).map((row) => {
    const progress = tourProgress(first(row.draft)?.content);
    const repository = first(row.repository);
    return {
      id: row.id,
      title: row.title,
      visibility: row.visibility,
      slug: row.slug,
      updatedAt: row.updated_at,
      repository: repository ? `${repository.github_owner}/${repository.github_name}` : null,
      ...progress,
      version: versions.get(row.id) ?? 0,
    };
  });
}

export const STEP_IDS = ["import", "plan", "record", "publish"];

/**
 * The four steps, and which one is next. Done means it is true for something the person owns:
 * a ready import, any tour, any recorded scene, any published version.
 */
export function startSteps({ repositories, tours }) {
  const done = {
    import: repositories.some(isReady),
    plan: tours.length > 0,
    record: tours.some((tour) => tour.recorded > 0),
    publish: tours.some((tour) => tour.version > 0),
  };
  const labels = {
    import: "Import a repository",
    plan: "Plan a video or a tour",
    record: "Record a scene in your voice",
    publish: "Publish a link",
  };
  const current = STEP_IDS.find((id) => !done[id]) ?? null;
  return { steps: STEP_IDS.map((id) => ({ id, label: labels[id], state: done[id] ? "done" : id === current ? "current" : "todo" })), current };
}

/**
 * The one thing to do next, as text and a place to go. `null` when all four steps are done.
 * Tours are newest first, so the first tour is the one being worked on.
 */
export function nextAction({ repositories, tours }) {
  const { current } = startSteps({ repositories, tours });
  const ready = repositories.find(isReady) ?? null;
  const working = tours.find((tour) => tour.recorded < tour.total) ?? tours[0] ?? null;
  switch (current) {
    case "import":
      return { step: "import", title: "Import a repository", body: "Paste a public GitHub address. CodeTrail reads the code, so every box in a diagram can point at the real lines.", label: "Import a repository", href: "#import" };
    case "plan":
      return { step: "plan", title: "Plan a video from your code", body: "Say what the video is for. A helper reads the code and writes the scenes and the words to say. You review the plan before anything is made.", label: "Plan a video", href: `/make?repository=${ready.id}`, secondary: { label: "Build a tour by hand", href: "/tours" } };
    case "record": {
      const target = tours.find((tour) => tour.total > 0 && tour.recorded === 0) ?? tours.find((tour) => tour.total > 0) ?? null;
      if (!target) return { step: "record", title: "Add a scene to your tour", body: `${working.title} has no scenes yet. Add one, then record your voice over it.`, label: "Open the tour", href: `/tours/${working.id}` };
      const link = target.firstUnrecordedKey ? `/tours/${target.id}?record=${target.firstUnrecordedKey}` : `/tours/${target.id}`;
      return { step: "record", title: "Record your first scene", body: `Open ${target.title} and talk over the first scene. The recorder opens ready, with the scene's script beside it.`, label: "Record scene", href: link };
    }
    case "publish": {
      const target = tours.find((tour) => tour.recorded > 0 && tour.version === 0) ?? tours.find((tour) => tour.recorded > 0);
      return { step: "publish", title: "Publish a link to watch", body: `${target.title} has ${target.recorded === 1 ? "a recorded scene" : `${target.recorded} recorded scenes`}. Publishing makes a copy that anyone with the link can watch, with no account.`, label: "Publish a link", href: `/tours/${target.id}?panel=publish` };
    }
    default:
      return null;
  }
}

/** "3 of 5 scenes recorded", "No scenes yet". */
export function progressText(tour) {
  if (tour.total === 0) return "No scenes yet";
  if (tour.recorded === 0) return tour.total === 1 ? "1 scene, not recorded" : `${tour.total} scenes, none recorded`;
  if (tour.recorded >= tour.total) return tour.total === 1 ? "1 scene, recorded" : `All ${tour.total} scenes recorded`;
  return `${tour.recorded} of ${tour.total} scenes recorded`;
}

export const publishText = (tour) => (tour.version > 0 ? `Published, version ${tour.version}` : "Not published");
